#if SIM_CHECK
import UIKit
import PencilKit
import WebKit

@MainActor private final class EntryProbe:StudyBridge {
    var reply:CheckedContinuation<String,Never>?
    func call(_ ticket:String,_ operation:String,_ payload:[String:Any]) async throws -> String {
        guard operation=="open" else {throw StudyError("unexpected entry request")}
        return await withCheckedContinuation {self.reply=$0}
    }
}

extension StudyController {
    func checkMarkerFinish() throws {
        let size=CGSize(width:1000,height:1400)
        let marker=PKInk(.marker,color:UIColor(rgb:InkPalette.green).withAlphaComponent(0.57))
        let a=CGPoint(x:30,y:100),z=CGPoint(x:270,y:107)
        let slope=[a,CGPoint(x:150,y:104),z]
        let arc=[a,CGPoint(x:90,y:103),CGPoint(x:150,y:106),CGPoint(x:210,y:103),CGPoint(x:270,y:100)]
        let free=InkCodec.stroke(arc,pen:.yellow,width:16,ink:marker)
        guard let band=StraightInk.finish(free,width:16,zoom:1,held:false,marker:true),
              let mask=band.mask else {throw StudyError("missing highlight band")}
        try check(band.path.first?.location==arc.first && band.path.last?.location==arc.last &&
                  band.path[2].location.y>105 && band.path[2].location.y<106 &&
                  mask.contains(CGPoint(x:150,y:105)) && !mask.contains(CGPoint(x:150,y:115)),
                  "soften a small wobble without moving endpoints or painting beyond the band")
        let copy=try PKDrawing(data:PKDrawing(strokes:[band]).dataRepresentation())
        let rows=InkCodec.lines(copy,size:size)
        try check(copy.strokes.first?.mask != nil && rows.count==1 && rows.first?.rgb==InkPalette.green &&
                  abs((rows.first?.alpha ?? 0)-0.57)<0.02 && abs((rows.first?.width ?? 0)-16)<0.02,
                  "bounded highlight survives archive and portable projection")
        try check(StraightInk.finish(band,width:16,zoom:1,held:false,marker:true)==nil &&
                  StraightInk.finish(free,width:16,zoom:1,held:false,marker:false)==nil,
                  "keep masked ink and disabled correction untouched")
        for zoom:CGFloat in [0.6,1,2.5,4] {
            guard var line=StraightInk.fit(slope,width:16,zoom:zoom,held:true,marker:true)
                else {throw StudyError("no marker hold")}
            line.drag(CGPoint(x:z.x+2/zoom,y:z.y))
            try check(line.tip==z,"no large endpoint shift on marker lock")
            let pivot=CGPoint(x:205,y:158)
            line.drag(pivot)
            line.drag(CGPoint(x:pivot.x+0.5/zoom,y:pivot.y))
            try check(line.start==a && line.tip==pivot,"marker pivot ignores sub-point jitter")
            let stroke=line.stroke(16,ink:marker)
            guard let end=stroke.path.last?.location.applying(stroke.transform) else {throw StudyError("marker endpoint")}
            try check(hypot(end.x-pivot.x,end.y-pivot.y)<0.01,"marker lift equals the last preview")
        }
        for pen:Pen in [.black,.sky] {
            let raw=InkCodec.stroke(arc,pen:pen,width:2)
            try check(StraightInk.finish(raw,width:2,zoom:1,held:false,marker:true)==nil && pen.canAnswer,
                      "marker correction never replaces answer ink "+pen.rawValue)
        }
    }

    func checkOpeningRecovery() async throws {
        for cancel in [true,false] {
            let probe=EntryProbe()
            let board=BoardController(connection:BoardConnection("probe",probe))
            var exits=[String]()
            board.onExit={action,_ in exits.append(action)}
            board.modalPresentationStyle = .overFullScreen
            present(board,animated:false)
            try await wait("opening bridge") {probe.reply != nil}
            board.view.layoutIfNeeded()
            board.block.layoutIfNeeded()
            try check(board.view.backgroundColor == UIColor.clear && board.stage.alpha==0 &&
                      board.busy && !board.block.isHidden && !board.block.cancel.isHidden &&
                      board.block.cancel.bounds.height>=44 && self.simWeb.window != nil,
                      "live reader and accessible cancel until first page")
            if cancel {
                board.block.cancel.sendActions(for:.touchUpInside)
                try check(board.entry == .cancelling && exits.isEmpty,"cancel waits for the active request")
            }
            probe.reply?.resume(returning:"{}")
            probe.reply=nil
            if !cancel {
                try await wait("opening failure dialog") {
                    board.presentedViewController is UIAlertController && board.presentedViewController?.isBeingPresented==false
                }
                try check(!board.busy && board.block.isHidden && board.entry == .failed,
                          "failed open leaves retry and return available")
                // Losing the host may close the board while its alert is still up.
                board.exit("close")
            }
            try await wait("return to reader") {self.presentedViewController==nil && !exits.isEmpty}
            try check(exits==["close"] && board.entry == .leaving && self.simWeb.window != nil,
                      "failed or cancelled open returns once")
        }
    }

    func checkEraserReturn(_ board:BoardController,_ tile:PaperTile,_ canvas:PKCanvasView) async throws {
        let p=board.pens
        let writers=p.writers,markers=p.markers,automatic=p.returnAfterErasing
        let old=p.tool
        defer {
            p.writers=writers;p.markers=markers;p.returnAfterErasing=automatic
            board.select(old)
        }
        func choose(_ id:String)throws {
            board.squeeze(at:board.stage.center)
            guard let button=board.wheel?.subviews.compactMap({$0 as? UIButton}).first(where:{$0.accessibilityIdentifier==id})
                else {throw StudyError("missing "+id)}
            button.sendActions(for:.touchUpInside)
        }
        board.selectTint(0x394ac9,marker:false)
        let writer=p.style
        board.eraserShortcut();board.eraserShortcut()
        try check(p.tool == .custom && p.style==writer && !p.tool.canAnswer,"custom pen after double tap")
        board.selectTint(InkPalette.green,marker:true)
        let green=p.style
        let start=CGPoint(x:110,y:150),end=CGPoint(x:300,y:150),pivot=CGPoint(x:250,y:193)
        let line=HeldLine(start,end,zoom:board.effectiveScale,marker:true)
        let preview=RulerPreview(line:line,tile:tile,pad:canvas,prior:canvas.drawing,pens:p,
                                 scale:board.effectiveScale,points:[start,end])
        preview.drag(pivot)
        let lifted=preview.handOff()
        preview.hide()
        guard let tip=lifted.path.last?.location.applying(lifted.transform) else {throw StudyError("missing marker tip")}
        try check(lifted.mask != nil && lifted.ink.color.inkComponents?.rgb==green.rgb &&
                  hypot(tip.x-pivot.x,tip.y-pivot.y)<0.02,"marker handoff preserves final preview angle and colour")
        board.eraserShortcut()
        try check(p.tool == .eraser && p.bank.marker && canvas.tool is PKEraserTool,"marker bank while erasing")
        board.eraserShortcut()
        try check(p.tool == .yellow && p.style==green && !p.tool.canAnswer &&
                  (canvas.tool as? PKInkingTool)?.inkType == .marker,"double tap restores marker colour, width and opacity")
        try choose("squeeze.tool.4")
        try check(p.tool == .eraser,"squeeze eraser")
        try choose("squeeze.tool.3")
        try check(p.style==green && p.tool == .yellow,"squeeze tool preserves marker tint")
        try choose("squeeze.color.yellow")
        try check(p.tool == .yellow && p.markers.selected==InkPalette.yellow,"explicit yellow overrides previous tint")
        board.selectTint(green.rgb,marker:true)
        p.returnAfterErasing=true
        board.select(.eraser)
        tile.canvasViewDidBeginUsingTool(canvas)
        tile.canvasViewDidEndUsingTool(canvas)
        try await wait("automatic marker return") {p.tool == .yellow}
        try check(p.style==green && !p.tool.canAnswer,"automatic eraser return restores marker style")
        board.select(.eraser)
        tile.canvasViewDidBeginUsingTool(canvas)
        tile.canvasViewDidEndUsingTool(canvas)
        board.bar.strip.pen.sendActions(for:.touchUpInside)
        await withCheckedContinuation { (continuation:CheckedContinuation<Void,Never>) in
            DispatchQueue.main.async {continuation.resume()}
        }
        try check(p.tool == .custom && p.style==writer,"delayed return respects explicit pen tap")
    }
}
#endif

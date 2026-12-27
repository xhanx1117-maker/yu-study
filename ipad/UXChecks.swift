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
        // A shallow, one-row bow now levels on lift. Check the same mask
        // coverage in page coordinates, including after the nib rotates.
        let leveled=band.path.map{$0.location.applying(band.transform)}
        let local=band.transform.inverted()
        let y=leveled[0].y
        try check(leveled.first?.x==arc.first?.x && leveled.last?.x==arc.last?.x &&
                  y>103 && y<105 && leveled.allSatisfy{abs($0.y-y)<0.01} &&
                  mask.contains(CGPoint(x:150,y:105).applying(local)) &&
                  !mask.contains(CGPoint(x:150,y:115).applying(local)),
                  "level a shallow highlight on its row without extending either end")
        let curve=InkCodec.stroke([a,CGPoint(x:90,y:115),CGPoint(x:150,y:125),
                                   CGPoint(x:210,y:115),CGPoint(x:270,y:100)],pen:.yellow,width:16,ink:marker)
        try check(StraightInk.finish(curve,width:16,zoom:1,held:false,marker:true)==nil,
                  "preserve an intentional curve even in straight mode")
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

    private func checkReviewEntry() throws {
        let board=BoardController(connection:BoardConnection("review-entry",self))
        let panel=board.panel
        panel.owner=board
        panel.frame=CGRect(x:0,y:0,width:238,height:600)
        let blank=Pick(wrong:true,omitted:true)
        let miss=Pick(choice:2,wrong:true)
        func sheet(_ focus:Int)->Paper {
            Paper(scope:"review-entry",hash:String(repeating:"b",count:64),title:"",subtitle:"",
                  bytes:1,sourceCount:1,position:0,startPage:1,focus:focus,topic:false,single:false,
                  sizes:[4,4],targets:[],pages:[],frames:[],marks:["1":blank,"2":miss],
                  locked:true,graded:true,minutes:0,manual:[],recordedWrong:2)
        }
        board.paper=sheet(2)
        panel.refresh(reload:true)
        panel.layoutIfNeeded()
        guard let button=panel.subviews.compactMap({$0 as? UIButton}).first(where:{$0.currentTitle=="오답+미응답 2"}),
              let font=button.titleLabel?.font,let minimum=button.titleLabel?.minimumScaleFactor else {
            throw StudyError("missing combined issue control")
        }
        let longest=("오답+미응답 20000" as NSString).size(withAttributes:[.font:font]).width
        try check(!board.needsRoundChoice && button.isEnabled && button.bounds.width==101 &&
                  longest*minimum<=button.bounds.width && button.accessibilityLabel=="오답과 미응답으로 이동" &&
                  button.accessibilityValue=="오답 1문항, 미응답 1문항, 합계 2문항",
                  "focused review keeps the round and names the combined issue total")
        board.paper=sheet(0)
        board.paper?.marks["2"]=blank
        panel.refresh()
        try check(board.needsRoundChoice && button.currentTitle=="미응답 2" && button.accessibilityValue=="2문항",
                  "only explicit blanks count as omitted in a locked round")
        board.paper?.marks=["1":miss,"2":Pick(wrong:true)]
        board.paper?.workbook=true
        panel.refresh()
        try check(!board.needsRoundChoice && button.currentTitle=="오답 2" && button.accessibilityLabel=="오답으로 이동",
                  "legacy wrong answers and workbook review keep their original meaning")
        board.showResults=false
        panel.refresh()
        try check(button.isHidden && !button.isEnabled,"hidden results keep the issue total hidden")
    }

    private func checkRestoredViewport() throws {
        let board=BoardController(connection:BoardConnection("viewport",self))
        board.loadViewIfNeeded()
        board.view.layoutIfNeeded()
        let scroll=board.paperArea
        scroll.frame=CGRect(x:0,y:0,width:250,height:300)
        board.column.frame=CGRect(x:0,y:0,width:1000,height:1400)
        scroll.contentSize=board.column.bounds.size
        board.fitScale=0.25
        scroll.minimumZoomScale=0.1
        scroll.maximumZoomScale=4.5
        let restored=board.restoreAnchor([500,600,12])
        let (x,y,z)=board.anchor()
        try check(restored && abs(x-500)<1 && abs(y-600)<1 && abs(z-12)<0.01 &&
                  !board.restoreAnchor([0,0,.infinity]) && !board.restoreAnchor([0,0,40]),
                  "narrow viewport restores a high relative zoom and rejects invalid anchors")
    }

    private func checkVisiblePages() throws {
        let board=BoardController(connection:BoardConnection("visible-pages",self))
        board.loadViewIfNeeded()
        board.view.layoutIfNeeded()
        let renderer=PaperRenderer(Data())
        board.renderer=renderer
        board.onExit={_,_ in}
        let scroll=board.paperArea
        scroll.delegate=nil
        scroll.frame=CGRect(x:0,y:0,width:220,height:120)
        board.column.frame=CGRect(x:0,y:0,width:220,height:316)
        scroll.contentSize=board.column.bounds.size
        scroll.contentOffset=CGPoint(x:0,y:130)
        board.paper=Paper(scope:"visible-pages",hash:String(repeating:"c",count:64),title:"",subtitle:"",
            bytes:1,sourceCount:3,position:0,startPage:2,focus:0,topic:false,single:false,sizes:[4],
            targets:[],pages:[],frames:[],marks:[:],locked:false,graded:false,minutes:0,manual:[],recordedWrong:0)
        var requests=[(page:Int,finish:(UIImage?)->Void)]()
        renderer.intercept={page,_,finish in
            requests.append((page,finish))
            return DispatchWorkItem {}
        }
        defer {
            board.sharpWork?.cancel()
            renderer.intercept=nil
            for tile in board.tiles {tile.detach()}
        }
        for n in 1...3 {
            let tile=PaperTile(Cut(page:n,frame:.whole,crop:.whole),CGSize(width:220,height:100),[])
            tile.frame.origin.y=CGFloat(n-1)*108
            board.column.addSubview(tile)
            board.tiles.append(tile)
        }
        board.setBusy(true)
        board.entry = .rendering
        board.showVisible()
        guard requests.map({$0.page})==[2,3,1] else {throw StudyError("restored page request order")}
        let image=UIGraphicsImageRenderer(size:CGSize(width:4,height:4)).image{_ in UIColor.black.setFill();UIRectFill(CGRect(x:0,y:0,width:4,height:4))}
        requests[2].finish(nil)
        requests[0].finish(image)
        try check(board.entry == .rendering && board.busy && board.stage.alpha==0 &&
                  !board.block.cancel.isHidden && board.tiles[0].imageFailed,
                  "offscreen failure and largest page alone cannot reveal a blank neighbour")
        requests[1].finish(image)
        try check(board.entry == .visible && !board.busy && board.stage.alpha==1 &&
                  board.block.isHidden && board.tiles[1].imageReady && board.tiles[2].imageReady &&
                  board.stage.layer.animation(forKey:"opacity")==nil && !board.connection.pending,
                  "both restored pages appear together without a paper opacity animation")
    }

    private func checkScrollingInk() throws {
        let board=BoardController(connection:BoardConnection("scrolling-ink",self))
        let renderer=PaperRenderer(Data())
        board.renderer=renderer
        var jobs=[(job:DispatchWorkItem,finish:(UIImage?)->Void)]()
        renderer.intercept={_,_,finish in
            let job=DispatchWorkItem {}
            jobs.append((job,finish))
            return job
        }
        let tile=PaperTile(Cut(page:1,frame:.whole,crop:.whole),CGSize(width:640,height:1000),[])
        defer {
            board.sharpWork?.cancel()
            renderer.intercept=nil
            tile.detach()
        }
        let ink=PKDrawing(strokes:[100,760].map { y in
            InkCodec.stroke([CGPoint(x:60,y:CGFloat(y)),CGPoint(x:140,y:CGFloat(y))],pen:.yellow,width:15)
        })
        tile.attach(board,renderer:renderer,drawing:ink,scale:1)
        let a=CGRect(x:40,y:100,width:120,height:20)
        let b=CGRect(x:40,y:740,width:120,height:40)
        tile.viewportChanged(a,zoom:1)
        guard let pad=tile.canvas,let patch=tile.renderProbe.preview,let image=patch.image,
              !patch.frame.intersects(b),jobs.count==1 else {throw StudyError("first strip of ink")}
        let cover=tile.coverNumber
        tile.viewportChanged(b,zoom:1)
        try check(tile.renderProbe.preview === patch && patch.image !== image && patch.image != nil &&
                  patch.frame.contains(CGPoint(x:100,y:760)) && !patch.isUserInteractionEnabled &&
                  tile.coverNumber==cover && tile.completedCover==0 && tile.renderExpirations==0,
                  "scrolling before first render protects newly exposed ink on the original deadline")
        tile.sharpen(renderer,visible:b,zoom:1,displayScale:3)
        guard jobs.count==1 else {throw StudyError("premature detail")}
        jobs[0].finish(image)
        guard board.sharpWork?.isCancelled==false else {throw StudyError("missing density recheck")}
        tile.sharpen(renderer,visible:b,zoom:1,displayScale:3)
        guard jobs.count==2 else {throw StudyError("missing detail after base")}
        jobs[1].finish(image)
        guard tile.renderProbe.masked else {throw StudyError("missing detail mask")}
        tile.sharpen(renderer,visible:a,zoom:1,displayScale:3)
        guard jobs.count==3 else {throw StudyError("missing replacement detail")}
        tile.viewportChanged(.null,zoom:1)
        jobs[2].finish(image)
        try check(jobs[2].job.isCancelled && !tile.renderProbe.masked && tile.renderProbe.detail==nil &&
                  tile.renderProbe.base === image && tile.canvas === pad && pad.drawing==ink &&
                  !board.connection.pending && board.recentEdits.isEmpty,
                  "an offscreen detail and its late result cannot displace the base or change saved ink")
    }

    func checkOpeningRecovery() async throws {
        try checkReviewEntry()
        try checkRestoredViewport()
        try checkVisiblePages()
        try checkScrollingInk()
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

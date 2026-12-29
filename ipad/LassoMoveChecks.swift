#if SIM_CHECK
import UIKit
import PencilKit

// Real lasso, page codec, history and FIFO. Only the two-page paper and
// the receiving peer are synthetic. Never record a drawing or a coordinate.
@MainActor final class LassoMoveChecks:SaveRecheckHost {
    private struct Receipt:Encodable {
        let v=1
        var ok=false,first="setup",reason="started",completed=[String]()
        var gapMs:Double?,within400=false
        var eventsMs=[Double](),readyMs=[Double]()
        var readyToStartMs:Double?
        var counts=[String:Int]()
        func write() throws {
            let file=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
                .appendingPathComponent("cycle14-move75.json")
            try JSONEncoder().encode(self).write(to:file,options:.atomic)
        }
    }
    private var receipt=Receipt()
    private let scope="synthetic-move75"
    let activeTicket:String?="move75"
    weak var presentedViewController:UIViewController?
    private var received=[InkPage]()
    private var holding=true
    private var held:CheckedContinuation<Void,Never>?
    private var refuse=false
    private var retryData:Data?
    private var answer=0,grades=0,flushes=0

    func call(_ ticket:String,_ operation:String,_ payload:[String:Any]) async throws ->String {
        guard activeTicket==ticket,payload["scope"] as? String==scope else {throw StudyError("move75 owner")}
        switch operation {
        case "mark":
            guard answer==0,payload["n"] as? Int==8,let m=payload["mark"] as? [String:Any],
                  m["choice"] as? Int==2 else {throw StudyError("move75 mark")}
            answer=2
            receipt.counts["marks"]=1
        case "ink":
            let data=try JSONSerialization.data(withJSONObject:payload,options:.sortedKeys)
            var row=try JSONDecoder().decode(InkPage.self,from:data)
            guard answer==2,row.page==2,row.projection==nil || row.projection==2,
                  InkCodec.verifiedPayload(row) else {throw StudyError("move75 wire")}
            if refuse {
                refuse=false;retryData=data
                throw StudyError("move75 transport control")
            }
            if let retryData {
                guard retryData==data else {throw StudyError("move75 changed retry")}
                self.retryData=nil
                receipt.counts["retry"]=1
            }
            row.projection=2
            received.append(row)
            // The first message is the pre-existing page, the second the first move.
            if received.count==2 && holding {await withCheckedContinuation {held=$0}}
        case "flush":flushes+=1
        case "pace":break
        case "grade":
            var answers=Array(repeating:0,count:20)
            answers[7]=2
            guard payload["answers"] as? [Int]==answers,answer==2,retryData==nil,
                  receipt.counts["next"]==1 else {throw StudyError("move75 grade order")}
            grades+=1
            let wrong=(1...20).filter{$0 != 8}
            var marks=["8":Pick(choice:2)]
            for n in wrong {marks[String(n)]=Pick(wrong:true,omitted:true)}
            let g=Grading(marks:marks,wrong:wrong,missing:nil,pending:nil,manual:nil)
            return String(decoding:try JSONEncoder().encode(g),as:UTF8.self)
        default:throw StudyError("move75 unexpected operation")
        }
        return "ok"
    }

    private func releaseReply(){
        holding=false
        let reply=held;held=nil;reply?.resume()
    }
    private func step(_ next:String) throws {
        receipt.completed.append(receipt.first)
        receipt.first=next;receipt.reason="started"
        try receipt.write()
    }
    func run(_ host:StudyController) async throws {
        try receipt.write()
        do {
            try await exercise(host)
            var done=receipt
            done.completed.append(done.first)
            done.ok=true;done.first="";done.reason=""
            try done.write()
        } catch {
            try? receipt.write()
            throw error
        }
    }

    private func seed()->InkStack {
        func cut(_ tool:Pen,_ y:CGFloat,_ width:CGFloat)->PKStroke {
            let points=[CGPoint(x:150,y:y),CGPoint(x:177,y:y-12),CGPoint(x:222,y:y+10),
                        CGPoint(x:254,y:y-11),CGPoint(x:300,y:y+5)]
            var s=InkCodec.stroke(points,pen:tool,width:width)
            let mask=UIBezierPath(rect:CGRect(x:125,y:y-28,width:73,height:56))
            mask.append(UIBezierPath(rect:CGRect(x:216,y:y-28,width:111,height:56)))
            s.mask=mask
            return s
        }
        let strokes=[cut(.black,218,2),cut(.yellow,284,13)]
        return InkStack(PKDrawing(strokes:strokes),rows:[[0,7,-1],[1,7,1]])
    }

    private func compare(_ value:InkStack,_ expected:InkStack,_ source:String) throws {
        receipt.reason=source+".tags"
        guard value.tags==expected.tags else {throw StudyError("move75 index")}
        receipt.reason=source+".verify"
        try InkArchive.verify(expected.drawing.strokes,value.drawing.strokes)
        receipt.reason=source+".requireMasks"
        try InkArchive.requireMasks(expected.drawing.strokes,value.drawing.strokes)
    }
    private func reopen(_ row:InkPage,_ expected:InkStack,_ size:CGSize,_ source:String) throws {
        receipt.reason=source+".decode"
        let page=try JSONDecoder().decode(InkPage.self,from:JSONEncoder().encode(row))
        receipt.reason=source+".openPage"
        let opened=try InkCodec.openPage(page,size:size)
        try compare(opened,expected,source)
        receipt.reason=source+".parts"
        let parts=InkCodec.project(opened,size:size).parts
        guard parts.count==2,parts.allSatisfy({$0>=2}),page.inkBrush?.rows.map({$0[2]})==parts,
              page.inkStack==expected.rows else {throw StudyError("move75 gaps")}
    }

    private func exercise(_ host:StudyController) async throws {
        let pdf=UIGraphicsPDFRenderer(bounds:CGRect(x:0,y:0,width:600,height:800)).pdfData { context in
            for _ in 0..<2 {context.beginPage();context.cgContext.fill(CGRect(x:1,y:1,width:1,height:1))}
        }
        let targets=(1...4).map{OptionAnchor(n:8,choice:$0,page:2,x:0.12,y:0.06+CGFloat($0)*0.025,w:0.02,h:0.02)}
        let paper=try Paper(scope:scope,hash:String(repeating:"b",count:64),title:"",subtitle:"",
            bytes:pdf.count,sourceCount:2,position:7,startPage:2,focus:8,topic:false,single:false,
            sizes:Array(repeating:4,count:20),targets:targets,pages:[],frames:[],marks:[:],
            locked:false,graded:false,minutes:0,manual:[],recordedWrong:0).validated()
        let geometry=try PaperGeometry(pdf,paper),renderer=PaperRenderer(pdf)
        renderer.intercept={_,_,_ in DispatchWorkItem{}}
        let b=BoardController(connection:BoardConnection("move75",self)),editor=b.lasso
        presentedViewController=b
        b.layoutBusy=true;b.loadViewIfNeeded();b.entry = .visible;b.onExit={_,_ in}
        b.paper=paper;b.geometry=geometry;b.renderer=renderer;b.activePage=2
        b.tiles=geometry.cuts.map { cut in
            let t=PaperTile(cut,geometry.pages[cut.page],targets.filter{$0.page==cut.page})
            t.frame.origin.y=CGFloat(cut.page-2)*t.size.height
            return t
        }
        let tile=b.tiles[1],size=tile.size,q=b.connection
        defer {
            releaseReply()
            b.acting?.cancel();b.toastWork?.cancel();b.sharpWork?.cancel()
            editor.moveReadyForCheck=nil;editor.clear();tile.detach()
        }
        b.paperArea.frame=CGRect(x:0,y:0,width:820,height:1100)
        b.column.frame=tile.bounds;b.paperArea.contentSize=size;b.column.addSubview(tile)
        b.paperArea.minimumZoomScale=1;b.paperArea.maximumZoomScale=3
        b.paperArea.setZoomScale(1.37,animated:false)
        b.pens.mode = .lasso
        tile.attach(b,renderer:renderer,drawing:PKDrawing(),scale:b.effectiveScale)
        guard let pad=tile.canvas,abs(b.effectiveScale-1.37)<0.001,q.canRecheck(b),
              editor.options.writing,editor.options.marker else {throw StudyError("move75 setup")}
        b.answer(8,2,blue:false,fromPanel:true)
        let initial=seed()
        guard b.commitInk([2:initial]),b.encoding[2] != nil else {throw StudyError("move75 seed")}
        let rect=CGMutablePath()
        rect.addRect(CGRect(x:110,y:170,width:235,height:160))
        editor.pick(rect)
        guard editor.fragment?.drawing.strokes.count==2 else {throw StudyError("move75 select")}
        let history=b.recentEdits.count
        let start=CGPoint(x:224,y:250),first=CGPoint(x:275.375,y:217.625),second=CGPoint(x:186.125,y:272.25)
        let zero=ProcessInfo.processInfo.systemUptime
        @MainActor func now()->Double {(ProcessInfo.processInfo.systemUptime-zero)*1000}
        editor.moveReadyForCheck={ [weak self] in self?.receipt.readyMs.append(now()) }
        @MainActor func drag(_ from:CGPoint,_ to:CGPoint) throws {
            let old=b.sheetInk(2),n=b.recentEdits.count,v=b.versions
            let t=now()
            guard editor.start(from) else {throw StudyError("move75 start")}
            editor.track(to)
            let end=now()
            editor.end(to)
            if receipt.first=="first" || receipt.first=="second" {receipt.eventsMs += [t,end]}
            guard b.busy,b.batchPreparation != nil,editor.movingPages==[2],!b.penActive,
                  b.sheetInk(2)==old,b.recentEdits.count==n,b.versions==v else {throw StudyError("move75 early commit")}
        }
        @MainActor func settled() async throws {
            try await host.wait("move75 preparation"){!b.busy && b.batchPreparation==nil}
        }
        @MainActor func landed(_ point:CGPoint,_ index:Int) throws ->InkStack {
            let result=b.sheetInk(2)
            let dx=point.x-start.x,dy=point.y-start.y
            var strokes=initial.drawing.strokes
            for i in strokes.indices {
                var t=strokes[i].transform
                t.tx+=dx;t.ty+=dy
                strokes[i].transform=t
            }
            let expected=InkStack(PKDrawing(strokes:strokes),rows:initial.rows)
            if editor.landedPages != [2] {
                if b.toast.text=="원래 필기를 확인할 수 없어 이동하지 않았어요." {receipt.reason="inverse"}
                if b.toast.text=="이동한 필기를 확인할 수 없어 이전 위치에 두었어요." {receipt.reason="forward"}
            }
            guard editor.landedPages==[2],editor.movingPages.isEmpty,
                  b.recentEdits.count==history+index,b.versions[2]==1+index,
                  b.paper?[8].choice==2,b.paper?.picked==1,q.failure==nil,b.encoding.isEmpty
            else {throw StudyError("move75 missing acceptance")}
            try compare(result,expected,receipt.first+".board")
            try compare(InkStack(pad.drawing,rows:result.rows),expected,receipt.first+".canvas")
            return result
        }

        try step("first")
        receipt.reason="prior"
        guard b.encoding[2] != nil else {throw StudyError("move75 prior slot")}
        try drag(start,first)
        receipt.reason="drop"
        try await settled()
        let a=try landed(first,1)
        receipt.reason="ack"
        try await host.wait("move75 first reply"){self.held != nil || q.failure != nil}
        guard held != nil,received.count==2,receipt.readyMs.count==1,
              receipt.readyMs[0]>=receipt.eventsMs[1] else {throw StudyError("move75 predecessor")}
        receipt.counts["natural"]=1
        try step("second")
        receipt.reason="drop"
        try drag(first,second)
        let gap=receipt.eventsMs[2]-receipt.eventsMs[1]
        receipt.gapMs=gap;receipt.within400=gap>=0 && gap<=400
        receipt.readyToStartMs=receipt.eventsMs[2]-receipt.readyMs[0]
        try await settled()
        editor.moveReadyForCheck=nil
        let z=try landed(second,2)
        receipt.reason="held"
        guard held != nil,received.count==2,q.pending,receipt.readyMs.count==2,
              receipt.eventsMs[2]>=receipt.readyMs[0],receipt.readyMs[1]>=receipt.eventsMs[3]
        else {throw StudyError("move75 missing hold")}
        receipt.counts["held"]=1;receipt.counts["natural"]=2
        releaseReply()
        try step("reopen")
        receipt.reason="queue"
        try await b.flush(scope)
        guard received.count==3,!q.pending else {throw StudyError("move75 send count")}
        try reopen(received[0],initial,size,"prior")
        try reopen(received[1],a,size,"first")
        try reopen(received[2],z,size,"second")
        receipt.counts["reopen"]=1
        try step("undo")
        b.travel(redo:false)
        try await b.flush(scope)
        guard received.count==4,b.sheetInk(2)==a else {throw StudyError("move75 undo")}
        try reopen(received[3],a,size,"undo")
        try step("redo")
        b.travel(redo:true)
        try await b.flush(scope)
        guard received.count==5,b.sheetInk(2)==z else {throw StudyError("move75 redo")}
        try reopen(received[4],z,size,"redo")
        try await controls(host,b,tile,pad)
    }

    private func controls(_ host:StudyController,_ b:BoardController,_ tile:PaperTile,_ pad:PKCanvasView) async throws {
        let editor=b.lasso,q=b.connection,original=b.sheetInk(2),versions=b.versions
        let count=b.recentEdits.count,future=b.futureEdits.count,n=received.count
        let area=CGMutablePath()
        area.addRect(CGRect(x:55,y:160,width:290,height:220))
        editor.pick(area)
        let revision=editor.revision,canvas=pad.drawing
        @MainActor func drop(_ start:CGPoint) throws {
            guard editor.start(start) else {throw StudyError("move75 control start")}
            editor.end(CGPoint(x:start.x+21,y:start.y-14))
            guard b.batchPreparation != nil,b.busy,!editor.start(start) else {
                throw StudyError("move75 overlapping edit")
            }
        }
        @MainActor func untouched() async throws {
            try await host.wait("move75 control wait"){!b.busy && b.batchPreparation==nil && b.safeSave==nil}
            guard b.sheetInk(2)==original,b.versions==versions,pad.drawing==canvas,received.count==n,
                  b.recentEdits.count==count,b.futureEdits.count==future,b.paper?[8].choice==2,
                  b.encoding.isEmpty,!q.pending,q.saveIssue==nil,!b.penActive,
                  editor.movingPages.isEmpty,editor.landedPages.isEmpty else {throw StudyError("move75 mutated")}
        }
        try step("rejected")
        receipt.reason="invalid-legacy-marker"
        editor.invalidateNextMoveForCheck=true
        try drop(CGPoint(x:190,y:260))
        try await untouched()
        guard !editor.invalidateNextMoveForCheck,editor.revision==revision,editor.hasSelection,
              editor.pages[2]?.base==original,b.toast.text=="이동한 필기를 확인할 수 없어 이전 위치에 두었어요."
        else {throw StudyError("move75 rejection")}
        receipt.counts["rejected"]=1
        try step("cancel")
        try drop(CGPoint(x:190,y:260))
        b.bar.refresh()
        guard !b.bar.strip.undo.isEnabled else {throw StudyError("move75 preparation tools")}
        b.close();b.grade()
        b.closeFromKeys()
        try await untouched()
        guard !editor.hasSelection,b.onExit != nil,grades==0,b.canUndo,
              b.bar.strip.undo.isEnabled==b.canUndo,b.bar.strip.redo.isEnabled==b.canRedo
        else {throw StudyError("move75 cancellation")}
        receipt.counts["cancel"]=1
        receipt.reason="suspend"
        editor.pick(area)
        try drop(CGPoint(x:190,y:260))
        b.suspended();b.activated()
        try await untouched()
        guard !editor.hasSelection,b.entry == .visible,b.bar.strip.undo.isEnabled==b.canUndo
        else {throw StudyError("move75 resume")}
        receipt.counts["resume"]=1

        try step("next")
        receipt.reason="ordinary"
        let extra=InkCodec.stroke([CGPoint(x:120,y:415),CGPoint(x:330,y:415)],pen:.black,width:2)
        let added=InkStack.assembled(original.entries()+[InkStack.Entry(stroke:extra)])
        guard b.commitInk([2:added],fromCanvas:true) else {throw StudyError("move75 subsequent ink")}
        try await b.flush(scope)
        guard received.count==n+1,b.sheetInk(2)==added else {throw StudyError("move75 blocked")}
        // A new clipping mask on a previously unmasked row also needs preflight.
        // This time fail after enqueue: retain the real arguments for retry.
        receipt.reason="split"
        let middle=CGMutablePath()
        middle.addRect(CGRect(x:190,y:385,width:75,height:60))
        editor.pick(middle)
        guard editor.fragment?.drawing.strokes.count==1,editor.pages[2]?.rows.count==4
        else {throw StudyError("move75 split setup")}
        refuse=true
        try drop(CGPoint(x:210,y:415))
        try await host.wait("move75 transport"){!b.busy && b.batchPreparation==nil && !q.sendingSave}
        let split=b.sheetInk(2)
        guard split.drawing.strokes.count==4,b.recentEdits.count==count+2,
              retryData != nil,q.failure != nil,q.failedEdit==nil,q.pending,received.count==n+1
        else {throw StudyError("move75 post-send failure")}
        receipt.reason="retry"
        b.retrySave()
        await b.acting?.value
        guard !b.busy,!q.pending,q.failure==nil,retryData==nil,received.count==n+2,
              receipt.counts["retry"]==1,b.sheetInk(2)==split,let row=received.last
        else {throw StudyError("move75 retry")}
        receipt.reason="retry.openPage"
        let back=try InkCodec.openPage(row,size:tile.size)
        try compare(back,split,"retry")
        receipt.counts["next"]=1
        try step("close")
        receipt.reason="grade"
        b.grade()
        await b.acting?.value
        guard grades==1,b.paper?.graded==true,b.paper?.recordedWrong==19,
              b.paper?.picked==1,b.paper?[8].choice==2,b.sheetInk(2)==split else {throw StudyError("move75 grade")}
        let before=flushes
        receipt.reason="flush"
        b.close()
        await b.acting?.value
        guard b.entry == .leaving,b.onExit==nil,flushes==before+1,!q.pending,received.count==n+2
        else {throw StudyError("move75 close")}
        receipt.counts["close"]=1
    }
}
#endif

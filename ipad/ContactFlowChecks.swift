#if SIM_CHECK
import UIKit
import PencilKit

// A private PDF and a recording transport. No library, user pen session,
// timers for injecting callbacks, synthetic success events or trace counters.
@MainActor final class ContactFlowChecks:StudyBridge {
    private let plan=["plain","one","four","split","lasso","marker","grade","late","replace","refuse","erase"]
    private var steps=[String]()
    private var stage="setup"
    private var counts=[String:Int]()
    private var choices=[Int]()
    private var rows=[InkPage]()
    private var grades=0
    private let scope="synthetic-contact-3"
    private let origin=CGPoint(x:160,y:245)
    private let middle=CGPoint(x:198,y:262)
    private let end=CGPoint(x:246,y:237)

    private func record(first:String?=nil) throws {
        let n=steps.count+(plan.contains(stage) ? 1:0)
        var data:[String:Any]=["v":1,"kind":"synthetic-contact-flow","stage":stage,
            "ok":stage=="complete" && first==nil,"steps":steps,"counts":counts,
            "notReached":Array(plan.dropFirst(n))]
        if let first {data["first"]=first}
        let url=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
            .appendingPathComponent("cycle11-contact66.json")
        try JSONSerialization.data(withJSONObject:data,options:.sortedKeys).write(to:url,options:.atomic)
    }
    private func enter(_ next:String) throws {
        if stage != "setup" {steps.append(stage)}
        guard steps==Array(plan.prefix(steps.count)),next==(plan.dropFirst(steps.count).first ?? "complete")
        else {throw StudyError("contact66 sequence")}
        stage=next
        try record()
    }
    func call(_ ticket:String,_ operation:String,_ payload:[String:Any]) async throws ->String {
        guard ticket==scope,payload["scope"] as? String==scope else {throw StudyError("contact66 scope")}
        switch operation {
        case "mark":
            guard payload["n"] as? Int==15,let mark=payload["mark"] as? [String:Any],
                  let choice=mark["choice"] as? Int,(1...4).contains(choice)
            else {throw StudyError("contact66 mark")}
            choices.append(choice)
        case "ink":
            let row=try JSONDecoder().decode(InkPage.self,from:JSONSerialization.data(withJSONObject:payload))
            guard row.page==4 else {throw StudyError("contact66 page")}
            rows.append(row)
        case "flush":break
        case "grade":
            var answers=Array(repeating:0,count:20)
            answers[14]=4
            guard stage=="grade",payload["answers"] as? [Int]==answers,choices.last==4,
                  rows.last?.strokes.count==5 else {throw StudyError("contact66 before grade")}
            grades+=1
            let wrong=(1...20).filter{$0 != 15}
            var marks=["15":Pick(choice:4)]
            for n in wrong {marks[String(n)]=Pick(wrong:true,omitted:true)}
            let result=Grading(marks:marks,wrong:wrong,missing:nil,pending:nil,manual:nil)
            return String(decoding:try JSONEncoder().encode(result),as:UTF8.self)
        default:throw StudyError("contact66 unexpected request")
        }
        return "ok"
    }

    func run() async throws {
        // Restore only the keys the synthetic board can change in this SIM.
        let keys=["pen","writer","markers","writers","auto","return","markerOnly","markerLine",
                  "size.yellow","holdLine","pressure"].map{PenSettings.base+$0}+[LassoOptions.key]
        let defaults=UserDefaults.standard
        let original=keys.map{defaults.object(forKey:$0)}
        defer {for (key,value) in zip(keys,original) {defaults.set(value,forKey:key)}}
        do {
            try record()
            let renderer=UIGraphicsPDFRenderer(bounds:CGRect(x:0,y:0,width:600,height:800))
            let pdf=renderer.pdfData { ctx in
                for _ in 1...4 {ctx.beginPage();ctx.cgContext.fill(CGRect(x:1,y:1,width:1,height:1))}
            }
            for scenario in ["plain","one","four","late","replace","refuse","erase"] {
                try Task.checkCancellation()
                try enter(scenario)
                choices=[];rows=[]
                try await exercise(pdf)
            }
            try enter("complete")
        } catch {
            try? record(first:stage)
            throw error
        }
    }
    private enum Overlap {case split,joined,resetFirst,endFirst,splitResetFirst,splitEndFirst,splitOwn}
    private func exercise(_ pdf:Data,overlap:Overlap?=nil) async throws {
        let targets=(1...4).map{OptionAnchor(n:15,choice:$0,page:4,x:0.18,
            y:0.26+CGFloat($0)*0.04,w:0.021,h:0.016)}
        let paper=try Paper(scope:scope,hash:String(repeating:"b",count:64),title:"",subtitle:"",
            bytes:pdf.count,sourceCount:4,position:14,startPage:4,focus:15,topic:false,single:false,
            sizes:Array(repeating:4,count:20),targets:targets,pages:[],frames:[],marks:[:],
            locked:false,graded:false,minutes:0,manual:[],recordedWrong:0).validated()
        let geometry=try PaperGeometry(pdf,paper),renderer=PaperRenderer(pdf)
        renderer.intercept={_,_,_ in DispatchWorkItem{}}
        let b=BoardController(connection:BoardConnection(scope,self))
        b.layoutBusy=true;b.loadViewIfNeeded();b.entry = .rendering;b.onExit={_,_ in}
        b.paper=paper;b.geometry=geometry;b.renderer=renderer;b.activePage=4
        b.pens.tool = .black;b.pens.automatic=true;b.pens.holdLine=false
        b.pens.markerOnly=false;b.pens.returnAfterErasing=false
        b.tiles=geometry.cuts.map { cut in
            let tile=PaperTile(cut,geometry.pages[cut.page],targets.filter{$0.page==cut.page})
            tile.frame.origin.y=CGFloat(cut.page-4)*tile.size.height
            return tile
        }
        let tile=b.tiles[3]
        b.paperArea.frame=CGRect(x:0,y:0,width:820,height:1100)
        b.column.frame=tile.bounds;b.paperArea.contentSize=tile.size
        b.paperArea.minimumZoomScale=1;b.paperArea.maximumZoomScale=3
        b.column.addSubview(tile)
        tile.attach(b,renderer:renderer,drawing:PKDrawing(),scale:1)
        defer {
            b.toastWork?.cancel()
            b.sharpWork?.cancel()
            tile.detach()
        }
        guard let pad=tile.canvas,b.activePage==4,b.effectiveScale==1,b.drawings.isEmpty,
              b.paper?.picked==0,!b.hasPendingInk else {throw StudyError("contact66 fixture")}
        if let overlap {
            try await checkOverlap(overlap,b,tile,pad)
            return
        }
        switch stage {
        case "plain","one","four":
            let n=stage=="plain" ? 0:(stage=="one" ? 1:4)
            try route(n,b,tile,pad)
            try write(n,b,tile,pad)
            if n==4 {
                try await ContactFlowChecks().exercise(pdf,overlap:.split)
                try await ContactFlowChecks().exercise(pdf,overlap:.joined)
                try await edit(b,tile,pad)
            }
            else {
                try await verify(b,tile,pad,2)
                guard choices.last==(n==0 ? nil:1) else {throw StudyError("contact66 control mark")}
                counts[stage]=pad.drawing.strokes.count
            }
        default:
            try await boundary(b,tile,pad)
            if stage=="late" {
                try await ContactFlowChecks().exercise(pdf,overlap:.resetFirst)
                try await ContactFlowChecks().exercise(pdf,overlap:.endFirst)
                try await ContactFlowChecks().exercise(pdf,overlap:.splitResetFirst)
                try await ContactFlowChecks().exercise(pdf,overlap:.splitEndFirst)
                try await ContactFlowChecks().exercise(pdf,overlap:.splitOwn)
            }
        }
    }
    private func verify(_ b:BoardController,_ tile:PaperTile,_ pad:PKCanvasView,_ count:Int) async throws {
        let session=b.inkSession
        try await b.flush(scope)
        try b.requireSettledInk(session,scope:scope)
        let original=b.sheetInk(4).drawing.strokes
        guard let row=rows.last,row.page==4,original.count==count,pad.drawing.strokes.count==count,
              !tile.pendingInk,!b.penActive,b.connection.failure==nil,b.drawings.keys.allSatisfy({$0==4})
        else {throw StudyError("contact66 commit")}
        try InkArchive.verify(original,pad.drawing.strokes)
        try InkArchive.verify(original,InkCodec.openPage(row,size:tile.size).drawing.strokes)
    }
    private func publish(_ strokes:[PKStroke],_ tile:PaperTile,_ pad:PKCanvasView) {
        var value=pad.drawing
        value.strokes=strokes
        pad.drawing=value
        tile.canvasViewDrawingDidChange(pad)
    }
    // Fresh board and transport, inside the existing split / late stages.
    private func checkOverlap(_ test:Overlap,_ b:BoardController,_ tile:PaperTile,_ pad:PKCanvasView) async throws {
        let first=tile.observeInk(at:origin,touchID:ObjectIdentifier(tile),timestamp:6)
        tile.canvasViewDidBeginUsingTool(pad)
        first.observe(middle);first.observe(end)
        switch test {
        case .split,.joined,.splitResetFirst,.splitEndFirst,.splitOwn:
            let parts=[[origin,middle],[middle,end]].enumerated().map { index,points in
                let stroke=InkCodec.stroke(points,pen:.black,width:1.7)
                let path=PKStrokePath(controlPoints:Array(stroke.path),creationDate:Date(timeIntervalSinceReferenceDate:100))
                return PKStroke(ink:stroke.ink,path:path,transform:.identity,mask:nil,randomSeed:UInt32(index+1))
            }
            publish(parts,tile,pad)
            publish([],tile,pad)
            tile.canvasViewDidEndUsingTool(pad)
            if test != .split && test != .joined {
                try await splitNumber(test,first,parts,b,tile,pad)
                return
            }
            let p=CGPoint(x:280,y:290),q=CGPoint(x:327,y:309)
            let second=tile.observeInk(at:p,touchID:ObjectIdentifier(tile),timestamp:7)
            tile.canvasViewDidBeginUsingTool(pad)
            second.observe(q)
            let next=InkCodec.stroke([p,q],pen:.black,width:1.7)
            tile.canvasViewDidEndUsingTool(pad)
            guard let held=tile.recoverySnapshot(),held.waiting==2,held.observed.strokes.count==2,
                  b.versions.isEmpty,b.recentEdits.isEmpty else {throw StudyError("contact66 missing split evidence")}
            if test == .split {
                publish(parts,tile,pad)
                tile.capture()
                guard let waiting=tile.recoverySnapshot(),waiting.waiting==1,waiting.hasUnpublished,
                      first.published,!second.published,b.hasPendingInk,b.versions==[4:1],
                      b.recentEdits.count==1 else {throw StudyError("contact66 split consumed second")}
                try InkArchive.verify(parts,b.sheetInk(4).drawing.strokes)
            }
            publish(parts+[next],tile,pad)
            guard first.published,second.published,!b.hasPendingInk,b.versions==[4:2],
                  b.recentEdits.count==2 else {throw StudyError("contact66 split second missing")}
            try InkArchive.verify(parts+[next],b.sheetInk(4).drawing.strokes)
            b.travel(redo:false)
            try InkArchive.verify(parts,b.sheetInk(4).drawing.strokes)
            b.travel(redo:true)
            try InkArchive.verify(parts+[next],b.sheetInk(4).drawing.strokes)
            try await verify(b,tile,pad,3)
        case .resetFirst,.endFirst:
            let raw=InkCodec.stroke([origin,middle,end],pen:.black,width:1.7)
            tile.canvasViewDidEndUsingTool(pad)
            guard tile.pendingInk,!first.published else {throw StudyError("contact66 missing late wait")}
            let p=tile.anchors[1].center(tile.size),id=ObjectIdentifier(pad)
            tile.canvasViewDidBeginUsingTool(pad)
            let number=tile.observeInk(at:p,touchID:id,timestamp:7.55)
            var seen=false
            let hit=tile.probeNumber([p,CGPoint(x:p.x+1,y:p.y+1)],time:7.55,id:id) { sample in
                publish([raw],tile,pad)
                seen=sample===number && tile.recoverySnapshot()?.observed.strokes.count==1
                if test == .endFirst {tile.canvasViewDidEndUsingTool(pad)}
            }
            if test == .resetFirst {tile.canvasViewDidEndUsingTool(pad)}
            guard hit,seen,number.moved,number.routed,!number.published,first.published,
                  !b.hasPendingInk,!b.penActive,b.paper?.picked==1,b.paper?[15].choice==2,
                  b.versions==[4:1],b.recentEdits.count==2 else {throw StudyError("contact66 late number")}
            try InkArchive.verify([raw],b.sheetInk(4).drawing.strokes)
            try await verify(b,tile,pad,1)
            guard choices==[2],rows.count==1 else {throw StudyError("contact66 late number duplicate")}
        }
    }
    private func splitNumber(_ test:Overlap,_ first:InkMotion,_ parts:[PKStroke],
                             _ b:BoardController,_ tile:PaperTile,_ pad:PKCanvasView) async throws {
        guard let before=tile.recoverySnapshot(),before.waiting==1,before.observed.strokes.count==2,
              before.pad.strokes.isEmpty,!first.published else {throw StudyError("contact66 split wait")}
        let p=tile.anchors[1].center(tile.size),q=CGPoint(x:p.x+1,y:p.y+1),id=ObjectIdentifier(pad)
        tile.canvasViewDidBeginUsingTool(pad)
        let number=tile.observeInk(at:p,touchID:id,timestamp:7.55)
        let own=test == .splitOwn
        let all=own ? parts+[InkCodec.stroke([p,q],pen:.black,width:1.7)]:parts
        var seen=false
        let hit=tile.probeNumber([p,q],time:7.55,id:id) { sample in
            if own {publish(all,tile,pad)}
            publish(parts,tile,pad)
            seen=sample===number && tile.recoverySnapshot()?.observed.strokes.count==all.count
            if test == .splitEndFirst {tile.canvasViewDidEndUsingTool(pad)}
        }
        if test != .splitEndFirst {tile.canvasViewDidEndUsingTool(pad)}
        guard hit,seen,number.moved,number.routed,b.paper?.picked==1,b.paper?[15].choice==2,
              !b.penActive else {throw StudyError("contact66 split route")}
        if own {
            // The number also published a real stroke, then the pad showed
            // only the old split. That must not retire the missing original.
            guard let wait=tile.recoverySnapshot(),wait.waiting==2,wait.observed.strokes.count==3,
                  !first.published,!number.published,b.versions.isEmpty,b.recentEdits.count==1,
                  b.encoding.isEmpty,rows.isEmpty else {throw StudyError("contact66 lost number ink")}
            publish(all,tile,pad)
        }
        guard first.published,number.published==own,!b.hasPendingInk,
              b.versions==[4:(own ? 2:1)],b.recentEdits.count==(own ? 3:2)
        else {throw StudyError("contact66 split still pending")}
        try InkArchive.verify(all,b.sheetInk(4).drawing.strokes)
        try await verify(b,tile,pad,all.count)
        guard choices==[2],rows.count==1 else {throw StudyError("contact66 split duplicate")}
    }
    private func route(_ n:Int,_ b:BoardController,_ tile:PaperTile,_ pad:PKCanvasView) throws {
        let times=[6.95,7.55,8.00,8.75]
        let id=ObjectIdentifier(pad)
        for i in 0..<n {
            let p=tile.anchors[i].center(tile.size),point=CGPoint(x:p.x+1,y:p.y+1)
            // Exercise both begin orders and an end either side of reset.
            if i==1 {tile.canvasViewDidBeginUsingTool(pad)}
            let clock=tile.observeInk(at:p,touchID:id,timestamp:times[i])
            var shared=false
            let hit=tile.probeNumber([p,point],time:times[i],id:id) { sample in
                shared=sample===clock
                if i==2 {tile.canvasViewDidBeginUsingTool(pad);tile.canvasViewDidEndUsingTool(pad)}
            }
            if i==1 {tile.canvasViewDidEndUsingTool(pad)}
            guard hit,shared,clock.routed,b.paper?.picked==1,b.paper?[15].choice==i+1,
                  b.recentEdits.count==i+1,!b.hasPendingInk,!b.penActive,
                  pad.drawing.strokes.isEmpty,b.versions.isEmpty else {throw StudyError("contact66 number")}
        }
        if n==4 {
            counts["picks"]=b.recentEdits.count
            counts["choice"]=b.paper?[15].choice
            counts["answers"]=b.paper?.picked
        }
    }
    private func write(_ n:Int,_ b:BoardController,_ tile:PaperTile,_ pad:PKCanvasView) throws {
        let id=ObjectIdentifier(tile)
        guard !tile.probeNumber([origin],time:10.5,id:id,during:{_ in})
        else {throw StudyError("contact66 writing intercepted")}
        if n==4 {try enter("split")}
        let first=tile.observeInk(at:origin,touchID:id,timestamp:10.5)
        tile.canvasViewDidBeginUsingTool(pad)
        first.observe(middle);first.observe(end)
        let parts=n==4 ? [[origin,middle],[middle,end]]:[[origin,middle,end]]
        let raw=parts.map{InkCodec.stroke($0,pen:.black,width:1.7)}
        publish(raw,tile,pad)
        tile.canvasViewDidEndUsingTool(pad)
        let a=CGPoint(x:265,y:240),z=CGPoint(x:282,y:259)
        let second=tile.observeInk(at:a,touchID:id,timestamp:10.8)
        tile.canvasViewDidBeginUsingTool(pad)
        second.observe(z)
        let extra=InkCodec.stroke([a,z],pen:.black,width:1.7)
        tile.canvasViewDidEndUsingTool(pad)
        publish(raw+[extra],tile,pad)
        tile.canvasViewDrawingDidChange(pad)
        guard b.recentEdits.count==n+2,b.versions==[4:2],!b.hasPendingInk,
              b.sheetInk(4).drawing.strokes.count==parts.count+1 else {throw StudyError("contact66 first edits")}
        try InkArchive.verify(raw+[extra],b.sheetInk(4).drawing.strokes)
        if n==4 {
            counts["parts"]=pad.drawing.strokes.count
            b.travel(redo:false);b.travel(redo:false)
            guard pad.drawing.strokes.isEmpty,b.paper?[15].choice==4 else {throw StudyError("contact66 undo")}
            b.travel(redo:true)
            try InkArchive.verify(raw,pad.drawing.strokes)
            b.travel(redo:true)
            try InkArchive.verify(raw+[extra],pad.drawing.strokes)
        }
    }
    private func edit(_ b:BoardController,_ tile:PaperTile,_ pad:PKCanvasView) async throws {
        try enter("lasso")
        let old=b.sheetInk(4)
        b.useMode(.lasso)
        for rectangle in [false,true] {
            b.lasso.options=LassoOptions(rectangle:rectangle)
            guard b.effectiveScale==1,b.lasso.start(CGPoint(x:125,y:201))
            else {throw StudyError("contact66 lasso start")}
            if !rectangle {
                b.lasso.track(CGPoint(x:123,y:310))
                b.lasso.track(CGPoint(x:324,y:314))
            }
            b.lasso.end(rectangle ? CGPoint(x:321,y:318):CGPoint(x:329,y:209))
            guard b.lasso.fragment?.drawing.strokes.count==3 else {throw StudyError("contact66 pick")}
            let dx:CGFloat=rectangle ? 14:9
            b.lasso.edit(.move(CGAffineTransform(translationX:dx,y:0)))
            let moved=b.sheetInk(4).drawing.strokes
            guard moved.count==3,moved.allSatisfy({abs($0.transform.tx-dx)<0.01}),
                  pad.drawing.strokes.count==3 else {throw StudyError("contact66 move")}
            b.travel(redo:false)
            guard b.sheetInk(4)==old,!b.lasso.hasSelection else {throw StudyError("contact66 undo move")}
            counts["moves",default:0]+=1
        }
        try enter("marker")
        b.pens.markerLine=true;b.pens.tool = .yellow;b.pens.millimetres=3.3;b.applyPen()
        b.paperArea.setZoomScale(1.85,animated:false)
        tile.viewportChanged(CGRect(x:80,y:160,width:400,height:240),zoom:b.effectiveScale)
        counts["zoom"]=Int((b.effectiveScale*100).rounded())
        guard counts["zoom"]==185 else {throw StudyError("contact66 zoom")}
        let bow=[CGPoint(x:110,y:350),CGPoint(x:205,y:353),CGPoint(x:300,y:350)]
        let corner=[CGPoint(x:110,y:410),CGPoint(x:160,y:460),CGPoint(x:300,y:410)]
        for path in [bow,corner] {
            let motion=tile.observeInk(at:path[0])
            tile.canvasViewDidBeginUsingTool(pad)
            for p in path.dropFirst() {motion.observe(p)}
            let raw=InkCodec.stroke(path,pen:.yellow,width:b.pens.width)
            guard raw.mask==nil else {throw StudyError("contact66 marker source")}
            publish(pad.drawing.strokes+[raw],tile,pad)
            tile.canvasViewDidEndUsingTool(pad)
            guard let stroke=pad.drawing.strokes.last,stroke.ink.inkType == .marker,
                  (stroke.mask != nil)==(path==bow) else {throw StudyError("contact66 marker switch")}
            if path==corner {try InkArchive.verify([raw],[stroke])}
            counts["marker",default:0]+=1
        }
        // Independent held fit: retain the last movement, not the levelled
        // centre of a quick pass, without straightening a deliberate corner.
        let tip=CGPoint(x:300,y:354)
        let held=[bow[0],bow[1],tip]
        var input=InkContact(b.pens,zoom:b.effectiveScale)
        input.held=true
        guard let aligned=input.finish(InkCodec.stroke(held,pen:.yellow,width:b.pens.width)),
              let last=aligned.path.last?.location.applying(aligned.transform),
              hypot(last.x-tip.x,last.y-tip.y)<0.05,
              input.finish(InkCodec.stroke(corner,pen:.yellow,width:b.pens.width))==nil
        else {throw StudyError("contact66 terminal motion")}
        try enter("grade")
        let before=b.sheetInk(4).drawing.strokes
        b.grade()
        await b.acting?.value
        guard grades==1,b.paper?.graded==true,b.paper?.picked==1,b.paper?[15].choice==4,
              b.paper?.recordedWrong==19,let row=rows.last,!b.hasPendingInk,!b.connection.pending
        else {throw StudyError("contact66 grade")}
        counts["grades"]=grades
        b.close()
        await b.acting?.value
        guard b.entry == .leaving,b.onExit==nil,!b.connection.pending else {throw StudyError("contact66 close")}
        let read=try InkCodec.openPage(row,size:tile.size)
        try InkArchive.verify(before,read.drawing.strokes)
        guard read.drawing.strokes.count==5,read.drawing.strokes[3].mask != nil,
              read.drawing.strokes[4].mask==nil else {throw StudyError("contact66 reopen")}
        counts["reopened"]=read.drawing.strokes.count
    }

    private func boundary(_ b:BoardController,_ tile:PaperTile,_ pad:PKCanvasView) async throws {
        let motion=tile.observeInk(at:origin)
        tile.canvasViewDidBeginUsingTool(pad)
        motion.observe(middle);motion.observe(end)
        let raw=InkCodec.stroke([origin,middle,end],pen:.black,width:1.7)
        tile.canvasViewDidEndUsingTool(pad)
        guard let pending=tile.recoverySnapshot(),pending.pending,pending.hasUnpublished,
              pending.waiting==1,pending.pad.strokes.isEmpty,tile.stillOwns(pending)
        else {throw StudyError("contact66 pending snapshot")}
        switch stage {
        case "late":
            tile.detach()
            guard tile.canvas === pad else {throw StudyError("contact66 detached")}
            b.pens.tool = .eraser;tile.tune()
            guard !pad.isUserInteractionEnabled else {throw StudyError("contact66 erase pending")}
            publish([raw],tile,pad)
            guard !tile.stillOwns(pending),pad.isUserInteractionEnabled,b.versions==[4:1]
            else {throw StudyError("contact66 late delivery")}
            try await verify(b,tile,pad,1)
            counts["late"]=rows.count
        case "replace":
            let q=CGPoint(x:260,y:275),z=CGPoint(x:306,y:268)
            let next=tile.observeInk(at:q)
            tile.canvasViewDidBeginUsingTool(pad)
            next.observe(z)
            let provisional=InkCodec.stroke([q,z],pen:.black,width:1.7)
            publish([raw,provisional],tile,pad)
            guard let seen=tile.recoverySnapshot(),seen.observed.strokes.count==2,
                  seen.active,b.versions.isEmpty else {throw StudyError("contact66 transient")}
            let changed=InkCodec.stroke([CGPoint(x:q.x+0.2,y:q.y),z],pen:.black,width:1.7)
            let path=PKStrokePath(controlPoints:Array(changed.path),creationDate:provisional.path.creationDate)
            let final=PKStroke(ink:provisional.ink,path:path,transform:.identity,mask:nil,
                               randomSeed:provisional.randomSeed)
            publish([raw,final],tile,pad)
            tile.canvasViewDidEndUsingTool(pad)
            guard !tile.stillOwns(seen),b.recentEdits.count==2,b.versions==[4:2]
            else {throw StudyError("contact66 estimated points")}
            try InkArchive.verify([raw,final],b.sheetInk(4).drawing.strokes)
            try await verify(b,tile,pad,2)
            counts["replace"]=pad.drawing.strokes.count
        case "refuse":
            let alien=InkCodec.stroke([CGPoint(x:668,y:770),CGPoint(x:680,y:742)],pen:.black,width:1.7)
            publish([raw,alien],tile,pad)
            tile.capture()
            guard let blocked=tile.recoverySnapshot(),blocked.pending,blocked.pad.strokes.count==2,
                  tile.stillOwns(blocked),blocked.original.drawing.strokes.isEmpty,
                  blocked.committed.strokes.isEmpty,b.versions.isEmpty,b.recentEdits.isEmpty,
                  b.encoding.isEmpty,rows.isEmpty,!tile.stillOwns(pending)
            else {throw StudyError("contact66 unowned prefix")}
            counts["refuse"]=1
        case "erase":
            publish([raw],tile,pad)
            let p=tile.anchors[0].center(tile.size)
            let routed=tile.probeNumber([p,CGPoint(x:p.x+90,y:p.y+10)],time:12,id:ObjectIdentifier(tile)) { _ in
                tile.canvasViewDidBeginUsingTool(pad)
                tile.canvasViewDidEndUsingTool(pad)
            }
            guard routed,!tile.pendingInk,
                  b.paper?.picked==0,b.sheetInk(4).drawing.strokes.count==2
            else {throw StudyError("contact66 handwriting on number")}
            let both=b.sheetInk(4)
            b.pens.tool = .eraser;b.pens.markerOnly=true;tile.tune()
            guard let filtered=tile.recoverySnapshot(),filtered.isolated,filtered.frozen.strokes.count==2,
                  filtered.pad.strokes.isEmpty,filtered.committed.strokes.count==2,
                  filtered.original==both else {throw StudyError("contact66 frozen")}
            b.pens.markerOnly=false;tile.tune()
            guard !tile.stillOwns(filtered) else {throw StudyError("contact66 stale filter")}
            tile.canvasViewDidBeginUsingTool(pad)
            publish([raw],tile,pad)
            tile.canvasViewDidEndUsingTool(pad)
            guard b.sheetInk(4).drawing.strokes.count==1 else {throw StudyError("contact66 eraser")}
            b.clearPage()
            guard pad.drawing.strokes.isEmpty,b.sheetInk(4).drawing.strokes.isEmpty
            else {throw StudyError("contact66 clear")}
            try await verify(b,tile,pad,0)
            b.travel(redo:false);b.travel(redo:false)
            guard b.sheetInk(4)==both else {throw StudyError("contact66 undo erase")}
            try await verify(b,tile,pad,2)
            counts["erase"]=rows.count
        default:throw StudyError("contact66 invalid boundary")
        }
    }
}
#endif

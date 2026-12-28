#if SIM_CHECK
import UIKit
import PencilKit

@MainActor private final class CloseInkProbe:StudyBridge {
    let scope:String
    var current:String
    init(_ scope:String) {self.scope=scope;current=scope}
    var log=[String]()
    var requests=[String]()
    var onFlush:(@MainActor () async throws -> Void)?
    var freshReply:(@MainActor () async throws -> String)?
    var archived=[String:String]()
    var permit:String?
    var retakeReply:(id:String,json:String)?
    var reject:String?
    func call(_ ticket:String,_ operation:String,_ payload:[String:Any]) async throws ->String {
        requests.append(operation)
        let tail=operation=="inkTail" || operation=="flushTail"
        guard ticket=="close",payload["scope"] as? String == (tail ? scope:current) else {
            if ticket=="close",operation=="readRetake",let retakeReply,
               payload["scope"] as? String == scope,payload["retakeID"] as? String == retakeReply.id {
                self.retakeReply=nil
                return retakeReply.json
            }
            throw StudyError("foreign close request")
        }
        if tail || operation=="releaseTail" {
            guard let permit,permit==(payload["permit"] as? String),current != scope else {
                throw StudyError("invalid handoff")
            }
        }
        switch operation {
        case "fresh":
            guard let freshReply,current==scope,payload["protectInk"] as? Bool == true,
                  let request=payload["retakeID"] as? String,request.count==36 else {
                throw StudyError("unexpected fresh request")
            }
            let reply=try await freshReply()
            let next=try JSONDecoder().decode(Paper.self,from:Data(reply.utf8))
            current=next.scope;permit=next.inkPermit
            if reject=="fresh" {
                retakeReply=(request,reply)
                throw StudyError("lost retake response")
            }
            return reply
        case "releaseTail":
            permit=nil
        case "flushTail":
            log.append(operation)
        case "ink","inkTail":
            guard payload["page"] as? Int == 1,let lines=payload["strokes"] as? [[String:Any]],
                  let pk=payload["pencilKit"] as? String,pk.isEmpty==lines.isEmpty
            else {throw StudyError("invalid close ink")}
            let data=try JSONSerialization.data(withJSONObject:payload)
            let row=try JSONDecoder().decode(InkPage.self,from:data)
            if let bytes=Data(base64Encoded:pk),!pk.isEmpty,let brush=row.inkBrush {
                _=try brush.opening(bytes,segments:lines.count)
            } else if !pk.isEmpty || row.inkBrush != nil {throw StudyError("invalid tail brush")}
            if operation=="inkTail" {archived[scope]=pk}
            else {archived[current]=pk}
            log.append("ink\(lines.count)")
        case "mark":
            guard payload["n"] as? Int == 1,let mark=payload["mark"] as? [String:Any],
                  mark["choice"] as? Int == 3,mark["doubt"] as? Bool == false,mark["blue"] as? Bool == false
            else {throw StudyError("invalid close mark")}
            log.append(operation)
        case "pace":
            guard let pace=payload["pace"] as? [String:Any],pace["v"] as? Int == 1,pace["seconds"] as? Int == 8,
                  let items=pace["items"] as? [String:[String:Any]],items.count==1,let item=items["1"],
                  item["seconds"] as? Int == 8,item["quality"] as? String == "focus",item["doubt"] as? Bool == false
            else {throw StudyError("invalid close pace")}
            log.append(operation)
        case "flush":
            log.append(operation)
            try await onFlush?()
        default:throw StudyError("unexpected close operation")
        }
        // Inject a bad acknowledgement only after validating the normal request.
        return operation==reject ? "unexpected":"ok"
    }
}

extension StudyController {
    private func checkRetakeLift(_ source:BoardController,afterReply:Bool) async throws {
        guard var paper=source.paper,let pdf=source.renderer?.source,
              let base=source.tiles.first(where:{$0.page==1}) else {throw StudyError("missing retake fixture")}
        let probe=CloseInkProbe(paper.scope)
        let queue=BoardConnection("close",probe)
        let b=BoardController(connection:queue)
        let tile=PaperTile(base.cut,base.size,[])
        let renderer=PaperRenderer(pdf)
        renderer.intercept={_,_,_ in DispatchWorkItem{}}
        let session=b.inkSession,next="lift-"+UUID().uuidString
        paper.locked=true;paper.pages=[]
        b.layoutBusy=true;b.entry = .rendering
        b.paper=paper;b.geometry=source.geometry;b.renderer=renderer;b.tiles=[tile]
        queue.memo=(paper.hash,pdf)
        tile.attach(b,renderer:renderer,drawing:PKDrawing(),scale:1)
        guard let pad=tile.canvas else {throw StudyError("no retake canvas")}
        defer {probe.onFlush=nil;probe.freshReply=nil}
        @MainActor func lift(){
            let motion=tile.observeInk(at:CGPoint(x:90,y:170))
            tile.canvasViewDidBeginUsingTool(pad)
            motion.observe(CGPoint(x:270,y:170))
            tile.canvasViewDidEndUsingTool(pad)
        }
        @MainActor func publish(_ y:CGFloat) {
            var drawing=pad.drawing
            drawing.strokes.append(InkCodec.stroke([CGPoint(x:90,y:y),CGPoint(x:270,y:y)],pen:b.pens.tool,width:b.pens.width))
            pad.drawing=drawing
            tile.canvasViewDrawingDidChange(pad)
        }
        probe.onFlush={
            probe.onFlush=nil
            lift()
            DispatchQueue.main.async {publish(130)}
        }
        var replacement=paper
        replacement.locked=false;replacement.marks=[:];replacement.inkPermit=UUID().uuidString
        guard var reply=try JSONSerialization.jsonObject(with:JSONEncoder().encode(replacement)) as? [String:Any]
            else {throw StudyError("no replacement reply")}
        reply["scope"]=next
        let json=String(decoding:try JSONSerialization.data(withJSONObject:reply),as:UTF8.self)
        probe.freshReply={
            try self.check(probe.log==["flush","ink1","flush"],"retake sees fully acknowledged old stroke")
            lift()
            if afterReply {probe.reject="fresh"}
            if !afterReply {
                publish(170)
                await b.encoding[1]?.value
                try self.check(probe.requests.last=="fresh" && !b.paperArea.isUserInteractionEnabled,
                               "FIFO parks ink and disables input while web changes owner")
                probe.reject="inkTail" // committed but reply was lost
            }
            return json
        }
        b.load("fresh")
        await b.acting?.value
        try check(probe.current==next && b.paper?.scope==paper.scope && b.inkSession==session &&
                  tile.canvas === pad && !b.busy && !b.paperArea.isUserInteractionEnabled &&
                  queue.failure != nil && queue.inkHandoff != nil &&
                  b.hasPendingInk==afterReply,"unresolved retake preserves the old canvas and recovery")
        let before=probe.requests
        b.load("fresh")
        try check(probe.requests==before && !b.busy,"failed retake cannot make another round")
        if afterReply {publish(170)}
        probe.reject=nil
        b.retrySave()
        await b.acting?.value
        try await queue.flush(next)
        guard let pk=probe.archived[paper.scope],let bytes=Data(base64Encoded:pk) else {throw StudyError("no old ink")}
        let old=try PKDrawing(data:bytes)
        try check(old.strokes.count==2 && probe.archived[next]==nil && probe.permit==nil &&
                  b.paper?.scope==next && b.paper?.inkPermit==nil && b.inkSession != session &&
                  b.drawings.isEmpty && !tile.live && !b.busy && !queue.pending && b.paperArea.isUserInteractionEnabled &&
                  probe.requests.filter{$0=="fresh"}.count==1 &&
                  probe.requests.filter{$0=="readRetake"}.count==(afterReply ? 1:0) &&
                  probe.requests.filter{$0=="inkTail"}.count==(afterReply ? 1:2) &&
                  Array(probe.requests.suffix(3))==["flushTail","releaseTail","flush"],
                  "retake retry saves only old page, retires permission and adopts once")
        var refused=false
        do {_=try await queue.invoke("ink",["scope":paper.scope])} catch {refused=true}
        try check(refused && probe.archived[next]==nil,"new owner refuses ordinary old-scope ink")
    }

    // Real tile, undo history, codec, FIFO and transition guards. Substitute
    // movement observations and delegate order, not a successful save.
    private func checkLiftBarrier(_ source:BoardController) async throws {
        guard let paper=source.paper,let pdf=source.renderer?.source,
              let base=source.tiles.first(where:{$0.page==1}) else {throw StudyError("missing lift fixture")}
        let page=try BoardPage(paper,pdf)
        let probe=CloseInkProbe(paper.scope)
        let b=BoardController(connection:BoardConnection("close",probe))
        let tile=PaperTile(base.cut,base.size,[])
        let renderer=PaperRenderer(pdf)
        renderer.intercept={_,_,_ in DispatchWorkItem{}}
        b.layoutBusy=true
        b.entry = .rendering
        b.paper=paper;b.geometry=page.geometry;b.renderer=renderer;b.tiles=[tile]
        b.onExit={_,_ in}
        let p=b.pens,tool=p.tool,marker=p.markerLine,hold=p.holdLine,back=p.returnAfterErasing
        defer {
            probe.onFlush=nil
            probe.freshReply=nil
            p.tool=tool;p.markerLine=marker;p.holdLine=hold;p.returnAfterErasing=back
        }
        p.tool = .yellow;p.markerLine=false;p.holdLine=false;p.returnAfterErasing=false
        tile.attach(b,renderer:renderer,drawing:PKDrawing(),scale:1)
        guard let pad=tile.canvas else {throw StudyError("missing lift canvas")}
        let a=CGPoint(x:90,y:130),z=CGPoint(x:270,y:130)
        let points=[a,CGPoint(x:180,y:136),z]
        let raw=InkCodec.stroke(points,pen:.yellow,width:16)
        let session=b.inkSession
        @MainActor func lift(moved:Bool=true,cancel:Bool=false) {
            let motion=tile.observeInk(at:a)
            tile.canvasViewDidBeginUsingTool(pad)
            if moved {motion.observe(z)}
            if cancel {tile.cancelInk(motion)}
            tile.canvasViewDidEndUsingTool(pad)
        }
        @MainActor func deliver(_ strokes:[PKStroke]) {
            var drawing=pad.drawing
            drawing.strokes.append(contentsOf:strokes)
            pad.drawing=drawing
            tile.canvasViewDrawingDidChange(pad)
        }
        lift()
        tile.detach()
        try check(b.hasPendingInk && tile.canvas === pad && !b.penActive,
                  "both switches off: lift survives scroll before PencilKit publishes")
        b.close()
        await b.acting?.value
        try check(probe.requests.isEmpty && b.onExit != nil && b.hasPendingInk && !b.busy &&
                  b.toast.text?.contains("다시 시도")==true,"no close or stale flush before last stroke")
        b.load("fresh")
        await b.acting?.value
        var blocked=false
        do {try b.install(page,first:false)} catch {blocked=true}
        try check(blocked && probe.requests.isEmpty && b.inkSession==session && tile.canvas === pad &&
                  b.hasPendingInk && !b.busy,"fresh request and direct replacement preserve old canvas")
        p.markerLine=true
        deliver([raw])
        try await b.flush(paper.scope)
        try check(probe.log==["ink1","flush"] && !b.hasPendingInk && b.recentEdits.count==1 &&
                  pad.drawing.strokes.first?.mask==nil,"late free marker saved once with original switch")

        probe.log=[]
        lift()
        b.travel(redo:false)
        try check(b.recentEdits.count==1 && b.futureEdits.isEmpty,"pending undo cannot consume the previous edit")
        p.markerLine=false
        lift()
        deliver([raw,InkCodec.stroke(points.map{CGPoint(x:$0.x,y:$0.y+50)},pen:.yellow,width:16)])
        try await b.flush(paper.scope)
        let saved=b.sheetInk(1).drawing.strokes
        try check(saved.count==3 && saved[1].mask != nil && saved[2].mask==nil &&
                  b.recentEdits.count==3 && probe.log==["ink3","flush"],"two late lifts keep settings and undo boundaries")
        b.travel(redo:false)
        try check(pad.drawing.strokes.count==2 && pad.drawing.strokes.last?.mask != nil,"undo only the last free stroke")
        b.travel(redo:true)
        try await b.flush(paper.scope)
        try check(pad.drawing.strokes.count==3 && !b.connection.pending,"redo saves all three strokes")

        probe.log=[]
        lift(moved:false)
        try await b.flush(paper.scope)
        lift(cancel:true)
        let route=tile.observeInk(at:a) // a number route has no PK begin/end
        route.observe(z)
        try check(!b.hasPendingInk,"empty contact, cancellation and number routing do not owe a stroke")
        p.tool = .eraser;tile.tune()
        tile.canvasViewDidBeginUsingTool(pad)
        tile.canvasViewDidEndUsingTool(pad)
        try await b.flush(paper.scope)
        try check(!b.hasPendingInk && probe.log==["flush","flush"],"empty eraser has no phantom save")
        p.tool = .yellow;tile.tune()

        lift()
        deliver([InkCodec.stroke([a,z],pen:.yellow,width:16)])
        try await b.flush(paper.scope)

        p.tool=p.writers.pen;tile.tune()
        probe.requests=[]
        probe.onFlush={probe.onFlush=nil;lift()}
        b.grade()
        await b.acting?.value
        try check(probe.requests==["flush"] && !b.busy && b.hasPendingInk && b.paper?.locked==false,
                  "an ordinary pen arriving during flush blocks grade with both switches off")
        let regular=InkCodec.stroke([a,z],pen:p.tool,width:3)
        tile.addInk(InkCodec.stroke([a,CGPoint(x:140,y:170)],pen:p.tool,width:3))
        p.tool = .eraser;tile.tune()
        try check(!pad.isUserInteractionEnabled && b.sheetInk(1).drawing.strokes.count==4,
                  "defer eraser and routed non-answer ink until the previous pen arrives")
        deliver([regular])
        try await b.flush(paper.scope)
        try check(pad.isUserInteractionEnabled && b.sheetInk(1).drawing.strokes.count==6 &&
                  b.recentEdits.count==6 && !b.hasPendingInk,"late ordinary pen and number fallback each commit once")
        p.tool = .yellow;tile.tune()

        // Two visible crops can edit one page. Also cover a stationary
        // sample seen by the delegate, then missing from the lift snapshot.
        let sibling=PaperTile(base.cut,base.size,[])
        b.tiles.append(sibling)
        let prefix=b.sheetInk(1).drawing
        sibling.attach(b,renderer:renderer,drawing:prefix,scale:1)
        let dot=InkCodec.stroke([CGPoint(x:318,y:210)],pen:.yellow,width:12)
        _=tile.observeInk(at:CGPoint(x:318,y:210))
        tile.canvasViewDidBeginUsingTool(pad)
        deliver([dot])
        pad.drawing=prefix
        tile.canvasViewDidEndUsingTool(pad)
        var refused=false
        do {try await b.flush(paper.scope)} catch {refused=true}
        var rejected=false
        let applied=b.commitInk([1:InkStack()],rejected:{rejected=true})
        try check(refused && b.hasPendingInk && rejected && !applied && b.connection.failure==nil,
                  "an observed dot survives empty cleanup and rejects a competing replacement")
        sibling.addInk(InkCodec.stroke([CGPoint(x:95,y:290),CGPoint(x:185,y:290)],pen:.black,width:2))
        deliver([dot])
        let merged=b.sheetInk(1).drawing.strokes
        try check(merged.count==8 && merged[6].ink.inkType != .marker && merged[7].ink.inkType == .marker &&
                  sibling.canvas?.drawing.strokes.count==8 && pad.drawing.strokes.count==8,
                  "late dot appends to the latest sibling crop without losing ordinary ink")
        b.travel(redo:false)
        try check(b.sheetInk(1).drawing.strokes.count==7 && pad.drawing.strokes.last?.ink.inkType != .marker,
                  "undo late dot keeps the other crop")
        b.travel(redo:false)
        try await b.flush(paper.scope)
        try check(b.sheetInk(1).drawing.strokes.count==6 && b.recentEdits.count==6,
                  "undo sibling restores the original six")
        sibling.detach()
        probe.log=[]
        probe.onFlush={
            probe.onFlush=nil
            lift()
            DispatchQueue.main.async {deliver([InkCodec.stroke([a,z],pen:.yellow,width:16)])}
        }
        b.close()
        await b.acting?.value
        try check(probe.log==["flush","ink7","flush"] && b.entry == .leaving && b.onExit==nil &&
                  !b.hasPendingInk && b.encoding.isEmpty && !b.connection.pending,
                  "lift during acknowledgement forces a current save before exit")
        tile.detach()
        try check(!tile.live,"resolved contact releases the tile")
        note("trace","LIFT-BARRIER complete: close, fresh, delayed pair, undo, empty, cancel, erase and late acknowledgement")
    }

    // Inject changes inside the reply, never by racing a timer. Exercise the
    // same save barrier used by close, grade and topic/attempt transitions.
    func verifyCloseInk(_ source:BoardController,_ bad:InkStack) async throws {
        try await checkLiftBarrier(source)
        try await checkRetakeLift(source,afterReply:false)
        try await checkRetakeLift(source,afterReply:true)
        note("trace","RETAKE-LIFT complete: old ink before, during, after move and lost reply")
        guard let paper=source.paper else {throw StudyError("missing paper")}
        let scope=paper.scope,good=source.sheetInk(1)
        let probe=CloseInkProbe(scope)
        let queue=BoardConnection("close",probe)
        let board=BoardController(connection:queue)
        board.paper=paper
        board.geometry=source.geometry
        board.busy=true
        defer {probe.onFlush=nil}

        probe.onFlush={
            probe.onFlush=nil
            try self.check(board.commitInk([1:good]),"late single during flush")
        }
        try await board.flush(scope)
        try check(probe.log==["flush","ink1","flush"] && !queue.pending && board.encoding.isEmpty,
                  "close waits for late ink and a second acknowledgement")

        probe.log=[]
        queue.holdInk(StudyError("superseded")) {
            try self.check(board.commitInk([1:InkStack()]),"genuine clear during retry")
            return nil
        }
        queue.retry()
        try await board.flush(scope)
        try check(probe.log.filter{$0 != "flush"}==["ink0"] && probe.log.last=="flush" &&
                  board.encoding.isEmpty && !queue.pending,"retry cannot bypass late deletion")

        // An empty FIFO alone cannot prove the last acknowledgement is current.
        probe.log=[]
        probe.onFlush={
            probe.onFlush=nil
            let item:[String:Any]=["seconds":8,"quality":"focus","doubt":false,"assisted":false]
            let pace:[String:Any]=["v":1,"seconds":8,"items":["1":item]]
            queue.send("mark",["scope":scope,"n":1,"mark":Pick(choice:3).dictionary],replace:"a1")
            queue.send("pace",["scope":scope,"pace":pace],replace:"pace")
            _ = try await queue.flush(scope)
        }
        try await board.flush(scope)
        try check(probe.log==["flush","mark","pace","flush","flush"],"recheck even a fully acknowledged intervening FIFO")

        probe.log=[]
        probe.onFlush={
            let next=board.sheetInk(1).drawing.strokes.isEmpty ? good:InkStack()
            try self.check(board.commitInk([1:next]),"continued input")
        }
        board.busy=false
        board.layoutBusy=true // The detached board must not persist a scroll position.
        board.onExit={_,_ in}
        board.close()
        await board.acting?.value
        probe.onFlush=nil
        try check(!board.busy && board.onExit != nil && probe.log.filter{$0=="flush"}.count==3 &&
                  queue.failure==nil && board.sheetInk(1)==good && board.toast.text?.contains("다시 시도")==true,
                  "bound continuous edits without losing the latest version")
        board.onExit=nil
        board.layoutBusy=false
        try await board.flush(scope)
        try check(Array(probe.log.suffix(2))==["ink1","flush"] && board.encoding.isEmpty && !queue.pending,
                  "explicit retry settles latest version")

        probe.log=[]
        probe.onFlush={
            probe.onFlush=nil
            try self.check(board.commitInk([1:bad]),"late conversion failure")
        }
        var stopped=false
        do {try await board.flush(scope)} catch {stopped=true}
        try check(stopped && probe.log==["flush"] && queue.failure != nil && queue.pending && board.sheetInk(1)==bad,
                  "late invalid drawing cannot acknowledge close or send a blank")
        try check(board.commitInk([1:good]),"supersede late conversion failure")
        queue.retry()
        try await board.flush(scope)
        try check(probe.log==["flush","ink1","flush"] && !queue.pending,"late error retry keeps latest ink")

        probe.log=[]
        probe.reject="ink"
        try check(board.commitInk([1:InkStack()]),"queue clear before invalid reply")
        stopped=false
        do {try await board.flush(scope)} catch {stopped=true}
        try check(stopped && queue.pending && queue.failure != nil,"unexpected ink acknowledgement retains FIFO")
        probe.reject=nil
        queue.retry()
        try await board.flush(scope)
        try check(probe.log==["ink0","ink0","flush"],"retry unacknowledged clear")
        probe.log=[]
        probe.reject="flush"
        board.grade()
        await board.acting?.value
        try check(!board.busy && probe.log==["flush"] && queue.failure==nil && board.paper?.locked==false,
                  "refuse an invalid flush reply before grade")
        probe.reject=nil

        probe.log=[]
        let attempt=Task { @MainActor in
            do {try await board.flush(scope);return false}
            catch is CancellationError {return true}
            catch {return false}
        }
        probe.onFlush={attempt.cancel()}
        let cancelled=await attempt.value
        probe.onFlush=nil
        try check(cancelled && probe.log==["flush"] && !queue.pending,"cancel during response")

        probe.log=[]
        probe.onFlush={board.inkSession=UUID()}
        stopped=false
        do {try await board.flush(scope)} catch {stopped=true}
        probe.onFlush=nil
        try check(stopped && probe.log==["flush"],"same scope reinstalled during reply")
        try check(board.commitInk([1:good]),"old session starts encoding")
        board.inkSession=UUID()
        board.versions.removeAll()
        await board.encoding[1]?.value
        try check(board.encoding.isEmpty && probe.log==["flush"],"retire stale conversion without sending")
        try check(board.commitInk([1:InkStack()]) && board.commitInk([1:good]),"replace pending conversion")
        try await board.flush(scope)
        try check(probe.log==["flush","ink1","flush"] && board.encoding.isEmpty && !queue.pending,
                  "new session owns its slot and final acknowledgement")
        try await InjectedContactProbe().run(source)
        try await DrainProbe().run(source)
    }
}

// C isolates delegate ordering. This trace does not claim physical touches
// or web database writes. Keep the baseline check stream independent.
@MainActor private final class InjectedContactProbe:StudyBridge {
    private var scope=""
    private var requests=[String]()
    private var saved:Data?
    private var stage="setup"
    private var steps=[String]()
    private var blocked=0
    private var restored=false

    func call(_ ticket:String,_ operation:String,_ payload:[String:Any]) async throws ->String {
        requests.append(operation)
        guard ticket=="contact",payload["scope"] as? String == scope else {throw StudyError("C owner")}
        switch operation {
        case "mark":
            guard payload["n"] as? Int == 1,let pick=payload["mark"] as? [String:Any],
                  pick["choice"] as? Int == 2,pick["doubt"] as? Bool == false,pick["blue"] as? Bool == false
            else {throw StudyError("C mark")}
        case "ink":
            guard saved==nil,stage=="late" else {throw StudyError("C unexpected ink")}
            saved=try JSONSerialization.data(withJSONObject:payload)
        case "flush":break
        default:throw StudyError("C unexpected request")
        }
        return "ok"
    }

    private func record(_ board:BoardController,ok:Bool) throws {
        let report:[String:Any]=[
            "v":1,"kind":"injected-contact","ok":ok,"stage":stage,"steps":steps,
            "blocked":blocked,"ink":requests.filter{$0=="ink"}.count,"grade":requests.filter{$0=="grade"}.count,
            "pending":board.hasPendingInk,"restored":restored
        ]
        let docs=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
        try JSONSerialization.data(withJSONObject:report,options:.sortedKeys)
            .write(to:docs.appendingPathComponent("cycle10-c.json"),options:.atomic)
    }

    func run(_ source:BoardController) async throws {
        let b=BoardController(connection:BoardConnection("contact",self))
        do {
            try record(b,ok:false)
            try await exercise(b,source)
            stage="complete"
            try record(b,ok:true)
        } catch {
            try? record(b,ok:false)
            throw error
        }
    }

    private func exercise(_ b:BoardController,_ source:BoardController) async throws {
        guard var paper=source.paper,let pdf=source.renderer?.source,
              let base=source.tiles.first(where:{$0.page==1}) else {throw StudyError("C fixture")}
        scope=paper.scope
        paper.locked=false;paper.graded=false;paper.pages=[];paper.marks=[:]
        let tile=PaperTile(base.cut,base.size,[])
        let renderer=PaperRenderer(pdf)
        renderer.intercept={_,_,_ in DispatchWorkItem{}}
        b.layoutBusy=true;b.entry = .rendering;b.onExit={_,_ in}
        b.paper=paper;b.geometry=source.geometry;b.renderer=renderer;b.tiles=[tile]
        tile.attach(b,renderer:renderer,drawing:PKDrawing(),scale:1)
        defer {b.toastWork?.cancel();tile.detach()}
        guard let pad=tile.canvas else {throw StudyError("C canvas")}
        let session=b.inkSession,a=CGPoint(x:90,y:130),tip=CGPoint(x:90.01,y:130)
        var expected=[String]()
        @MainActor func requireBlank(pending:Bool) throws {
            guard tile.canvas === pad,!b.penActive,tile.pendingInk==pending,b.hasPendingInk==pending,
                  pad.drawing.strokes.isEmpty,b.sheetInk(1).drawing.strokes.isEmpty,
                  b.versions.isEmpty,b.encoding.isEmpty,b.batchPreparation==nil,b.inkSession==session,
                  b.paper?.scope==scope,b.paper?.picked==1,b.paper?[1].choice==2,b.recentEdits.count==1,
                  b.canMark,b.onExit != nil,!b.connection.pending,b.connection.acknowledged==1,
                  requests==expected else {throw StudyError("C blank state")}
        }
        @MainActor func emptyLift() throws ->InkMotion {
            let motion=tile.observeInk(at:a)
            tile.canvasViewDidBeginUsingTool(pad)
            guard b.penActive && b.hasPendingInk else {throw StudyError("C begin")}
            tile.canvasViewDidEndUsingTool(pad)
            try requireBlank(pending:true)
            return motion
        }
        stage="route"
        let route=tile.observeInk(at:a)
        route.observe(tip) // a routed choice has no PencilKit begin or end
        b.answer(1,2,blue:false)
        guard route.moved,!b.hasPendingInk else {throw StudyError("C route")}
        try await b.flush(scope)
        expected=["mark","flush"]
        try requireBlank(pending:false)
        steps.append(stage)

        stage="empty"
        _=try emptyLift()
        try await b.flush(scope)
        expected.append("flush")
        try requireBlank(pending:false)
        steps.append(stage)

        stage="cancel"
        let cancelled=try emptyLift()
        cancelled.observe(tip)
        tile.cancelInk(cancelled)
        guard cancelled.moved,cancelled.cancelled,!b.hasPendingInk else {throw StudyError("C cancellation")}
        try await b.flush(scope)
        expected.append("flush")
        try requireBlank(pending:false)
        steps.append(stage)

        // Same final movement after lift, before the empty-contact callback.
        // No cancellation and no drawing yet.
        for attempt in 1...3 {
            stage="blocked\(attempt)"
            if attempt==1 {
                let motion=try emptyLift()
                motion.observe(tip)
                guard motion.moved,!motion.cancelled else {throw StudyError("C final movement")}
                tile.detach()
            }
            try requireBlank(pending:true)
            b.toast.text=nil
            if attempt==2 {b.close()} else {b.grade()}
            guard b.busy,let action=b.acting else {throw StudyError("C action not started")}
            await action.value
            try Task.checkCancellation()
            guard b.toast.text=="저장 중 필기가 바뀌었어요. 입력을 마친 뒤 다시 시도해 주세요."
            else {throw StudyError("C rejection")}
            try requireBlank(pending:true)
            blocked+=1
            steps.append(stage)
            try record(b,ok:false)
        }

        stage="late"
        let stroke=InkCodec.stroke([a,CGPoint(x:103,y:150),CGPoint(x:111,y:132)],pen:b.pens.tool,width:b.pens.width)
        var drawing=pad.drawing
        drawing.strokes.append(stroke)
        pad.drawing=drawing
        tile.canvasViewDrawingDidChange(pad)
        try await b.flush(scope)
        try await b.flush(scope) // a second barrier must not resend the stroke
        guard let saved,requests==expected+["ink","flush","flush"],b.connection.acknowledged==2,
              b.connection.failure==nil,b.inkSession==session,b.paper?.scope==scope,b.paper?[1].choice==2,
              b.versions==[1:1],b.recentEdits.count==2,!b.hasPendingInk,tile.canvas === pad
        else {throw StudyError("C late save")}
        try b.requireSettledInk(session,scope:scope)
        let row=try JSONDecoder().decode(InkPage.self,from:saved)
        guard row.page==1,row.strokes.count==1,row.inkBrush != nil else {throw StudyError("C row")}
        let opened=try InkCodec.openPage(row,size:base.size)
        try InkArchive.verify([stroke],b.sheetInk(1).drawing.strokes)
        try InkArchive.verify([stroke],opened.drawing.strokes)
        restored=true
        tile.detach()
        guard !tile.live,!b.hasPendingInk else {throw StudyError("C release")}
        steps.append(stage)
    }
}

// Only the bridge and input order are synthetic. Use the real save barrier,
// FIFO, delayed encoder and board commands. Do not add to the baseline trace.
@MainActor private final class DrainProbe:SaveRecheckHost {
    var activeTicket:String?="drain"
    weak var presentedViewController:UIViewController?
    private var scope=""
    private var calls=[String]()
    private var changes=[Int]()
    private var nested=false
    private var rejectMark=false
    private var onFlush:(@MainActor ()->Void)?
    private var row:InkPage?
    private var stage="setup"
    private var steps=[String]()
    private var reasons=[[String]]()

    private func observe(_ status:SaveStatus) {
        // These are closed enums. Never stringify an error or a payload.
        reasons.append([String(describing:status.first),String(describing:status.current)])
    }

    func call(_ ticket:String,_ operation:String,_ payload:[String:Any]) async throws ->String {
        calls.append(operation)
        guard ticket==activeTicket,payload["scope"] as? String == scope,
              let board=presentedViewController as? BoardController else {throw StudyError("drain owner")}
        switch operation {
        case "mark":
            guard payload["n"] as? Int == 1,let pick=payload["mark"] as? [String:Any],
                  pick["choice"] as? Int == 2 else {throw StudyError("drain mark")}
            if rejectMark {rejectMark=false;throw StudyError("injected mark refusal")}
        case "flush":
            if !nested,!changes.isEmpty {
                nested=true
                defer {nested=false}
                for _ in 0..<changes.removeFirst() {
                    board.connection.send("mark",["scope":scope,"n":1,"mark":Pick(choice:2).dictionary],replace:"a1")
                }
                _=try await board.connection.flush(scope)
            }
            let send=onFlush
            onFlush=nil
            send?()
        case "ink":
            guard row==nil else {throw StudyError("duplicate late ink")}
            row=try JSONDecoder().decode(InkPage.self,from:JSONSerialization.data(withJSONObject:payload))
        default:throw StudyError("unexpected drain operation")
        }
        return "ok"
    }

    private func record(_ ok:Bool) throws {
        let receipt:[String:Any]=["v":1,"kind":"synthetic-drain","ok":ok,"stage":stage,"steps":steps,"reasons":reasons,
            "ink":calls.filter{$0=="ink"}.count,"grade":calls.filter{$0=="grade"}.count,
            "leave":calls.filter{$0=="leave"}.count]
        let docs=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
        try JSONSerialization.data(withJSONObject:receipt,options:.sortedKeys)
            .write(to:docs.appendingPathComponent("cycle10-drain.json"),options:.atomic)
    }

    func run(_ source:BoardController) async throws {
        try record(false)
        do {
            try await exercise(source)
            stage="complete"
            try record(true)
        } catch {
            try? record(false)
            throw error
        }
    }

    private func expectBlock(_ b:BoardController) async throws {
        do {try await b.flush(scope)}
        catch let error as StudyError where error.errorDescription=="저장 중 필기가 바뀌었어요. 입력을 마친 뒤 다시 시도해 주세요." {return}
        throw StudyError("drain unexpectedly passed")
    }

    private func exercise(_ source:BoardController) async throws {
        guard var paper=source.paper,let pdf=source.renderer?.source,
              let base=source.tiles.first(where:{$0.page==1}) else {throw StudyError("drain fixture")}
        scope=paper.scope
        paper.pages=[];paper.marks=[:];paper.locked=false;paper.graded=false
        let queue=BoardConnection("drain",self)
        let b=BoardController(connection:queue)
        presentedViewController=b
        let tile=PaperTile(base.cut,base.size,[]),renderer=PaperRenderer(pdf)
        renderer.intercept={_,_,_ in DispatchWorkItem{}}
        b.layoutBusy=true;b.entry = .rendering;b.onExit={_,_ in}
        b.paper=paper;b.geometry=source.geometry;b.renderer=renderer;b.tiles=[tile]
        tile.attach(b,renderer:renderer,drawing:PKDrawing(),scale:1)
        defer {onFlush=nil;tile.saveProbe=nil;b.toastWork?.cancel();tile.detach()}
        guard let pad=tile.canvas else {throw StudyError("drain canvas")}
        var events=[String]()
        tile.saveProbe={events.append($0)}
        let a=CGPoint(x:90,y:130)
        @MainActor func lift()->InkMotion {
            let motion=tile.observeInk(at:a)
            tile.canvasViewDidBeginUsingTool(pad)
            tile.canvasViewDidEndUsingTool(pad)
            motion.observe(CGPoint(x:90.01,y:130))
            return motion
        }

        stage="steady"
        b.answer(1,2,blue:false)
        changes=[3]
        try await b.flush(scope)
        guard b.saveStatus==nil,b.paper?[1].choice==2,queue.acknowledged==4,
              calls==["mark","flush","mark","mark","mark","flush","flush"],
              !b.hasPendingInk,b.versions.isEmpty else {throw StudyError("unstable normal pick")}
        steps.append(stage)

        stage="churn"
        changes=[1,1,1]
        try await expectBlock(b)
        guard let old=b.saveStatus,old.first == .acknowledgement,old.current == .confirmation,
              !old.persistent,old.action == .recheck,
              queue.acknowledged==7,!queue.pending else {throw StudyError("drain approval changes")}
        observe(old)
        let before=calls
        activeTicket=nil;b.recheckSave(old);activeTicket="drain"
        b.disconnected=true;b.recheckSave(old);b.disconnected=false
        b.penActive=true;b.recheckSave(old);b.penActive=false
        guard !b.busy,calls==before else {throw StudyError("invalid recheck")}
        changes=[1,1,1]
        b.recheckSave(old)
        guard b.busy,let task=b.acting,b.saveStatus?.action == .wait else {throw StudyError("missing recheck")}
        b.recheckSave(old)
        guard b.acting==task else {throw StudyError("overlapping recheck")}
        await task.value
        guard let retry=b.saveStatus,retry.persistent,retry.first==old.first,
              !b.busy,queue.acknowledged==10 else {throw StudyError("missing persistent refusal")}
        b.recheckSave(retry)
        await b.acting?.value
        guard b.saveStatus==nil,!b.busy,!queue.pending,queue.acknowledged==10 else {throw StudyError("approval recovery")}
        steps.append(stage)

        stage="retained"
        rejectMark=true
        queue.send("mark",["scope":scope,"n":1,"mark":Pick(choice:2).dictionary],replace:"a1")
        do {try await b.flush(scope);throw StudyError("mark was not rejected")}
        catch let error as StudyError where error.errorDescription=="injected mark refusal" {}
        guard let rejected=b.saveStatus,rejected.first == .write,rejected.action == .retry,
              !rejected.canReverse else {throw StudyError("missing queue refusal")}
        let start=calls.count
        var late:InkMotion?
        onFlush={late=lift()}
        b.recheckSave(rejected)
        await b.acting?.value
        guard let late,let live=b.saveStatus,b.hasPendingInk,live.current == .movement,live.first == .write,
              queue.retainedFailure,queue.acknowledged==11 else {throw StudyError("missing current contact")}
        observe(live)
        tile.cancelInk(late)
        try await expectBlock(b)
        guard let held=b.saveStatus,held.first == .write,held.current == .retained,
              held.action == .retry,held.persistent,!b.hasPendingInk,
              Array(calls.dropFirst(start))==["mark","flush"] else {throw StudyError("lost retained reason")}
        observe(held)
        b.recheckSave(held)
        await b.acting?.value
        guard b.saveStatus==nil,!queue.pending,!queue.retainedFailure,
              Array(calls.dropFirst(start))==["mark","flush","flush"] else {throw StudyError("replayed confirmed mark")}
        steps.append(stage)

        stage="late"
        _=lift()
        tile.detach()
        try await expectBlock(b)
        guard let waiting=b.saveStatus,waiting.first == .movement,waiting.current == .movement,
              waiting.action == .recheck,tile.canvas === pad else {throw StudyError("contact escaped")}
        observe(waiting)
        b.recheckSave(old)
        guard !b.busy else {throw StudyError("stale status")}
        b.recheckSave(waiting)
        guard b.busy else {throw StudyError("missing late check")}
        let stroke=InkCodec.stroke([a,CGPoint(x:103,y:150),CGPoint(x:111,y:132)],pen:b.pens.tool,width:b.pens.width)
        var drawing=pad.drawing
        drawing.strokes.append(stroke)
        pad.drawing=drawing
        tile.canvasViewDrawingDidChange(pad)
        guard let writing=b.saveStatus,writing.first == .movement,writing.current == .encoding,
              writing.action == .wait else {throw StudyError("missing current encoder")}
        observe(writing)
        await b.acting?.value
        guard let row,row.page==1,row.strokes.count==1,row.inkBrush != nil,b.saveStatus==nil,
              b.versions==[1:1],b.paper?[1].choice==2,b.recentEdits.count==2,!queue.pending,
              !b.hasPendingInk,!b.busy,queue.acknowledged==12,Array(calls.suffix(2))==["ink","flush"],
              events.filter({$0 != "empty-check"})==["begin","end","cancel","begin","end","detach-held","append"]
        else {throw StudyError("late save state")}
        try InkArchive.verify([stroke],InkCodec.openPage(row,size:base.size).drawing.strokes)
        steps.append(stage)

        stage="session"
        changes=[1,1,1]
        try await expectBlock(b)
        guard let previous=b.saveStatus else {throw StudyError("missing old issue")}
        let sent=calls
        let session=b.inkSession
        onFlush={b.inkSession=UUID()}
        b.recheckSave(previous)
        await b.acting?.value
        guard b.inkSession != session,!b.busy,b.saveStatus==nil else {throw StudyError("stale reply")}
        b.recheckSave(previous)
        guard b.saveStatus==nil,!b.busy,calls==sent+["flush"],b.onExit != nil,b.paper?.graded==false,
              !calls.contains("grade"),!calls.contains("leave") else {throw StudyError("retired issue")}
        steps.append(stage)
    }
}
#endif

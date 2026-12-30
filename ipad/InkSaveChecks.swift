#if SIM_CHECK
import UIKit
import PencilKit

@MainActor private final class SaveRecoveryBridge:StudyBridge {
    let scope:String
    var writes=[InkPage]()
    var events=[String]()
    var flushes=0
    var rejectFlush=false
    init(_ scope:String) {self.scope=scope}
    func call(_ ticket:String,_ operation:String,_ payload:[String:Any]) async throws ->String {
        guard ticket=="save-recovery",payload["scope"] as? String == scope else {throw StudyError("wrong save owner")}
        events.append(operation)
        if operation=="mark",payload["n"] as? Int == 1,
           let mark=payload["mark"] as? [String:Any],mark["choice"] as? Int == 3 {return "ok"}
        if operation=="flush" {
            flushes+=1
            return rejectFlush ? "unconfirmed":"ok"
        }
        guard operation=="ink" else {throw StudyError("unexpected recovery operation")}
        let data=try JSONSerialization.data(withJSONObject:payload)
        let row=try JSONDecoder().decode(InkPage.self,from:data)
        guard row.page==1,let pk=row.pencilKit,pk.isEmpty==row.strokes.isEmpty else {throw StudyError("invalid ink row")}
        if let bytes=Data(base64Encoded:pk),!pk.isEmpty,let brush=row.inkBrush {
            _=try brush.opening(bytes,segments:row.strokes.count)
        } else if !pk.isEmpty || row.inkBrush != nil {throw StudyError("invalid save brush")}
        writes.append(row)
        return "ok"
    }
}

extension StudyController {
    func verifySaveRecovery(_ source:BoardController,_ residue:InkStack) async throws {
        let bad=InkResidueChecks.invalid(residue)
        guard var paper=source.paper,let geometry=source.geometry,geometry.pages.count>1 else {
            throw StudyError("missing save test geometry")
        }
        let size=geometry.pages[1]
        let line=HeldLine(CGPoint(x:100,y:130),CGPoint(x:360,y:130),zoom:2.22,marker:true)
        var stripe=line.stroke(16,ink:PKInk(.marker,color:UIColor(rgb:0xffd922).withAlphaComponent(0.42)))
        let first=CGRect(x:16,y:0.65,width:76,height:4.25),second=CGRect(x:132,y:0.65,width:100,height:4.25)
        let cut=UIBezierPath(rect:first)
        cut.append(UIBezierPath(rect:second))
        stripe.mask=cut
        let state=InkStack(PKDrawing(strokes:[stripe]),rows:[[0,7,-1]])
        try verifyProtectedRecovery(state,size)
        let portable=InkCodec.lines(state.drawing,size:size)
        let bands=portable.sorted {($0.points.first ?? 0)<($1.points.first ?? 0)}
        guard bands.count==2,bands.allSatisfy({$0.points.count==4}) else {throw StudyError("missing side bands")}
        for (row,band) in zip(bands,[first,second]) {
            let area=band.applying(stripe.transform)
            let p=row.points
            let x=CGFloat(p[0])*size.width/10000,end=CGFloat(p[2])*size.width/10000
            let y=CGFloat(p[1])*size.height/10000
            try check(row.tool=="yellow" && row.rgb==0xffd922 && abs((row.alpha ?? 0)-0.42)<0.02 &&
                      row.width>=5 && x<end && p[1]==p[3] && x-row.width/2>=area.minX && end+row.width/2<=area.maxX &&
                      y-row.width/2>=area.minY && y+row.width/2<=area.maxY,
                      "clipped marker capsule stays in its own band after rounding")
        }
        var split=stripe
        let mixedMask=UIBezierPath(rect:first)
        mixedMask.append(UIBezierPath(rect:CGRect(x:132,y:-5,width:100,height:10)))
        split.mask=mixedMask
        let partial=InkStack(PKDrawing(strokes:[split]),rows:[[0,7,-1]])
        let combined=try InkCodec.storagePage(partial,page:1,size:size)
        let fragments=combined.strokes.sorted {($0.points.first ?? 0)<($1.points.first ?? 0)}
        guard fragments.count==2,fragments.allSatisfy({$0.points.count==4}) else {
            throw StudyError("side band beside a surviving centre")
        }
        let side=fragments[0],centre=fragments[1]
        let restoredSplit=InkCodec.decode(combined,size:size)
        let again=InkCodec.lines(restoredSplit,size:size)
        try check(side.points==bands[0].points && side.width==bands[0].width &&
                  side.points[2]<centre.points[0] && side.points[1]>centre.points[1] &&
                  abs(centre.width-16)<0.02 && again.count==2 && restoredSplit.strokes.count==1 &&
                  combined.inkStack==state.rows,"one native marker retains its side band and separate centre segment")
        let reversed=try InkCodec.batchPage(state,page:1,size:size,reverse:true,remaining:16*1024*1024)
        let mixed=try InkCodec.batchPage(InkStack(),page:2,size:size,reverse:false,remaining:16*1024*1024)
        try check(reversed.strokes.count==2 && reversed.inkStack==state.rows &&
                  mixed.strokes.isEmpty && mixed.pencilKit=="","batch restores both mask islands beside a genuine clear")
        var rotated=stripe
        rotated.transform=CGAffineTransform(a:0,b:1,c:-1.55,d:0,tx:450.014,ty:228.017)
        let vertical=InkCodec.lines(PKDrawing(strokes:[rotated]),size:size)
        try check(vertical.count==2 && vertical.allSatisfy({$0.points.count==4 && $0.points[0]==$0.points[2]}),
                  "rotated retained bands use the stroke transform once")
        var thin=stripe
        thin.mask=UIBezierPath(rect:CGRect(x:18,y:2,width:80,height:1))
        let sliver=InkStack(PKDrawing(strokes:[thin]))
        try check(InkCodec.lines(sliver.drawing,size:size).isEmpty,"never widen an unrepresentable sliver")
        var rejected=false
        do {_=try InkCodec.storagePage(sliver,page:1,size:size)}
        catch InkSaveFailure.projection {rejected=true}
        try check(rejected,"a native-only page cannot become a successful write")
        var holed=stripe
        let hole=CGPath(rect:CGRect(x:50,y:2,width:4,height:1),transform:nil)
        holed.mask=UIBezierPath(cgPath:CGPath(rect:first,transform:nil).subtracting(hole,using:.winding))
        try check(InkCodec.lines(PKDrawing(strokes:[holed]),size:size).isEmpty,
                  "never bridge a hole inside the proposed replacement band")
        var filled=holed
        filled.mask=UIBezierPath(rect:first)
        do {
            try InkArchive.verify([holed],[filled])
            throw StudyError("accepted a filled marker hole")
        } catch InkArchive.Fault.mask {}
        do {
            try InkArchive.verify([stripe],[filled])
            throw StudyError("accepted a missing marker island")
        } catch InkArchive.Fault.mask {}
        var tagged=state
        tagged.tags[1]=InkTag(group:1,layer:0)
        rejected=false
        do {_=try InkCodec.storagePage(tagged,page:1,size:size)}
        catch InkSaveFailure.layers {rejected=true}
        try check(rejected,"metadata must address real PencilKit strokes, not portable fragments")
        try await InkResidueChecks.run(source,pen:residue,band:sliver,hole:InkStack(PKDrawing(strokes:[holed])))
        let export=try InkCodec.recoveryPage(sliver,page:1,size:size)
        let support=try JSONDecoder().decode(InkPage.self,from:JSONEncoder().encode(export))
        let retained=InkCodec.decode(support,size:size)
        guard support.inkBrush?.rows.first?.last==0 else {throw StudyError("native-only recovery lost its brush")}
        try check(support.strokes.isEmpty && retained.strokes.count==1 && retained.strokes.first?.mask != nil,
                  "recovery file retains masked native ink without sending a blank page")
        let dot=InkCodec.stroke([CGPoint(x:80,y:120)],pen:.black,width:1.8)
        let dotPage=try InkCodec.storagePage(InkStack(PKDrawing(strokes:[dot])),page:1,size:size)
        try check(dotPage.strokes.count==1 && dotPage.strokes[0].points.count>=2,"tap survives portable rounding")

        // A detached board cannot touch the live session or present a modal.
        // Exercise its real queue, failure latch, recovery menu and retry barrier.
        paper.locked=true
        let bridge=SaveRecoveryBridge(paper.scope),queue=BoardConnection("save-recovery",bridge)
        let board=BoardController(connection:queue)
        board.paper=paper;board.geometry=geometry;board.bar.owner=board
        queue.changed={ [weak board] in board?.saveState() }
        defer {queue.changed=nil;board.toastWork?.cancel()}
        board.protectedInkPages.insert(1)
        var refused=false
        guard !board.commitInk([1:state],rejected:{refused=true}),refused,
              !board.commitInk([1:state],fromCanvas:true),board.encoding.isEmpty,
              board.recentEdits.isEmpty,bridge.writes.isEmpty,!queue.pending else {
            throw StudyError("unverified page became editable")
        }
        board.protectedInkPages.remove(1)
        try check(board.commitInk([1:bad]),"seed an unprojectable native edit")
        var blocked=false
        do {try await board.flush(paper.scope)} catch {blocked=true}
        let menu=board.bar.extra.menu?.children.map(\.title) ?? []
        try check(blocked && !board.paperArea.isUserInteractionEnabled && board.bar.detail.text=="저장 확인 필요" &&
                  menu.contains("저장 문제 및 복구") && menu.contains("저장 다시 시도") &&
                  board.claimSaveNotice(requested:false),"failure remains accessible with a single automatic notice")
        board.saveState()
        board.penActive=true
        try check(!board.claimSaveNotice(requested:true),"manual recovery waits for an active stroke")
        board.penActive=false
        try check(!board.claimSaveNotice(requested:false) && board.claimSaveNotice(requested:true),
                  "passive repeat stays closed, explicit recovery can reopen")
        board.retrySave()
        await board.acting?.value
        try check(queue.pending && queue.failure != nil && bridge.writes.isEmpty && !board.busy &&
                  board.sheetInk(1)==bad && !board.claimSaveNotice(requested:false),"failed retry keeps ink and the notice latch")
        try check(board.commitInk([1:state]),"late masked revision supersedes failure")
        bridge.rejectFlush=true
        board.retrySave()
        await board.acting?.value
        try check(bridge.writes.count==1 && bridge.flushes==1 && queue.pending && queue.failure != nil &&
                  !board.paperArea.isUserInteractionEnabled && queue.failedEdit==nil,
                  "unconfirmed retry flush retains recovery without allowing an acknowledged edit to be removed")
        bridge.rejectFlush=false
        board.retrySave()
        await board.acting?.value
        try check(bridge.writes.count==1 && bridge.flushes==2 && !queue.pending && queue.failure==nil &&
                  !board.issueVisible && board.paperArea.isUserInteractionEnabled,"retry flush without a duplicate write")
        var row=bridge.writes[0]
        row.projection=2
        let restored=InkCodec.decode(row,size:size,legacy:CGAffineTransform(translationX:60,y:70))
        guard let stroke=restored.strokes.first,let mask=stroke.mask else {throw StudyError("lost restored mask")}
        try check(restored.strokes.count==1 && row.strokes.count==2 && row.inkStack==state.rows &&
                  abs(stroke.transform.tx-100)<0.05 && mask.contains(CGPoint(x:32,y:2)) &&
                  !mask.contains(CGPoint(x:110,y:2)) && mask.contains(CGPoint(x:160,y:2)),
                  "fresh decode preserves mask gap, transform, layers and group")
        let good=source.sheetInk(1)
        let all=good.drawing.strokes+sliver.drawing.strokes+residue.drawing.strokes
        let mixedInk=InkStack(PKDrawing(strokes:all),rows:[[1,7,0],[2,8,1]])
        try probeResidue(mixedInk,size:size)
        let full=try InkCodec.storagePage(mixedInk,page:1,size:size)
        let copy=InkCodec.decode(full,size:size)
        try check(full.strokes.count==1 && copy.strokes.count==3 && full.inkStack==mixedInk.rows &&
                  copy.strokes[1].mask?.contains(CGPoint(x:28,y:2.5))==true &&
                  copy.strokes[1].mask?.contains(CGPoint(x:28,y:0))==false &&
                  copy.strokes[2].mask?.contains(CGPoint(x:90,y:81.5))==true,
                  "one portable neighbour does not lose the thin marker or masked pen in the native archive")
        let repeated=try InkCodec.storagePage(InkStack(copy,rows:full.inkStack),page:1,size:size)
        let twice=InkCodec.decode(repeated,size:size)
        guard repeated.strokes.count==1,repeated.inkStack==mixedInk.rows,twice.strokes.count==3,
              twice.strokes[1].mask?.contains(CGPoint(x:28,y:2.5))==true,
              twice.strokes[1].mask?.contains(CGPoint(x:28,y:0))==false,
              twice.strokes[2].mask?.contains(CGPoint(x:90,y:81.5))==true,
              twice.strokes[2].mask?.contains(CGPoint(x:90,y:80))==false
        else {throw StudyError("mixed ink changed on second write")}
        guard let before=full.inkBrush?.rows,let after=repeated.inkBrush?.rows,
              before.map({$0[2]})==[1,0,0],after.map({$0[2]})==[1,0,0],
              before.map({$0[0]})==after.map({$0[0]}),before[1][0]==3 else {
            throw StudyError("native row index and portable segments diverged")
        }
        try InkArchive.verify(all,twice.strokes)
        guard let pk=full.pencilKit,let data=Data(base64Encoded:pk) else {throw StudyError("missing mixed bytes")}
        var shifted=full,shiftedRows=before
        shiftedRows[0][2]=0
        shiftedRows[2][2]=1
        shifted.inkBrush=InkBrush(v:1,sha256:try InkBrush.digest(shiftedRows,data),rows:shiftedRows)
        guard (try? InkCodec.openPage(shifted,size:size))==nil else {throw StudyError("borrowed a neighbour's segment")}
        try await verifyFailedEditReversal(paper,geometry,good,InkResidueChecks.invalid(sliver),bad)
        try await SaveMenuProbe().run(paper)
        try await PendingInkProbe().run(source)
        try await PendingInkProbe().run(source,interruption:self)
        try await PendingInkProbe().run(source,scoreFirst:true)
        try await PendingInkProbe().run(source,arriveDuringPrompt:true)
        for late in [false,true] {
            try await PendingInkProbe().failedExit(source,bad,late:late,host:self)
        }
        try PartialEraseChecks.run()
    }

    private func verifyProtectedRecovery(_ latest:InkStack,_ size:CGSize) throws {
        let pressure=InkCodec.stroke([CGPoint(x:70,y:80),CGPoint(x:165,y:80)],pen:.black,
                                     width:2.85,ink:PKInk(.pen,color:Pen.black.color))
        let bytes=PKDrawing(strokes:[pressure]).dataRepresentation()
        let old=StrokeLine(tool:"black",width:1.7,points:[2,3,4,6],rgb:0x101113)
        let opaque=InkPage(page:1,strokes:[old],pencilKit:bytes.base64EncodedString(),
                           projection:2,inkStack:[[0,7,-1]])
        guard (try? InkCodec.openPage(opaque,size:size))==nil else {throw StudyError("guessed legacy geometry")}
        let preview=InkCodec.displayOnly(opaque,size:size,legacy:.identity)
        guard preview.strokes.first?.ink.inkType == .pen else {throw StudyError("legacy preview missing")}
        let stale=InkPage(page:2,strokes:[],pencilKit:"")
        let duplicate=InkPage(page:1,strokes:[old],pencilKit:opaque.pencilKit,projection:1,inkStack:[[0,8,1]])
        var damaged=try InkCodec.storagePage(latest,page:3,size:size)
        guard let brush=damaged.inkBrush else {throw StudyError("missing protection fixture")}
        damaged.inkBrush=InkBrush(v:1,sha256:String(repeating:"f",count:64),rows:brush.rows)
        guard (try? InkCodec.openPage(damaged,size:size))==nil else {throw StudyError("accepted damaged fixture")}
        let original=[opaque,stale,duplicate,damaged]
        let edits=[(1,InkStack(preview),size),(2,latest,size),(3,InkStack(),size),(4,InkStack(),size)]
        let result=try InkCodec.recoveryPages(original,keeping:[1,3],snapshots:edits)
        let encoder=JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        let rows=try JSONDecoder().decode([InkPage].self,from:encoder.encode(result))
        guard rows.map(\.page)==[1,2,1,3,4],rows[4].strokes.isEmpty,rows[4].pencilKit=="",
              rows[1].inkStack==latest.rows,rows[1].inkBrush != nil else {throw StudyError("mixed recovery pages")}
        for i in [0,2,3] {
            let source=try encoder.encode(original[i])
            guard try encoder.encode(rows[i])==source else {throw StudyError("protected recovery was rewritten")}
        }
        let live=try InkCodec.openPage(rows[1],size:size)
        try InkArchive.verify(latest.drawing.strokes,live.drawing.strokes)
        guard (try? InkCodec.recoveryPages([],keeping:[1],snapshots:edits))==nil else {
            throw StudyError("missing original became a recovery drawing")
        }
        note("ink-readback","protected recovery kept original PK, annotations, duplicates and order beside current ink")
    }

    private func verifyFailedEditReversal(_ original:Paper,_ geometry:PaperGeometry,
                                          _ good:InkStack,_ sliver:InkStack,_ bad:InkStack) async throws {
        var paper=original
        paper.pages=[]
        let bridge=SaveRecoveryBridge(paper.scope),queue=BoardConnection("save-recovery",bridge)
        let board=BoardController(connection:queue)
        board.paper=paper;board.geometry=geometry
        defer {board.toastWork?.cancel()}
        try check(board.commitInk([1:good]),"seed valid ink before an unrepresentable edit")
        try await board.flush(paper.scope)
        try check(board.commitInk([1:sliver]),"apply thin masked marker alone")
        await board.encoding[1]?.value
        guard let edit=queue.failedEdit else {throw StudyError("missing failed revision")}
        let session=board.inkSession
        board.inkSession=UUID()
        try check(board.reversalTarget(edit)==nil,"another opening cannot reverse this failure")
        board.inkSession=session
        let pick=Pick(choice:3)
        board.recentEdits.append(.pick(1,Pick(),pick))
        queue.send("mark",["scope":paper.scope,"n":1,"mark":pick.dictionary],replace:"a1")
        try check(board.reversalTarget(edit)?.state==good && queue.pending && bridge.events==["ink","flush"],
                  "dismissal leaves the conversion and subsequent answer pending")
        board.retrySave(reversing:edit)
        await board.acting?.value
        try check(!queue.pending && queue.failure==nil && board.sheetInk(1)==good &&
                  board.recentEdits.count==2 && board.futureEdits.count==1 &&
                  bridge.events==["ink","flush","ink","mark","flush"] &&
                  bridge.writes.allSatisfy({!$0.strokes.isEmpty}),"only the failed edit is reversed at its FIFO position")
        board.travel(redo:true)
        await board.encoding[1]?.value
        try check(board.sheetInk(1)==sliver && queue.failedEdit != nil && board.reversalTarget(edit)==nil &&
                  bridge.writes.count==2,"redo restores the precise failed original, not a clear or a stale confirmation")

        let emptyBridge=SaveRecoveryBridge(paper.scope),emptyQueue=BoardConnection("save-recovery",emptyBridge)
        let empty=BoardController(connection:emptyQueue)
        empty.paper=paper;empty.geometry=geometry
        try check(empty.commitInk([1:bad]),"failed first pen stroke on a previously absent page")
        await empty.encoding[1]?.value
        guard let first=emptyQueue.failedEdit else {throw StudyError("missing first edit")}
        empty.retrySave(reversing:first)
        await empty.acting?.value
        try check(empty.sheetInk(1).drawing.strokes.isEmpty && empty.futureEdits.count==1 &&
                  !emptyQueue.pending && emptyBridge.events==["flush"] && emptyBridge.writes.isEmpty,
                  "confirmed undo of an unsent first stroke never writes a blank page")
        empty.travel(redo:true)
        await empty.encoding[1]?.value
        guard let again=emptyQueue.failedEdit else {throw StudyError("missing repeated first failure")}
        try check(again != first && empty.reversalTarget(first)==nil && empty.sheetInk(1)==bad,
                  "redo of the first stroke requires a new confirmation")
        empty.retrySave(reversing:again)
        await empty.acting?.value
        try check(!emptyQueue.pending && emptyBridge.events==["flush","flush"],
                  "undo after redo still cannot send a fabricated clear")
    }
}

// A private host with the actual board queue, two crops and no live database.
// A user decision can go stale even between a valid request and its reply.
@MainActor private final class PendingInkProbe:SaveRecheckHost {
    private var scoreCount=0
    var activeTicket:String?="held-ink"
    weak var presentedViewController:UIViewController?
    private var scope=""
    private var calls=[String]()
    private var onFlush:(@MainActor () async throws ->Void)?
    private var onMark:(@MainActor () async throws ->Void)?
    private var saved:InkPage?
    func call(_ ticket:String,_ op:String,_ args:[String:Any]) async throws ->String {
        guard ticket==activeTicket,args["scope"] as? String==scope else {throw StudyError("held ink scope")}
        calls.append(op)
        switch op {
        case "mark":
            guard (args["mark"] as? [String:Any])?["choice"] as? Int==2 else {throw StudyError("held ink pick")}
            try await onMark?()
        case "grade":
            guard scoreCount>0,let choices=args["answers"] as? [Int],choices.count==scoreCount,
                  choices.first==2,choices.dropFirst().allSatisfy({$0==0}) else {throw StudyError("held grade scope")}
            let rows=Dictionary(uniqueKeysWithValues:(1...scoreCount).map { n in
                (String(n),Pick(choice:choices[n-1],wrong:n != 1,keys:[2],omitted:n != 1))
            })
            let output=Grading(marks:rows,wrong:Array((1...scoreCount).dropFirst()),missing:nil,pending:nil,manual:nil)
            return String(decoding:try JSONEncoder().encode(output),as:UTF8.self)
        case "flush":try await onFlush?()
        case "ink":
            saved=try JSONDecoder().decode(InkPage.self,from:JSONSerialization.data(withJSONObject:args))
        default:throw StudyError("held ink unexpected operation")
        }
        return "ok"
    }
    // A failed conversion can coexist with an earlier mark still in flight,
    // even when no tile is waiting for a stroke at confirmation time.
    func failedExit(_ source:BoardController,_ bad:InkStack,late:Bool,host:StudyController) async throws {
        guard var paper=source.paper,let pdf=source.renderer?.source,let geometry=source.geometry,
              geometry.pages.count>2,let base=source.tiles.first(where:{$0.page==1})
        else {throw StudyError("discard fixture")}
        scope=paper.scope
        paper.locked=false;paper.graded=false;paper.marks=[:];paper.pages=[]
        let queue=BoardConnection("held-ink",self),b=BoardController(connection:queue)
        presentedViewController=b
        let renderer=PaperRenderer(pdf),tile=PaperTile(base.cut,base.size,[])
        renderer.intercept={_,_,_ in DispatchWorkItem{}}
        b.layoutBusy=true;b.entry = .rendering;b.onExit={_,_ in};b.bar.owner=b
        b.paper=paper;b.geometry=geometry;b.renderer=renderer;b.tiles=[tile]
        tile.attach(b,renderer:renderer,drawing:PKDrawing(),scale:1)
        defer {onMark=nil;b.toastWork?.cancel();tile.detach()}
        guard let pad=tile.canvas else {throw StudyError("discard canvas")}
        var accepted:Bool?
        onMark={
            guard b.commitInk([2:bad]),let task=b.encoding[2] else {throw StudyError("discard preparation")}
            await task.value
            guard queue.failure != nil,queue.sendingSave,!b.hasPendingInk,
                  let issue=queue.saveIssue,let consent=FailedSaveExit(b,issue:issue),consent.current(b)
            else {throw StudyError("discard confirmation")}
            b.setBusy(true,keepSelection:true)
            queue.settleForDiscard { settled in
                guard settled else {return false}
                let current=consent.current(b)
                accepted=current
                if !current {b.setBusy(false)}
                return current
            }
            if late {
                let raw=InkCodec.stroke([CGPoint(x:90,y:130),CGPoint(x:170,y:148)],pen:.black,width:1.7)
                var incoming=pad.drawing
                incoming.strokes.append(raw)
                pad.drawing=incoming
                tile.canvasViewDrawingDidChange(pad)
                guard !b.hasPendingInk,b.versions[1]==1,!consent.current(b) else {throw StudyError("discard late ink")}
            }
        }
        b.answer(1,2,blue:false)
        try await host.wait("discard mark response"){!queue.sendingSave}
        guard accepted == !late,queue.discarding == !late,queue.acknowledged==1,
              calls==["mark"],b.paper?[1].choice==2,b.sheetInk(2)==bad,!b.hasPendingInk
        else {throw StudyError("discard stale consent")}
        if late {
            await b.encoding[1]?.value
            guard !b.busy,b.onExit != nil,b.sheetInk(1).drawing.strokes.count==1,
                  let issue=queue.saveIssue,let fresh=FailedSaveExit(b,issue:issue),fresh.current(b)
            else {throw StudyError("discard lost new ink")}
            b.suspended()
            try await host.wait("discard suspension"){b.safeSave==nil}
            b.activated()
            guard !fresh.current(b),let renewed=FailedSaveExit(b,issue:issue),renewed.current(b)
            else {throw StudyError("discard resumed consent")}
        }
    }
    private func interrupt(_ b:BoardController,_ held:PendingInkReview,_ host:StudyController) async throws {
        @MainActor func resumeAfterDrain() async throws {
            b.suspended()
            guard b.safeSave != nil else {throw StudyError("held ink missing background drain")}
            try await host.wait("held ink background drain") {b.safeSave==nil || Task.isCancelled}
            try Task.checkCancellation()
            b.activated()
        }
        // The confirmation sheet was open when the app resigned active.
        try await resumeAfterDrain()
        b.declinePendingInk(held)
        guard !b.busy,b.ownsPendingInk(held),!b.canDeclinePendingInk(held),calls==["mark"],
              let second=b.pendingInkReview(),b.canDeclinePendingInk(second)
        else {throw StudyError("held ink reused interrupted confirmation")}

        // This time resign *inside* the real flush, then deliver ok after
        // the background work finishes. The drawing and ACK remain identical.
        var resumed=false
        onFlush={try await resumeAfterDrain();resumed=true}
        b.declinePendingInk(second)
        guard b.busy,let command=b.acting else {throw StudyError("held ink missing exit request")}
        await command.value
        onFlush=nil
        guard resumed,!command.isCancelled,!b.busy,b.onExit != nil,b.entry != .leaving,
              b.ownsPendingInk(second),!b.canDeclinePendingInk(second),b.hasPendingInk,
              b.paper?[1].choice==2,b.paper?.graded==false,b.versions.isEmpty,
              b.connection.acknowledged==held.acknowledged,!b.connection.pending,
              calls==["mark","flush"],let fresh=b.pendingInkReview(),b.canDeclinePendingInk(fresh)
        else {throw StudyError("held ink stale approval after resume")}
        b.declinePendingInk(fresh)
        await b.acting?.value
        guard b.onExit==nil,b.entry == .leaving,b.hasPendingInk,b.paper?.graded==false,
              calls==["mark","flush","flush"] else {throw StudyError("held ink renewed confirmation")}
    }
    func run(_ source:BoardController,interruption:StudyController?=nil,scoreFirst:Bool=false,
             arriveDuringPrompt:Bool=false) async throws {
        guard var paper=source.paper,let pdf=source.renderer?.source,
              let base=source.tiles.first(where:{$0.page==1}) else {throw StudyError("held ink fixture")}
        scope=paper.scope
        paper.locked=false;paper.graded=false;paper.marks=[:];paper.pages=[]
        let queue=BoardConnection("held-ink",self),b=BoardController(connection:queue)
        presentedViewController=b
        let renderer=PaperRenderer(pdf),tile=PaperTile(base.cut,base.size,[]),peer=PaperTile(base.cut,base.size,[])
        renderer.intercept={_,_,_ in DispatchWorkItem{}}
        b.layoutBusy=true;b.entry = .rendering;b.onExit={_,_ in};b.bar.owner=b
        b.paper=paper;b.geometry=source.geometry;b.renderer=renderer;b.tiles=[tile,peer]
        for t in b.tiles {t.attach(b,renderer:renderer,drawing:PKDrawing(),scale:1)}
        defer {onFlush=nil;b.toastWork?.cancel();tile.detach();peer.detach()}
        guard let pad=tile.canvas else {throw StudyError("held ink canvas")}
        let p=CGPoint(x:90,y:130),q=CGPoint(x:170,y:139)
        @MainActor func lift() throws {
            let motion=tile.observeInk(at:p)
            tile.canvasViewDidBeginUsingTool(pad)
            motion.observe(q)
            guard b.pendingInkReview()==nil else {throw StudyError("held ink active")}
            tile.canvasViewDidEndUsingTool(pad)
        }
        b.answer(1,2,blue:false)
        try lift()
        b.grade()
        await b.acting?.value
        guard let first=b.saveStatus,!first.persistent,b.hasPendingInk else {throw StudyError("held ink barrier")}
        if scoreFirst {
            guard let firstReview=b.pendingInkReview(),b.pendingGradeCurrent(firstReview),
                  !b.canDeclinePendingInk(firstReview) else {throw StudyError("first grade must not permit discard")}
        }
        b.recheckSave(first)
        await b.acting?.value
        b.clearPage()
        guard b.toast.text != "지울 필기가 없어요.",let held=b.pendingInkReview(),
              b.canDeclinePendingInk(held),held.tiles.count==2,held.tiles[0].hasUnpublished,
              b.actions().children.contains(where:{$0.title=="저장 문제 및 복구"}),
              calls==["mark"],b.versions.isEmpty,b.paper?[1].choice==2,b.onExit != nil else {
            throw StudyError("held ink missing choices")
        }
        activeTicket=nil
        b.declinePendingInk(held)
        activeTicket="held-ink"
        guard !b.busy,calls==["mark"] else {throw StudyError("held ink changed ticket")}
        b.tiles.swapAt(0,1)
        guard !b.canDeclinePendingInk(held) else {throw StudyError("held ink crossed crops")}
        b.tiles.swapAt(0,1)
        if let interruption {try await interrupt(b,held,interruption);return}
        let stroke=InkCodec.stroke([p,CGPoint(x:120,y:152),q],pen:b.pens.tool,width:b.pens.width)
        if arriveDuringPrompt {
            scoreCount=paper.count
            let session=b.inkSession
            var next=pad.drawing
            next.strokes.append(stroke)
            pad.drawing=next
            tile.canvasViewDrawingDidChange(pad)
            guard !b.hasPendingInk else {throw StudyError("prompt late publication")}
            b.completeDelayedGrade(held,session:UUID(),scope:scope)
            b.completeDelayedGrade(held,session:session,scope:"other")
            guard !b.busy else {throw StudyError("stale grade session")}
            b.completeDelayedGrade(held,session:session,scope:scope)
            await b.acting?.value
            guard let saved,saved.strokes.count==1,b.paper?.graded==true,b.saveStatus==nil,
                  calls==["mark","ink","flush","grade"] else {throw StudyError("prompt late grade order")}
            try InkArchive.verify([stroke],InkCodec.openPage(saved,size:base.size).drawing.strokes)
            return
        }
        if scoreFirst {
            scoreCount=paper.count
            guard b.pendingGradeCurrent(held) else {throw StudyError("held grade unavailable")}
            activeTicket=nil
            b.grade(keeping:held)
            activeTicket="held-ink"
            guard !b.busy,calls==["mark"] else {throw StudyError("held grade stale ticket")}
            b.grade(keeping:held)
            b.grade(keeping:held)
            await b.acting?.value
            guard calls==["mark","flush","grade"],b.paper?.graded==true,b.hasPendingInk,
                  b.paper?[1].choice==2,b.onExit != nil,!b.pendingGradeCurrent(held)
            else {throw StudyError("held grade must preserve the pending pad and score once")}
            var next=pad.drawing
            next.strokes.append(stroke)
            pad.drawing=next
            tile.canvasViewDrawingDidChange(pad)
            await b.encoding[1]?.value
            b.entry = .visible
            // This fixture has no viewDidLoad connection callback.
            for _ in 0..<120 {
                if !queue.pending {break}
                try await Task.sleep(nanoseconds:5_000_000)
            }
            b.confirmLateInkIfIdle()
            b.confirmLateInkIfIdle()
            await b.lateInkCheck?.value
            guard let saved,saved.strokes.count==1,!b.hasPendingInk,b.sheetInk(1).drawing.strokes.count==1,b.saveStatus==nil,
                  calls==["mark","flush","grade","ink","flush"],b.paper?.graded==true
            else {throw StudyError("held grade late stroke")}
            try InkArchive.verify([stroke],InkCodec.openPage(saved,size:base.size).drawing.strokes)
            return
        }
        onFlush={
            var next=pad.drawing
            next.strokes.append(stroke)
            pad.drawing=next
            tile.canvasViewDrawingDidChange(pad)
        }
        b.declinePendingInk(held)
        await b.acting?.value
        onFlush=nil
        guard !b.busy,b.onExit != nil,!b.hasPendingInk,!b.ownsPendingInk(held),
              b.versions==[1:1],b.sheetInk(1).drawing.strokes.count==1 else {throw StudyError("held ink late")}
        b.recheckSave()
        await b.acting?.value
        guard let saved,saved.strokes.count==1,b.saveStatus==nil,queue.acknowledged==2,
              calls==["mark","flush","ink","flush"] else {throw StudyError("held ink normal approval")}
        try InkArchive.verify([stroke],InkCodec.openPage(saved,size:base.size).drawing.strokes)

        try lift()
        b.close()
        await b.acting?.value
        b.recheckSave()
        await b.acting?.value
        guard let old=b.pendingInkReview() else {throw StudyError("held ink second barrier")}
        let routed=InkCodec.stroke([q,CGPoint(x:188,y:175)],pen:.red,width:2)
        tile.addInk(routed)
        b.declinePendingInk(old)
        guard !b.busy,!b.canDeclinePendingInk(old),let latest=b.pendingInkReview(),
              b.canDeclinePendingInk(latest) else {throw StudyError("held ink changed candidate")}
        let file=try PendingInkFile(latest.tiles,marks:latest.marks,source:[saved],others:[:])
        let data=try JSONEncoder().encode(file)
        guard let object=try JSONSerialization.jsonObject(with:data) as? [String:Any],
              object["scope"]==nil,object["session"]==nil,file.source.first?.pencilKit==saved.pencilKit,
              let rows=object["tiles"] as? [[String:Any]],rows.count==2,
              let copy=rows.first,copy["hasUnpublished"] as? Bool==true,
              let layers=copy["layers"] as? [String:Int],layers.count==8,
              let drawings=copy["drawings"] as? [[String:Any]],
              let padID=layers["pad"],let routeID=layers["routed"],padID != routeID,
              drawings.indices.contains(padID),drawings.indices.contains(routeID),
              let a=drawings[padID]["data"] as? String,let x=Data(base64Encoded:a),
              let z=drawings[routeID]["data"] as? String,let y=Data(base64Encoded:z)
        else {throw StudyError("held ink layers")}
        let fromPad=try PKDrawing(data:x),fromRoute=try PKDrawing(data:y)
        guard fromPad.strokes.count==1,fromRoute.strokes.count==1,
              fromPad.strokes[0].path.count==stroke.path.count,fromRoute.strokes[0].path.count==routed.path.count,
              b.onExit != nil,b.hasPendingInk,b.paper?[1].choice==2,b.paper?.graded==false,
              calls==["mark","flush","ink","flush"] else {throw StudyError("held ink copy escaped")}
        b.declinePendingInk(latest)
        b.declinePendingInk(latest)
        await b.acting?.value
        b.didDraw(page:1,value:PKDrawing(),origin:tile)
        guard b.entry == .leaving,b.onExit==nil,b.hasPendingInk,b.versions==[1:1],b.encoding.isEmpty,
              b.paper?.graded==false,b.paper?[1].choice==2,queue.acknowledged==2,!queue.pending,
              calls==["mark","flush","ink","flush","flush"] else {throw StudyError("held ink explicit exit")}
    }
}

// Detached board, real menu actions and save barrier. Keep this receipt
// independent of the existing numbered assertions and codec diagnostics.
@MainActor private final class SaveMenuProbe:SaveRecheckHost {
    var activeTicket:String?="save-menu"
    weak var presentedViewController:UIViewController?
    private var scope=""
    private var reject=true
    private var calls=[String]()
    private var exits=0

    private struct MenuReceipt:Encodable {
        let v=1,kind="synthetic-ux61"
        var ok=false,stage="normal",steps=[String]()
        var recheckStarts:Int?,staleStarts:Int?,grade:Int?,exit:Int?
        var answerKept:Bool?,menuCleared:Bool?,accessibilityCleared:Bool?
        func save() throws {
            let dir=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
            try JSONEncoder().encode(self).write(to:dir.appendingPathComponent("cycle10-ux61.json"),options:.atomic)
        }
    }
    private var menuReceipt=MenuReceipt()

    func call(_ ticket:String,_ operation:String,_ payload:[String:Any]) async throws ->String {
        calls.append(operation)
        guard ticket==activeTicket,payload["scope"] as? String==scope else {throw StudyError("save menu owner")}
        if operation=="flush" {return reject ? "unconfirmed":"ok"}
        guard operation=="mark",payload["n"] as? Int==1,
              let pick=payload["mark"] as? [String:Any],pick["choice"] as? Int==2 else {
            throw StudyError("unexpected save menu operation")
        }
        return "ok"
    }

    func run(_ paper:Paper) async throws {
        try menuReceipt.save()
        do {
            try await exercise(paper)
            menuReceipt.stage="complete"
            menuReceipt.ok=true
            try menuReceipt.save()
        } catch {
            menuReceipt.ok=false
            try? menuReceipt.save()
            throw error
        }
    }

    private func commands(_ b:BoardController)->[UIAction] {
        let titles=["저장 다시 확인","저장 다시 시도","저장 문제 및 복구"]
        return (b.bar.extra.menu?.children ?? []).compactMap{$0 as? UIAction}.filter{titles.contains($0.title)}
    }

    // Count a new task, not just a button delivery. The second tap must
    // leave the original task in place, even before its first suspension.
    private func tap(_ action:UIAction,board:BoardController)->Int {
        let previous=board.acting
        let button=UIButton()
        button.addAction(action,for:.touchUpInside)
        button.sendActions(for:.touchUpInside)
        return board.acting==previous ? 0:1
    }

    private func advance(_ next:String){
        menuReceipt.steps.append(menuReceipt.stage)
        menuReceipt.stage=next
    }

    private func exercise(_ original:Paper) async throws {
        var paper=original
        scope=paper.scope
        paper.locked=false;paper.graded=false;paper.marks=[:];paper.pages=[]
        let queue=BoardConnection("save-menu",self)
        let b=BoardController(connection:queue)
        presentedViewController=b
        b.layoutBusy=true;b.entry = .rendering;b.paper=paper;b.bar.owner=b
        b.onExit={ [weak self] _,_ in self?.exits += 1 }
        queue.changed={ [weak b] in b?.saveState() }
        defer {queue.changed=nil;b.toastWork?.cancel()}
        b.bar.refresh()
        guard b.saveStatus==nil,commands(b).isEmpty,b.bar.extra.accessibilityValue==nil,calls.isEmpty
        else {throw StudyError("save menu on clean board")}

        advance("unresolved")
        b.answer(1,2,blue:false)
        b.grade()
        await b.acting?.value
        guard calls==["mark","flush"],let first=b.saveStatus,!first.persistent,first.action == .recheck,
              commands(b).count==1,let initial=commands(b).first,initial.subtitle?.isEmpty != false,
              tap(initial,board:b)==1 else {throw StudyError("missing initial save action")}
        await b.acting?.value
        b.finish()
        let prompt=b.toastWork
        b.finish()
        guard b.saveStatus?.persistent==true,b.presentedViewController==nil,!b.busy,
              b.toast.text=="더 보기에서 ‘저장 다시 확인’을 눌러 주세요.",prompt != nil,b.toastWork === prompt,
              calls==["mark","flush","flush"],commands(b).count==1,let shown=commands(b).first,
              shown.title=="저장 다시 확인",shown.subtitle=="저장 완료를 확인하지 못했어요.",
              b.bar.extra.accessibilityValue=="저장 확인 필요",b.bar.detail.text=="저장 확인 필요"
        else {throw StudyError("persistent save menu")}

        advance("single")
        reject=false
        let firstStart=tap(shown,board:b)
        menuReceipt.recheckStarts=firstStart+tap(shown,board:b)
        guard menuReceipt.recheckStarts==1,b.busy,b.saveStatus?.action == .wait else {throw StudyError("overlapping save menu action")}
        await b.acting?.value
        guard calls==["mark","flush","flush","flush"],queue.acknowledged==1,!queue.pending,!b.busy
        else {throw StudyError("save menu replay")}

        advance("resolved")
        menuReceipt.answerKept=b.paper?[1].choice==2 && b.paper?.picked==1 && b.paper?.graded==false
        menuReceipt.menuCleared=b.saveStatus==nil && commands(b).isEmpty && b.bar.detail.text==paper.subtitle &&
            !b.bar.hasSaveMenu && b.bar.promptedSave==nil
        menuReceipt.accessibilityCleared=b.bar.extra.accessibilityValue==nil
        guard menuReceipt.answerKept==true,menuReceipt.menuCleared==true,menuReceipt.accessibilityCleared==true,
              b.toast.text=="저장을 확인했어요."
        else {throw StudyError("stale save menu after recovery")}

        advance("stale")
        let cleared=tap(shown,board:b)
        guard cleared==0,!b.busy else {throw StudyError("reused resolved action")}
        b.inkSession=UUID()
        reject=true
        b.grade()
        await b.acting?.value
        guard b.saveStatus?.action == .recheck else {throw StudyError("missing second issue")}
        menuReceipt.staleStarts=cleared+tap(shown,board:b)
        menuReceipt.grade=calls.filter{$0=="grade"}.count
        menuReceipt.exit=exits
        guard menuReceipt.staleStarts==0,!b.busy,menuReceipt.grade==0,menuReceipt.exit==0,b.onExit != nil,
              b.paper?[1].choice==2,calls==["mark","flush","flush","flush","flush"]
        else {throw StudyError("save menu crossed sessions")}
        menuReceipt.steps.append(menuReceipt.stage)
    }
}

// Isolated codec probe. No board input, queued write or database is implied.
// Keep the receipt independent of the original SIM trace and its ordering.
private struct ResidueReceipt:Encodable {
    let v=1,kind="synthetic-codec"
    var ok=false,stage="start",steps=[String](),parts=[[Int]]()
    var dx=0,maskRejected=false,residueRejected=false,clear=false

    func save() throws {
        let dir=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
        try JSONEncoder().encode(self).write(to:dir.appendingPathComponent("cycle10-ab.json"),options:.atomic)
    }
}

// Independent of the #59 receipt and the numbered assertions. A negative
// control is recorded only after its own typed rejection has been checked.
private final class MaskEvidence:Encodable {
    let v=1,kind="synthetic-mask-codec"
    var ok=false,first:String?,cases=[MaskObservation]()
    var notReached=["plain","partial","mask-loss","mixed","moved","residue","clear",
                    "islands.loss","islands.save","islands.resave","curve.loss","curve.save","curve.resave"]
    func save() throws {
        let dir=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
        try JSONEncoder().encode(self).write(to:dir.appendingPathComponent("cycle10-mask-first.json"),options:.atomic)
    }
    func failed(_ stage:String) {
        guard first==nil else {return}
        first=stage
        do {try save()} catch {print("Could not preserve first mask observation")}
    }
    func measure<T>(_ name:String,negative:Bool=false,_ body:(MaskObservation) throws ->T) throws ->T {
        guard let i=notReached.firstIndex(of:name) else {throw StudyError("duplicate mask observation")}
        notReached.remove(at:i)
        let item=MaskObservation(name)
        cases.append(item)
        do {
            let value=try item.run {try body(item)}
            item.result=negative ? "expected-rejection":"pass"
            return value
        } catch {
            item.result="failure"
            if item.fault==nil {
                if let fault=error as? InkArchive.Fault {
                    if case .mask = fault {item.fault="mask"}
                    else {item.fault=InkArchive.label(fault)}
                }
                else if let failure=error as? InkSaveFailure {item.fault=String(describing:failure)}
                else {item.fault=error is CancellationError ? "cancelled":"assertion"}
            }
            failed(name+"."+item.at)
            throw error
        }
    }
}

extension StudyController {
    private func probeResidue(_ mixed:InkStack,size:CGSize) throws {
        let proof=MaskEvidence()
        var first:Error?
        do {try proof.save()} catch {proof.failed("start");first=error}
        let partial=PartialMaskProbe()
        do {try partial.observe {try measureResidue(mixed,size:size,proof:proof)}}
        catch {proof.failed("residue-suite");if first==nil {first=error}}
        // Each shape starts from a fresh stroke. A failed round trip never
        // supplies the next fixture, and the original failure always wins.
        for curved in [false,true] {
            do {try probeCutEdges(curved,size:size,proof:proof)}
            catch {
                proof.failed(curved ? "curve":"islands")
                if first==nil {first=error}
            }
        }
        do {try partial.finish(size:size,first:proof.first)}
        catch {if first==nil {first=error}}
        if let first {
            do {try proof.save()} catch {print("Could not finalize mask failure")}
            throw first
        }
        guard proof.notReached.isEmpty,proof.first==nil else {
            proof.failed("incomplete")
            throw StudyError("mask observations incomplete")
        }
        proof.ok=true
        try proof.save()
    }

    private func measureResidue(_ mixed:InkStack,size:CGSize,proof:MaskEvidence) throws {
        var receipt=ResidueReceipt()
        try receipt.save()

        func read(_ state:InkStack,_ name:String,_ expected:[Int]) throws ->InkStack {
            try proof.measure(name) { item in
                try measured(state,name,expected,item)
            }
        }
        func measured(_ state:InkStack,_ name:String,_ expected:[Int],_ item:MaskObservation) throws ->InkStack {
            receipt.stage=name+".project"
            item.at="preproject"
            let parts=InkCodec.project(state,size:size).parts
            item.parts=parts
            receipt.parts.append(parts)
            guard parts==expected else {throw StudyError("unexpected projected parts "+name)}
            receipt.stage=name+".store"
            let page=try InkCodec.storagePage(state,page:1,size:size)
            PartialMaskProbe.current?.split.observe(item,"verifyDrift")
            item.at="metadata"
            guard page.strokes.count==parts.reduce(0,+),page.inkStack==state.rows,
                  page.inkBrush?.rows.map({$0[2]})==parts else {throw StudyError("codec metadata "+name)}
            receipt.stage=name+".vectors"
            item.at="vectors"
            if name=="partial" {
                for (i,line) in page.strokes.enumerated() {
                    guard line.points.count>=4,line.points.count.isMultiple(of:2) else {throw StudyError("short cut")}
                    let xs=stride(from:0,to:line.points.count,by:2).map {CGFloat(line.points[$0])*size.width/10000}
                    guard xs.allSatisfy({i.isMultiple(of:2) ? $0<228:$0>228}) else {throw StudyError("bridged cut")}
                }
            } else if name=="mixed" || name=="moved" {
                guard let points=page.strokes.first?.points,points.count>=4,points.count.isMultiple(of:2),
                      let diagonal=state.drawing.strokes.first,
                      let end=diagonal.path.last?.location.applying(diagonal.transform),
                      abs(CGFloat(points[points.count-2])*size.width/10000-end.x)<=size.width/20000+0.01 else {
                    throw StudyError("unmoved portable diagonal")
                }
            }
            receipt.stage=name+".open"
            item.at="open"
            let restored=try InkCodec.openPage(page,size:size)
            receipt.stage=name+".verify"
            item.at="reopened"
            PartialMaskProbe.capture("reopened",restored.drawing.strokes)
            try InkArchive.verify(state.drawing.strokes,restored.drawing.strokes)
            PartialMaskProbe.current?.split.observe(item,"reopenedDrift")
            guard restored.rows==state.rows,InkCodec.project(restored,size:size).parts==parts else {
                throw StudyError("restored parts or tags "+name)
            }
            return restored
        }

        func cuts() throws {
            // One unmasked pen and marker. Model a vertical cut through both
            // in paper units. The marker has its own origin and y scale.
            receipt.stage="plain"
            var pen=InkCodec.stroke([CGPoint(x:148,y:110),CGPoint(x:308,y:150)],pen:.black,width:5)
            var marker=InkCodec.stroke([CGPoint(x:100,y:130),CGPoint(x:360,y:130)],pen:.yellow,width:16)
            guard let outline=marker.mask else {throw StudyError("missing marker outline")}
            marker.mask=nil
            let plain=try read(InkStack(PKDrawing(strokes:[pen,marker])),"plain",[1,1])
            guard plain.drawing.strokes.allSatisfy({$0.mask==nil}) else {throw StudyError("plain mask")}
            receipt.steps.append("plain")

            receipt.stage="partial"
            let gap=CGRect(x:219,y:100,width:18,height:60)
            let sides=UIBezierPath(rect:CGRect(x:140,y:100,width:79,height:60))
            sides.append(UIBezierPath(rect:CGRect(x:237,y:100,width:80,height:60)))
            pen.mask=sides
            let cut=CGPath(rect:gap.applying(marker.transform.inverted()),transform:nil)
            marker.mask=UIBezierPath(cgPath:outline.cgPath.subtracting(cut,using:.winding))
            PartialMaskProbe.current?.setter(marker,outline.cgPath.subtracting(cut,using:.winding))
            let input=InkStack(PKDrawing(strokes:[pen,marker]))
            let restored=try read(input,"partial",[2,2])
            for (i,s) in restored.drawing.strokes.enumerated() {
                func kept(_ x:CGFloat)->Bool {
                    let p=CGPoint(x:x,y:i==0 ? 130+(x-228)/4:130)
                    return s.mask?.contains(p.applying(s.transform.inverted()))==true
                }
                guard kept(180),!kept(228),kept(276) else {throw StudyError("cut filled or lost")}
            }
            receipt.steps.append("partial")

            receipt.stage="mask-loss"
            var damaged=restored.drawing.strokes
            damaged[1].mask=nil
            try proof.measure("mask-loss",negative:true) { item in
                item.at="injected"
                item.source=MaskObservation.shapes(input.drawing.strokes)
                item.bound=MaskObservation.shapes(damaged)
                do {
                    try InkArchive.verify(input.drawing.strokes,damaged)
                    throw StudyError("accepted missing cut mask")
                } catch InkArchive.Fault.mask {
                    guard item.index==1,item.comparison=="missing" else {throw StudyError("wrong mask loss")}
                    receipt.maskRejected=true
                }
            }
            receipt.steps.append("mask-loss")
        }

        // Use the existing 25-point diagonal, not the masks' bounding boxes.
        // Select afresh after every strict reopen, just as a new ticket must.
        func selectFirst(_ state:InkStack) throws ->LassoPage {
            guard let stroke=state.drawing.strokes.first,stroke.path.count==25,stroke.mask==nil else {
                throw StudyError("missing controlled diagonal")
            }
            let window=InkWindow(page:1,region:CGRect(origin:.zero,size:size),origin:.zero)
            let rect=stroke.lassoBounds.insetBy(dx:-6,dy:-6)
            var page=LassoPage(state)
            page.select(CGPath(rect:rect,transform:nil),window:window,options:LassoOptions(rectangle:true),tap:false)
            guard page.rows.count==state.drawing.strokes.count,
                  page.rows.indices.filter({page.rows[$0].picked})==[0] else {throw StudyError("unexpected selection")}
            return page
        }

        func removeVisible() throws {
            let original=try read(mixed,"mixed",[1,0,0])
            receipt.steps.append("mixed")
            receipt.stage="moved.select"
            var selection=try selectFirst(original)
            let shift=CGAffineTransform(translationX:-80,y:0)
            guard selection.apply(.move(shift)) else {throw StudyError("move refused")}
            let moved=try read(selection.base,"moved",[1,0,0])
            var expected=original.drawing.strokes
            let prior=expected[0]
            expected[0].transform=prior.transform.concatenating(shift)
            try InkArchive.verify(expected,moved.drawing.strokes)
            let fresh=moved.drawing.strokes[0]
            let a=prior.path[0].location.applying(prior.transform)
            let b=fresh.path[0].location.applying(fresh.transform)
            guard abs(b.x-a.x+80)<0.05,abs(b.y-a.y)<0.05,moved.rows==original.rows else {
                throw StudyError("wrong moved coordinates or tags")
            }
            receipt.dx=Int((b.x-a.x).rounded())
            receipt.steps.append("moved")

            receipt.stage="residue.select"
            var removal=try selectFirst(moved)
            guard removal.apply(.remove) else {throw StudyError("removal refused")}
            let residue=removal.base
            receipt.stage="residue.verify"
            try InkArchive.verify(Array(moved.drawing.strokes.dropFirst()),residue.drawing.strokes)
            let parts=InkCodec.project(residue,size:size).parts
            receipt.parts.append(parts)
            guard parts==[0,0],residue.rows==[[0,7,0],[1,8,1]],
                  residue.drawing.strokes.allSatisfy({$0.mask != nil}) else {throw StudyError("missing remnants")}
            receipt.stage="residue.store"
            try proof.measure("residue",negative:true) { item in
                do {
                    _=try InkCodec.storagePage(residue,page:1,size:size)
                    throw StudyError("residue accepted as clear")
                } catch InkSaveFailure.projection {
                    guard item.at=="project",item.parts==[0,0],item.bound==nil else {
                        throw StudyError("wrong residue rejection stage")
                    }
                    receipt.residueRejected=true
                }
            }
            receipt.steps.append("residue")
        }

        func clearOnly() throws {
            receipt.stage="clear.select"
            var last=try selectFirst(InkStack(PKDrawing(strokes:Array(mixed.drawing.strokes.prefix(1)))))
            guard last.apply(.remove),last.base.drawing.strokes.isEmpty,last.base.tags.isEmpty else {
                throw StudyError("last stroke survived")
            }
            receipt.stage="clear.store"
            let parts=InkCodec.project(last.base,size:size).parts
            receipt.parts.append(parts)
            try proof.measure("clear") { item in
                let blank=try InkCodec.storagePage(last.base,page:1,size:size)
                guard item.at=="clear",item.source?.isEmpty==true else {throw StudyError("missing clear observation")}
                item.at="open"
                let restored=try InkCodec.openPage(blank,size:size)
                guard parts.isEmpty,blank.pencilKit=="",blank.strokes.isEmpty,blank.inkBrush==nil,
                      blank.inkStack==nil,restored.drawing.strokes.isEmpty,restored.tags.isEmpty else {
                    throw StudyError("invalid clear")
                }
            }
            receipt.clear=true
            receipt.steps.append("clear")
        }

        // A failing cut must not hide the independent B and clear controls.
        // Always report and rethrow the earliest failure, even after a later pass.
        var first:(String,Error)?
        for run in [cuts,removeVisible,clearOnly] {
            do {try run()} catch {
                if first==nil {
                    var stage=receipt.stage
                    if let failure=error as? InkSaveFailure {stage+="."+String(describing:failure)}
                    if let fault=error as? InkArchive.Fault {stage+="."+InkArchive.label(fault)}
                    first=(stage,error)
                    proof.failed(stage)
                }
            }
        }
        if let (stage,failure)=first {
            receipt.stage=stage
            do {try receipt.save()} catch {print("Could not record cycle10-ab failure at "+stage)}
            throw failure
        }
        receipt.stage="complete"
        receipt.ok=true
        try receipt.save()
    }

    // Three disconnected pieces left between two eraser passes. The two
    // inputs independently exercise polygonal and cubic concave edges.
    // This is not a claim about the path generated by a real PKEraserTool.
    private func probeCutEdges(_ curved:Bool,size:CGSize,proof:MaskEvidence) throws {
        let name=curved ? "curve":"islands"
        let starts:[CGFloat]=[8,96,184]
        func outline(omitMiddle:Bool=false)->UIBezierPath {
            let p=UIBezierPath()
            for (i,x) in starts.enumerated() where !omitMiddle || i != 1 {
                let r=x+68
                p.move(to:CGPoint(x:x,y:-6))
                p.addLine(to:CGPoint(x:r,y:-6))
                if curved {
                    p.addCurve(to:CGPoint(x:r,y:6),controlPoint1:CGPoint(x:r-4,y:-2),controlPoint2:CGPoint(x:r-4,y:2))
                } else {
                    p.addLine(to:CGPoint(x:r-3,y:0))
                    p.addLine(to:CGPoint(x:r,y:6))
                }
                p.addLine(to:CGPoint(x:x,y:6))
                if curved {
                    p.addCurve(to:CGPoint(x:x,y:-6),controlPoint1:CGPoint(x:x+4,y:2),controlPoint2:CGPoint(x:x+4,y:-2))
                } else {
                    p.addLine(to:CGPoint(x:x+3,y:0))
                }
                p.close()
            }
            return p
        }
        func assertCuts(_ stroke:PKStroke) throws {
            guard let mask=stroke.mask else {throw StudyError("missing cut outline")}
            for x in starts {
                // At y=3 the left edge is x+1.5 on the polygon and
                // x+2.25 on the cubic. Equal centre samples alone miss this.
                guard mask.contains(CGPoint(x:x+34,y:0)),
                      mask.contains(CGPoint(x:x+1.875,y:3)) == !curved,
                      !mask.contains(CGPoint(x:x+1,y:0)),mask.contains(CGPoint(x:x+2.5,y:4)),
                      !mask.contains(CGPoint(x:x+67,y:0)),mask.contains(CGPoint(x:x+65.5,y:4)) else {
                    throw StudyError("lost concave edge")
                }
            }
            for x:CGFloat in [86,174] {
                for y:CGFloat in [-4,0,4] where mask.contains(CGPoint(x:x,y:y)) {
                    throw StudyError("filled erased gap")
                }
            }
        }
        var stroke=InkCodec.stroke([CGPoint(x:100,y:130),CGPoint(x:360,y:130)],pen:.yellow,width:16)
        stroke.mask=outline()
        let root=InkStack(PKDrawing(strokes:[stroke]),rows:[[0,7,-1]])
        let original=root.drawing.strokes

        // Run both negative controls against the source, even when an
        // unrelated archive round trip fails on this platform.
        try proof.measure(name+".loss",negative:true) { item in
            item.at="fixture"
            item.source=MaskObservation.shapes(original)
            guard original.count==1 else {throw StudyError("missing mask fixture")}
            try assertCuts(original[0])
            var damaged=original[0]
            let bad=outline(omitMiddle:!curved)
            if curved {bad.append(UIBezierPath(rect:CGRect(x:60,y:-1,width:54,height:2)))}
            damaged.mask=bad
            item.at="injected"
            item.bound=MaskObservation.shapes([damaged])
            guard let mask=damaged.mask,(curved ? mask.contains(CGPoint(x:86,y:0)) : !mask.contains(CGPoint(x:130,y:0))) else {
                throw StudyError("mask injection not reached")
            }
            do {
                try InkArchive.verify(original,[damaged])
                throw StudyError("accepted changed mask")
            } catch InkArchive.Fault.mask {
                guard item.index==0,item.comparison != nil else {throw StudyError("missing loss observation")}
            }
        }
        var source=root
        for phase in ["save","resave"] {
            let reopened=try proof.measure(name+"."+phase) { item -> InkStack in
                let page=try InkCodec.storagePage(source,page:1,size:size)
                item.at="vectors"
                guard page.inkBrush?.rows==[[3,16000,3]],page.inkStack==root.rows,
                      page.strokes.count==starts.count else {throw StudyError("missing portable cut")}
                for (x,line) in zip(starts,page.strokes) {
                    guard line.tool=="yellow",line.points.count==4,abs(line.width-16)<0.05 else {
                        throw StudyError("wrong cut stroke")
                    }
                    let left=CGFloat(line.points[0])*size.width/10000-100
                    let right=CGFloat(line.points[2])*size.width/10000-100
                    guard left<x+34,right>x+34,left-line.width/2>x,right+line.width/2<x+68 else {
                        throw StudyError("portable gap lost")
                    }
                }
                item.at="open"
                let read=try InkCodec.openPage(page,size:size)
                item.at="root"
                try InkArchive.verify(original,read.drawing.strokes)
                guard let fresh=read.drawing.strokes.first,read.rows==root.rows,
                      InkCodec.project(read,size:size).parts==[3] else {throw StudyError("wrong cut readback")}
                item.at="gaps"
                try assertCuts(fresh)
                return read
            }
            source=reopened
        }
    }
}

// Local to the original synchronous two-stroke fixture. Keep the first raw
// read (before brush restoration), never a later replay after a failed save.
final class PartialMaskProbe {
    private typealias Pair=InkArchive.SplitMarker
    private typealias Fields=[String:Any]
    private static let key="study.sim.partial62"
    static var current:PartialMaskProbe? {Thread.current.threadDictionary[key] as? PartialMaskProbe}
    private var input=[PKStroke]()
    private var stages=[String:PKStroke]()
    private var subtraction:CGPath?
    private var original=Fields(),controls=Fields(),representations=Fields()
    private var missing=["setter","drawing","prepared","snapshot","raw","bound","reopened",
                         "standard","controls","direct","rotate","swap","rebuild","forward","inverse"]
    private var issue:String?
    private var outputError:Error?
    private var stage="start"

    // Live decisions and cold, independent probes must never impersonate
    // each other. Only the real synchronous save/reopen populates observe().
    private final class EdgeEvidence {
        typealias Cut=InkArchive.CutStandard
        private var fields=Fields(),first:String?
        private var missing=["verify","reopened","geometry","zero","source","direction","controls"]
        private func reached(_ phase:String) {missing.removeAll{$0==phase}}
        func fail(_ code:String) {if first==nil {first=code}}
        private func record(_ name:String,_ test:Bool) {
            fields[name]=test
            if !test {fail(name)}
        }
        var passed:Bool {first==nil && missing.isEmpty}
        func receipt(_ complete:Bool)->[String:Any] {
            var row=fields
            row["v"]=1;row["ok"]=complete && passed;row["notReached"]=missing
            if let first {row["first"]=first}
            return row
        }
        func observe(_ name:String,_ code:String,_ upper:CGFloat?) {
            guard name=="verify" || name=="reopened",fields[name]==nil else {return}
            reached(name)
            var row:Fields=["code":code]
            if let upper,upper.isFinite,upper>0,upper<=0.0105 {row["upper"]=Double(upper)}
            else {fail(name+"."+code)}
            fields[name]=row
        }

        // Even a mismatched P0 can be round-tripped here for diagnosis.
        // No experimental output is written to the page or reference cache.
        private func replay(_ planes:Cut,_ axis:[CGPoint],_ length:CGFloat,_ width:CGFloat,
                            _ x:CGPath,_ y:CGPath)->Fields {
            let built=planes.construct(x,axis,length,width)
            var row:Fields=["initial":built.initial,"selected":built.selected,
                            "dx":built.dx.map{Double($0)},"code":built.code]
            if let corrected=built.corrected {row["corrected"]=corrected}
            func reject(_ name:String) {
                if row["code"] as? String=="ok" {row["code"]=name}
            }
            guard let seed=built.stroke,let seedMask=seed.mask else {reject("seed");return row}
            let start = !seedMask.usesEvenOddFillRule && seedMask.cgPath==x
            row["p0"]=start
            if !start {reject("p0")}
            do {
                let read=try PartialMaskProbe.raw(seed)
                let same=read.mask?.usesEvenOddFillRule==false && read.mask?.cgPath==y
                let line=Cut.sameLine(seed,read)
                row["p1"]=same;row["line"]=line
                if !same {reject("p1")}
                if !line {reject("line")}
                let second=try PartialMaskProbe.raw(read)
                let shape=read.mask != nil && second.mask?.cgPath==read.mask?.cgPath &&
                    second.mask?.usesEvenOddFillRule==false && read.mask?.usesEvenOddFillRule==false
                let attributes=Cut.sameAttributes(read,second)
                let fixed=Cut.fixed(read,second)
                row["p2Shape"]=shape;row["p2Attributes"]=attributes;row["fixed"]=fixed
                if !shape {reject("p2Shape")}
                if !attributes {reject("p2Attributes")}
                if !fixed {reject("fixed")}
            } catch {reject(row["p1"]==nil ? "readP1":"readP2")}
            return row
        }

        private func walk(_ name:String,_ result:Cut.Coverage?) {
            guard let result else {fields[name]=["complete":false];return}
            let row:Fields=["complete":true,"maximum":Double(result.maximum),"intervals":result.intervals]
            fields[name]=row
        }

        func inspect(_ stages:[String:PKStroke]) {
            defer {controls(stages)}
            guard let root=stages["setter"],let read=stages["bound"] ?? stages["raw"],
                  let x=root.mask?.cgPath,let y=read.mask?.cgPath else {fail("source");return}
            reached("direction")
            let positive=InkArchive.compareMask(root,read)
            let inverse=InkArchive.compareMask(read,root,step:.inverse)
            record("positive",positive.accepted && positive.reason=="split-standard")
            record("inverse",inverse.accepted && inverse.reason=="split-standard")
            record("reverseRejected",!InkArchive.compareMask(read,root).accepted)

            reached("geometry")
            record("line",Cut.sameLine(root,read))
            guard let (length,width)=Cut.size(root),let (l,w)=Cut.size(read) else {
                record("dimensions",false);return
            }
            record("dimensions",abs(l-length)<=0.0005 && abs(w-width)<=0.0005)
            guard let a=Cut(x,length:length,width:width) else {record("topology",false);return}
            for name in ["zero","source"] {
                reached(name)
                let axis=name=="zero" ? [CGPoint.zero,CGPoint(x:length,y:0)]:Cut.axis(root)
                let row=replay(a,axis,length,width,x,y)
                fields[name]=row
                if name=="source",row["code"] as? String != "ok" {fail("source.reference")}
            }
            guard let b=Cut(y,length:length,width:width) else {record("topology",false);return}
            let u=root.transform,v=read.transform
            let box=x.normalized(using:.winding).boundingBoxOfPath
            let budget=min(CGFloat(0.0005),CGFloat(Float(max(1,box.width,box.height)).ulp)*4)
            let face=InkArchive.Capsule.Delta(a.faces,b.faces,u,v).d
            fields["budget"]=Double(budget)
            if face.isFinite {fields["faceUpper"]=Double(face)}
            record("topology",a.rings.count==2 && b.rings.count==2 &&
                   root.mask?.usesEvenOddFillRule==false && read.mask?.usesEvenOddFillRule==false)
            record("faces",a.faces==b.faces && face<=budget)
            record("gap",a.gap>2*budget && a.gap==b.gap)
            let direct=a.direct(b,u,v)
            if direct.isFinite {fields["direct"]=Double(direct)}
            let forward=Cut.partition(a.rings,b.rings,u,v),reverse=Cut.partition(b.rings,a.rings,v,u)
            walk("forward",forward);walk("reverse",reverse)
            let mode:String,upper:CGFloat
            if direct<=0.0105 {
                mode="direct";upper=direct
            } else if let forward,let reverse {
                mode="partition";upper=max(forward.maximum,reverse.maximum)
            } else {fail("coverage");return}
            fields["mode"]=mode;fields["upper"]=Double(upper)
            guard upper>0,upper<=0.0105 else {fail("limit");return}
            for name in ["verify","reopened"] {
                guard let row=fields[name] as? Fields,row["code"] as? String==mode,
                      row["upper"] as? Double==Double(upper) else {fail(name+".upper");continue}
            }
        }

        private func controls(_ stages:[String:PKStroke]) {
            reached("controls")
            var tests=[String:Bool]()
            let a=[CGPoint(x:6,y:-2),CGPoint(x:6,y:2),CGPoint(x:3,y:2),CGPoint(x:0,y:2),
                   CGPoint(x:-2,y:0),CGPoint(x:0,y:-2)]
            let b=a.map{CGPoint(x:16-$0.x,y:$0.y)}
            func bounded(_ left:[CGPoint])->Bool {
                guard let f=Cut.partition([a,b],[left,b],.identity,.identity),
                      let r=Cut.partition([left,b],[a,b],.identity,.identity) else {return false}
                return max(f.maximum,r.maximum)<=0.0105
            }
            var slide=a
            slide[2].x+=1
            tests["slide"]=InkArchive.Capsule.Delta(a,slide,.identity,.identity).d>0.0105 && bounded(slide)
            var extra=a
            extra.insert(CGPoint(x:4,y:2),at:2)
            tests["subdivision"]=extra.count==a.count+1 && bounded(extra)
            var spike=a
            spike[4].x-=0.02
            let high=Cut.partition([a,b],[spike,b],.identity,.identity)
            tests["overshoot"]=high.map{$0.maximum>0.0105}==true && !bounded(spike)
            tests["reversed"] = !bounded(Array(a.reversed()))
            var cross=a
            cross.swapAt(2,5)
            let path=PartialMaskProbe.rebuild([cross,b])
            let clean=PartialMaskProbe.rebuild([a,b])
            tests["crossing"]=Cut(clean.cgPath,length:16,width:6) != nil &&
                Cut(path.cgPath,length:16,width:6)==nil && !bounded(cross)
            if let read=stages["raw"] {
                var changed=read
                changed.transform=read.transform.translatedBy(x:1,y:0)
                tests["attributes"]=changed.transform != read.transform && !Cut.sameAttributes(read,changed) &&
                    !Cut.fixed(read,changed) && !InkArchive.compareMask(read,changed).accepted
            }
            fields["controls"]=tests
            if tests.count != 6 || tests.values.contains(false) {fail("controls")}
        }
    }
    private let edges=EdgeEvidence()

    static func captureEdge(_ code:String,_ upper:CGFloat?) {
        guard let item=MaskObservation.current,item.name=="partial",item.index==1,
              item.fault==nil,let probe=current else {return}
        probe.edges.observe(item.at,code,upper)
    }

    // Keep the independent split proof separate from the older convex report.
    // A missing comparison, batch attempt or generation cannot imply success.
    fileprivate final class SplitEvidence {
        typealias Cut=InkArchive.CutStandard
        private var standard=[String:Bool](),controls=[String:Bool](),rounds=[Fields]()
        private var missing=["standard","raw","bound","reopened","round1","round2","round3","round4",
                             "controls","forward","inverse"]
        private var first:String?
        private var p0:PKStroke?,p1:PKStroke?
        private var distances=[String:Double]()

        func observe(_ item:MaskObservation,_ name:String) {
            guard item.name=="partial",item.index==1,item.comparison=="split-standard",
                  let d=item.drift,d.isFinite,d>0,d<=0.0105 else {return}
            distances[name]=d
        }
        func failure(_ name:String) {if first==nil {first=name}}
        func reached(_ name:String) {missing.removeAll{$0==name}}
        private func require(_ test:Bool,_ name:String)->Bool {
            if !test {failure(name)}
            return test
        }
        var passed:Bool {
            missing.isEmpty && first==nil && standard.count==9 && controls.count==11 &&
                rounds.count==4 && distances.count==2
        }
        func receipt(_ complete:Bool)->[String:Any] {
            var result:Fields=["v":1,"ok":complete && passed,"standard":standard,"controls":controls,
                               "rounds":rounds,"notReached":missing]
            if let first {result["first"]=first}
            for (key,d) in distances {result[key]=d}
            return result
        }

        private func matches(_ a:PKStroke,_ b:PKStroke,_ reason:String)->Bool {
            let check=InkArchive.compareMask(a,b)
            return check.accepted && check.reason==reason
        }

        func compare(_ stages:[String:PKStroke],_ cut:PKStroke,_ read:PKStroke) throws {
            reached("standard")
            p0=cut;p1=read
            let source=["setter","drawing","prepared","snapshot"].allSatisfy { name in
                guard let item=stages[name] else {return false}
                return Cut.fixed(cut,item) && matches(cut,item,"identical")
            }
            standard["sourceP0"]=require(source,"sourceP0")
            for name in ["raw","bound","reopened"] {
                guard let s=stages[name] else {failure(name);continue}
                reached(name)
                // Report exact P1 membership independently of the product
                // decision, even if the live comparison failed first.
                let ok=Cut.fixed(read,s) && matches(read,s,"identical")
                standard[name+"P1"]=require(ok,name+"P1")
                if !matches(cut,s,"split-standard") {failure(name+".proof")}
            }
            let second=try PartialMaskProbe.raw(read)
            standard["fixedP2"]=require(Cut.fixed(read,second),"fixedP2")
            guard let x=cut.mask,let y=read.mask,let a=Cut(x.cgPath,length:260,width:16),
                  let b=Cut(y.cgPath,length:260,width:16) else {
                failure("topology");return
            }
            let delta=InkArchive.Capsule.Delta(a.faces,b.faces,cut.transform,read.transform)
            let sameFaces=a.faces==b.faces && delta.d<=CGFloat(Float(276).ulp)*4
            standard["faces"]=require(sameFaces,"faces")
            standard["gap"]=require(a.gap>0 && a.gap==b.gap,"gap")
            let topology=a.rings.map(\.count)==b.rings.map(\.count) && !x.usesEvenOddFillRule && !y.usesEvenOddFillRule
            standard["topology"]=require(topology,"topology")
            // Verify full paths first, then account for every corresponding
            // end vertex in paper units. No nearest-point sample is a bound.
            let cap=InkArchive.compareMask(cut,read)
            let direct=zip(a.rings,b.rings).map { pair in
                InkArchive.Capsule.Delta(pair.0,pair.1,cut.transform,read.transform).d
            }.max()
            let d:CGFloat?
            if let direct,direct<=0.0105 {d=direct}
            else if let f=Cut.partition(a.rings,b.rings,cut.transform,read.transform),
                    let r=Cut.partition(b.rings,a.rings,read.transform,cut.transform) {
                d=max(f.maximum,r.maximum)
            } else {d=nil}
            let known=cap.accepted && cap.reason=="split-standard" && cap.drift==d && x.cgPath != y.cgPath
            standard["caps"]=require(known && (d ?? .infinity)<=0.0105,"caps")
            for name in ["verifyDrift","reopenedDrift"] where distances[name] != d.map({ Double($0) }) {failure(name)}
        }

        func round(_ n:Int,_ from:PKStroke,_ raw:PKStroke,_ bound:PKStroke,_ opened:PKStroke) {
            let name="round"+String(n)
            reached(name)
            guard let p0,let p1 else {failure(name+".reference");return}
            var row:Fields=["generation":n]
            for (key,stroke) in [("rawP1",raw),("boundP1",bound),("reopenedP1",opened)] {
                row[key]=require(Cut.fixed(p1,stroke),name+"."+key)
            }
            let root=matches(p0,bound,"split-standard")
            let link=Cut.fixed(n==1 ? p0:p1,from) && matches(from,bound,n==1 ? "split-standard":"identical")
            row["root"]=require(root,name+".root")
            row["link"]=require(link,name+".link")
            rounds.append(row)
        }

        func batch(_ name:String,_ opened:PKStroke) throws {
            guard let p0,let p1,Cut.fixed(p1,opened),matches(p0,opened,"split-standard") else {
                failure(name);throw StudyError("unexpected split batch output")
            }
            controls[name]=true
        }

        // Mutate only the actual read path, before a PK setter could round
        // away the injection. Keep the same real P0 for every forward call.
        func challenge(_ stages:[String:PKStroke]) {
            guard let root=stages["setter"],let read=stages["raw"],let x=root.mask,let y=read.mask,
                  let a=Cut(x.cgPath,length:260,width:16),let b=Cut(y.cgPath,length:260,width:16),
                  a.rings.map(\.count)==b.rings.map(\.count) else {failure("controls.input");return}
            reached("controls")
            func reject(_ key:String,_ path:UIBezierPath,_ changed:Bool) {
                let result=InkArchive.boundaries(root,read,x,path,.next)
                let actual=changed && path.cgPath != y.cgPath && path.cgPath != x.cgPath
                let rejected=actual && !result.accepted && !InkArchive.boundaries(read,read,y,path,.next).accepted
                controls[key]=require(rejected,"controls."+key)
            }
            // Preserve command order and winding for the 0.01 manipulations.
            func shifted(_ move:@escaping (CGPoint)->CGFloat)->UIBezierPath {
                let output=UIBezierPath()
                y.cgPath.applyWithBlock { item in
                    let e=item.pointee
                    if e.type == .closeSubpath {output.close();return}
                    var p=e.points[0]
                    let offset=move(p)
                    p.x+=offset
                    if e.type == .moveToPoint {output.move(to:p)} else {output.addLine(to:p)}
                }
                return output
            }
            let left=b.faces[0].x,right=b.faces[2].x
            let low=y.cgPath.boundingBoxOfPath.minX
            let cap=shifted{$0.x==low ? -0.01:0}
            reject("cap",cap,cap.cgPath.boundingBoxOfPath.minX<low)
            let face=shifted{$0.x==left ? 0.01:0}
            let one=Cut(face.cgPath,length:260,width:16)
            reject("face",face,one.map{$0.gap<b.gap && $0.faces[2].x==right}==true)
            let both=shifted{($0.x==left || $0.x==right) ? 0.01:0}
            let two=Cut(both.cgPath,length:260,width:16)
            let displaced=two.map{$0.faces[0].x==left+0.01 && $0.faces[2].x==right+0.01}==true
            reject("gap",both,displaced)
            func subtract(_ box:CGRect,_ key:String,_ probe:CGPoint) {
                let p=y.cgPath.subtracting(CGPath(rect:box,transform:nil),using:.winding)
                let changed=UIBezierPath(cgPath:p)
                reject(key,changed,y.contains(probe) && !changed.contains(probe))
            }
            subtract(CGRect(x:60,y:-0.05,width:0.1,height:0.1),"hole",CGPoint(x:60.05,y:0))
            subtract(CGRect(x:60,y:-10,width:0.1,height:5),"notch",CGPoint(x:60.05,y:-5.05))
            subtract(CGRect(x:right-1,y:-16,width:300,height:32),"lost",CGPoint(x:210,y:0))

            // A second step in the direction of the actual changed vertex
            // must be rejected relative to P1 as well as the original P0.
            let pairs=zip(a.rings[1],b.rings[1])
            guard let moved=pairs.max(by:{abs($0.0.x-$0.1.x)<abs($1.0.x-$1.1.x)}),
                  moved.0.x != moved.1.x else {failure("controls.vertex");return}
            let dx:CGFloat=moved.1.x>moved.0.x ? 0.01:-0.01
            let fake=shifted{$0==moved.1 ? dx:0}
            reject("forged",fake,abs(moved.1.x+dx-moved.0.x)>abs(moved.1.x-moved.0.x))
            var later=read
            later.mask=fake
            let drift=later.mask?.cgPath != nil && later.mask?.cgPath != y.cgPath &&
                !Cut.fixed(read,later) && !InkArchive.compareMask(read,later).accepted &&
                !InkArchive.compareMask(root,later).accepted
            controls["drift"]=require(drift,"controls.drift")
            let reverse=InkArchive.compareMask(read,root,step:.inverse)
            let wrong=reverse.reason=="split-standard" && reverse.accepted &&
                !InkArchive.compareMask(read,root).accepted
            controls["wrongDirection"]=require(wrong,"controls.wrongDirection")
        }
    }
    fileprivate let split=SplitEvidence()

    func observe(_ body:() throws ->Void) throws {
        let local=Thread.current.threadDictionary
        guard Self.current==nil else {throw StudyError("nested partial observation")}
        local[Self.key]=self
        defer {local.removeObject(forKey:Self.key)}
        save()
        try body()
    }
    func setter(_ marker:PKStroke,_ path:CGPath) {
        subtraction=path
        stages["setter"]=marker
    }
    static func capture(_ name:String,_ strokes:[PKStroke]) {
        guard MaskObservation.current?.name=="partial",let probe=current,
              probe.stages[name]==nil,strokes.count==2 else {return}
        probe.stages[name]=strokes[1]
        if name=="drawing" {probe.input=strokes}
    }

    private func save(complete:Bool=false) {
        let ok=complete && issue==nil && outputError==nil && missing.isEmpty
        var data:Fields=["v":1,"kind":"synthetic-partial-boundary","ok":ok,"stage":stage,
                         "original":original,"controls":controls,"representations":representations,
                         "notReached":missing]
        if let issue {data["first"]=issue}
        data["split63"]=split.receipt(complete)
        data["split64"]=edges.receipt(complete)
        do {
            let dir=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
            try JSONSerialization.data(withJSONObject:data,options:.sortedKeys)
                .write(to:dir.appendingPathComponent("cycle10-a62.json"),options:.atomic)
        } catch {if outputError==nil {outputError=error}}
    }
    private func reached(_ name:String) {
        stage=name
        missing.removeAll{$0==name}
    }
    private static func pair(_ stroke:PKStroke)->Pair? {
        guard let path=stroke.mask?.cgPath else {return nil}
        return Pair(stroke,path)
    }
    // Explain even an unsupported contour. These fixture-only samples locate
    // the disagreement; they are never an acceptance test or a fitted mask.
    private static func sampleZones(_ a:PKStroke,_ b:PKStroke)->[CGFloat]? {
        func points(_ s:PKStroke)->[CGPoint]? {
            guard let p=s.mask?.cgPath else {return nil}
            var list=[CGPoint](),ok=true
            p.applyWithBlock { item in
                switch item.pointee.type {
                case .moveToPoint,.addLineToPoint:
                    if list.count<64 {list.append(item.pointee.points[0])} else {ok=false}
                case .closeSubpath:break
                default:ok=false
                }
            }
            return ok && !list.isEmpty ? list:nil
        }
        guard let source=points(a),let target=points(b) else {return nil}
        let other=target.map{$0.applying(b.transform)}
        var maximum=[CGFloat](repeating:0,count:4),seen=Set<Int>()
        for point in source {
            let region=point.x<60 ? 0:point.x<128 ? 1:point.x<200 ? 2:3
            let p=point.applying(a.transform)
            guard let d=other.map({hypot(p.x-$0.x,p.y-$0.y)}).min(),d.isFinite else {return nil}
            maximum[region]=max(maximum[region],d);seen.insert(region)
        }
        return seen.count==4 ? maximum:nil
    }
    private static func metrics(_ root:PKStroke,_ copy:PKStroke)->Fields {
        let check=InkArchive.compareMask(root,copy)
        var result:Fields=["check":check.reason,"accepted":check.accepted,
                           "shape":MaskObservation.shapes([copy])]
        if let sample=InkArchive.sampleGap(root,copy),sample.0.isFinite,sample.1.isFinite {
            result["samples"]=[Double(sample.0),Double(sample.1)]
        }
        if let x=sampleZones(root,copy),let y=sampleZones(copy,root) {
            result["capCutCutCapSamples"]=[x,y].map{$0.map{Double($0)}}
        }
        guard let a=pair(root),let b=pair(copy) else {
            result["proof"]="unsupported";result["upper"]=NSNull();return result
        }
        let m=a.measure(b)
        result["corners"]=b.rings.map(\.count)
        result["sameFaces"]=a.faces==b.faces
        result["sameRings"]=a.rings==b.rings
        result["sameGap"]=(a.faces[2].x-a.faces[0].x)==(b.faces[2].x-b.faces[0].x)
        if m.upper.isFinite {
            result["directed"]=m.distances.map{Double($0)}
            result["faces"]=Double(m.face)
            result["upper"]=Double(m.upper)
            result["roundoff"]=Double(m.roundoff)
        } else {result["upper"]=NSNull();result["proof"]="degenerate"}
        return result
    }

    private func measureOriginal() {
        guard let root=stages["setter"],let outline=root.mask?.cgPath else {return}
        let box=outline.normalized(using:.winding).boundingBoxOfPath
        original["budget"]=Double(min(CGFloat(0.0005),CGFloat(Float(max(1,box.width,box.height)).ulp)*4))
        if let subtraction {
            original["setterIdentical"]=subtraction==outline
            if let before=Pair(root,subtraction),let after=Self.pair(root) {
                let m=before.measure(after)
                if m.upper.isFinite {original["setterDirected"]=m.distances.map{Double($0)}}
                original["setterFaces"]=before.faces==after.faces
            }
        }
        var previous=root
        for name in ["setter","drawing","prepared","snapshot","raw","bound","reopened"] {
            guard let item=stages[name] else {continue}
            reached(name)
            original[name]=Self.metrics(root,item)
            if original["firstChanged"]==nil,
               previous.mask?.cgPath != item.mask?.cgPath || previous.transform != item.transform {
                original["firstChanged"]=name
            }
            previous=item
        }
    }

    private static func raw(_ stroke:PKStroke) throws ->PKStroke {
        let bytes=PKDrawing(strokes:[stroke]).dataRepresentation()
        let read=try PKDrawing(data:bytes)
        guard read.strokes.count==1,let s=read.strokes.first,s.ink.inkType == .marker else {
            throw InkArchive.Fault.decode
        }
        return s
    }

    // Independent axes and cut, never fitted to an observed failed output.
    private static func fresh()->PKStroke {
        InkCodec.stroke([CGPoint(x:100,y:130),CGPoint(x:360,y:130)],pen:.yellow,width:16)
    }
    private static func cutStandard() throws ->PKStroke {
        var s=fresh()
        guard let path=s.mask?.cgPath else {throw InkArchive.Fault.mask}
        let gap=CGPath(rect:CGRect(x:119,y:-16,width:18,height:32),transform:nil)
        s.mask=UIBezierPath(cgPath:path.subtracting(gap,using:.winding))
        return s
    }
    private static func caps(_ split:PKStroke,_ whole:PKStroke)->Bool {
        guard let s=pair(split),let ring=InkArchive.Capsule.ring(whole) else {return false}
        let ends=s.rings.flatMap{$0}.filter{$0.x<=0 || $0.x>=260}
        return ends.count==ring.count && ring.allSatisfy{ends.contains($0)}
    }
    private func standard(_ root:PKStroke) throws {
        let full=Self.fresh(),first=try Self.raw(full)
        var reset=full
        guard let shape=full.mask else {throw InkArchive.Fault.mask}
        reset.mask=UIBezierPath(cgPath:shape.cgPath)
        let resetRead=try Self.raw(reset)
        let cut=try Self.cutStandard(),cutRead=try Self.raw(cut)
        var row:Fields=["full":Self.metrics(full,first),"reset":Self.metrics(reset,resetRead),
                        "cut":Self.metrics(cut,cutRead),"sourceVsCut":Self.metrics(root,cut)]
        if let path=cut.mask?.cgPath {
            let clean=path.normalized(using:.winding)
            let limit=CGFloat(Float(276).ulp)*4
            row["referenceEligible"]=Pair.proof(cut,cut,path,path,clean,clean,limit) != nil
        }
        let a=Self.caps(root,full),b=Self.caps(root,reset)
        let p=InkArchive.Capsule.proof(full,first,.next) != nil
        let q=InkArchive.Capsule.proof(reset,resetRead,.next) != nil
        row["uncutStandard"]=[p,q]
        row["startCaps"]=[a,b]
        if let read=stages["raw"] {
            let c=Self.caps(read,first),d=Self.caps(read,resetRead)
            row["rawCaps"]=[c,d]
            row["rawVsCutRead"]=Self.metrics(cutRead,read)
            if let bound=stages["bound"] {row["rawVsBound"]=Self.metrics(read,bound)}
            if let s=Self.pair(root),let t=Self.pair(read),
               let u=Self.pair(cut),let v=Self.pair(cutRead) {
                let knownCaps=(a && c && p) || (b && d && q)
                row["independentLink"]=s.rings==u.rings && t.rings==v.rings && s.faces==t.faces && knownCaps
            }
        }
        original["standard"]=row
        try split.compare(stages,cut,cutRead)
    }

    private static func rebuild(_ rings:[[CGPoint]])->UIBezierPath {
        let path=UIBezierPath()
        for r in rings {
            guard let p=r.first else {continue}
            path.move(to:p)
            for q in r.dropFirst() {path.addLine(to:q)}
            path.close()
        }
        return path
    }

    private func exerciseControls(_ root:PKStroke) throws {
        // Test changes in the actual comparison paths. A setter might round
        // away the injected 0.01 before the comparison even sees the change.
        let a=[CGPoint(x:-8,y:0),CGPoint(x:-6,y:-4),CGPoint(x:0,y:-5),
               CGPoint(x:119,y:-5),CGPoint(x:119,y:5),CGPoint(x:0,y:5),CGPoint(x:-6,y:4)]
        let b=a.map{CGPoint(x:$0.x==119 ? 137:260-$0.x,y:$0.y)}
        let original=Self.rebuild([a,b])
        var valid=true
        func test(_ label:String,_ mask:UIBezierPath,_ expected:Bool) {
            let result=InkArchive.boundaries(root,root,original,mask,.next)
            controls[label]=[result.reason,result.accepted ? "accept":"reject"]
            if result.accepted != expected {valid=false}
        }
        test("same",original,true)
        test("order",Self.rebuild([b,Array(a.dropFirst())+[a[0]]]),true)
        var cap=a
        cap[0].x+=0.01
        test("cap",Self.rebuild([cap,b]),false)
        var shifted=a,right=b
        for i in [3,4] {shifted[i].x-=0.01;right[i].x-=0.01}
        test("face",Self.rebuild([shifted,b]),false)
        test("both",Self.rebuild([shifted,right]),false)
        test("lost",Self.rebuild([a]),false)
        let joined=Self.rebuild([a,b])
        joined.append(UIBezierPath(rect:CGRect(x:118,y:-1,width:20,height:2)))
        test("bridge",joined,false)
        let void=CGPath(rect:CGRect(x:60,y:-1,width:0.1,height:0.1),transform:nil)
        let hole=UIBezierPath(cgPath:original.cgPath.subtracting(void,using:.winding))
        test("hole",hole,false)
        let fill=InkArchive.boundaries(root,root,hole,original,.next)
        controls["filledHole"]=fill.reason
        if fill.accepted {valid=false}
        var dent=a
        dent.insert(CGPoint(x:50,y:-4.9),at:3)
        test("notch",Self.rebuild([dent,b]),false)
        // Exercise the convex comparator independently of the earlier
        // identical/equal-fill shortcuts, with and without the same gap.
        guard let ref=Pair(root,original.cgPath),
              let order=Pair(root,Self.rebuild([b,Array(a.reversed())]).cgPath),
              let end=Pair(root,Self.rebuild([cap,b]).cgPath),
              let cut=Pair(root,Self.rebuild([shifted,right]).cgPath) else {
            throw StudyError("invalid split control geometry")
        }
        let budget=CGFloat(Float(276).ulp)*4
        controls["convexOrder"]=ref.rings==order.rings && ref.measure(order).upper<=budget
        controls["convexCap"]=ref.faces==end.faces && ref.measure(end).upper>budget
        controls["convexCut"]=ref.faces != cut.faces && ref.measure(cut).face>budget
        controls["convexNotch"]=Pair(root,Self.rebuild([dent,b]).cgPath)==nil
        for key in ["convexOrder","convexCap","convexCut","convexNotch"] {
            if (controls[key] as? Bool) != true {valid=false}
        }
        var damaged=root
        damaged.mask=nil
        do {
            try InkArchive.verify([root],[damaged])
            valid=false;controls["missing"]=false
        } catch InkArchive.Fault.mask {controls["missing"]=true}
        guard valid else {throw StudyError("split mask controls")}
    }

    private static func variant(_ name:String,_ root:PKStroke) throws ->PKStroke {
        if name=="direct" {return root}
        var s=root
        if name=="rebuild" {
            // Use the original analytic capsule, not the flattened PK mask.
            var local=CGAffineTransform(scaleX:1,y:1/1.55)
            let strip=CGRect(x:-8,y:-8,width:276,height:16)
            let path=CGPath(roundedRect:strip,cornerWidth:8,cornerHeight:8,transform:&local)
            let gap=CGPath(rect:CGRect(x:119,y:-16,width:18,height:32),transform:nil)
            s.mask=UIBezierPath(cgPath:path.subtracting(gap,using:.winding))
        } else {
            guard let shape=pair(root) else {throw InkArchive.Fault.mask}
            var rings=shape.rings
            if name=="swap" {rings.reverse()}
            else {rings=rings.map{Array($0.dropFirst())+[$0[0]]}}
            s.mask=rebuild(rings)
        }
        return s
    }
    private static func exact(_ a:PKStroke,_ b:PKStroke)->Bool {
        guard a.transform==b.transform,let x=pair(a),let y=pair(b) else {return false}
        return x.rings==y.rings && x.faces==y.faces
    }

    // This isolated readback does not call the live rejection logger. A bad
    // generation remains a failure even if later generations stabilize.
    private func trial(_ name:String,_ size:CGSize) throws ->Bool {
        var rounds=[Fields](),first:String?,at="setter",setter=Fields()
        defer {
            var result:Fields=["rounds":rounds,"setter":setter,"ok":rounds.count==4 && first==nil]
            if let first {result["first"]=first}
            representations[name]=result
        }
        do {
            var candidate=input
            let root=input[1]
            if name != "direct" && Self.pair(root)==nil {
                first="setter.unsupported";return false
            }
            candidate[1]=try Self.variant(name,root)
            setter=Self.metrics(root,candidate[1])
            guard name=="direct" || Self.exact(root,candidate[1]) else {
                first="setter.changed";return false
            }
            var state=InkStack(PKDrawing(strokes:candidate))
            var previous:Data?
            var priorMask:PKStroke?
            for n in 1...4 {
                let prefix=String(n)+"."
                at=prefix+"source"
                let from=state.drawing.strokes
                guard from.count==2 else {throw InkArchive.Fault.count}
                if name != "direct" && n==1 && !Self.exact(root,from[1]) {
                    first="drawing.changed";return false
                }
                let projection=InkCodec.project(state,size:size)
                guard projection.parts==[2,2] else {throw InkArchive.Fault.count}
                at=prefix+"bytes"
                let bytes=PKDrawing(strokes:from).dataRepresentation()
                let raw=try PKDrawing(data:bytes)
                guard raw.strokes.count==2 else {throw InkArchive.Fault.count}
                at=prefix+"bind"
                let (brush,read)=try InkBrush.bind(state,parts:projection.parts,bytes:bytes)
                let bound=read.drawing.strokes
                guard bound.count==2 else {throw InkArchive.Fault.count}
                var row:Fields=["generation":n,"root":Self.metrics(root,bound[1]),
                                "link":Self.metrics(from[1],bound[1]),"raw":Self.metrics(root,raw.strokes[1])]
                if n>1,let earlier=priorMask {
                    row["sameAsTwoBack"]=Self.exact(earlier,bound[1])
                }
                priorMask=from[1]
                if let previous {row["stableBytes"]=bytes==previous}
                previous=bytes
                rounds.append(row)
                at=prefix+"open"
                let page=InkPage(page:1,strokes:projection.lines,pencilKit:bytes.base64EncodedString(),
                                 inkStack:state.rows,inkBrush:brush)
                let wire=try JSONEncoder().encode(page)
                let reopened=try InkCodec.openPage(JSONDecoder().decode(InkPage.self,from:wire),size:size)
                let output=reopened.drawing.strokes
                guard output.count==2 else {throw InkArchive.Fault.count}
                rounds[n-1]["reopen"]=Self.metrics(root,output[1])
                if name=="direct" {split.round(n,from[1],raw.strokes[1],bound[1],output[1])}
                do {
                    at=prefix+"raw"
                    try InkArchive.verify([root],[raw.strokes[1]])
                    at=prefix+"link"
                    try InkArchive.verify(from,bound)
                    at=prefix+"root"
                    try InkArchive.verify(input,bound)
                    at=prefix+"reopen"
                    try InkArchive.verify(input,output)
                    guard reopened.rows==state.rows,InkCodec.project(reopened,size:size).parts==[2,2],
                          let mask=output[1].mask else {throw InkArchive.Fault.mask}
                    for x in [CGFloat(180),228,276] {
                        let p=CGPoint(x:x,y:130).applying(output[1].transform.inverted())
                        guard mask.contains(p)==(x != 228) else {throw InkArchive.Fault.mask}
                    }
                    for (i,line) in page.strokes.enumerated() {
                        let xs=stride(from:0,to:line.points.count,by:2).map {CGFloat(line.points[$0])*size.width/10000}
                        guard xs.count>=2,line.points.count.isMultiple(of:2),
                              xs.allSatisfy({i.isMultiple(of:2) ? $0<228:$0>228}) else {
                            throw InkArchive.Fault.geometry
                        }
                    }
                } catch let error as InkArchive.Fault {
                    if first==nil {first=at+"."+InkArchive.label(error)}
                    // Diagnostic chain only. Never pass a rejected copy back
                    // to the original test, another trial, or the live queue.
                }
                state=reopened
            }
            return first==nil
        } catch {
            if first==nil {first=at}
            throw error
        }
    }

    private func batch(_ size:CGSize,_ inverse:Bool) throws {
        let state=InkStack(PKDrawing(strokes:input))
        let page=try InkCodec.batchPage(state,page:1,size:size,reverse:inverse,remaining:16*1024*1024)
        let restored=try InkCodec.openPage(page,size:size)
        try InkArchive.verify(input,restored.drawing.strokes)
        guard page.strokes.count==4,restored.rows==state.rows,
              InkCodec.project(restored,size:size).parts==[2,2] else {throw InkArchive.Fault.count}
        try split.batch(inverse ? "inverse":"forward",restored.drawing.strokes[1])
    }

    func finish(size:CGSize,first:String?) throws {
        issue=first
        measureOriginal()
        edges.inspect(stages)
        save()
        guard input.count==2 else {
            split.failure("missing-source")
            if issue==nil {issue="missing-source"}
            save()
            throw StudyError("partial observation missing")
        }
        var failure:Error?
        func run(_ name:String,_ body:() throws ->Void) {
            reached(name)
            if name=="forward" || name=="inverse" {split.reached(name)}
            do {try body()}
            catch {
                if name != "rotate" && name != "swap" && name != "rebuild" {split.failure(name)}
                if issue==nil {issue=name}
                if failure==nil {failure=error}
            }
            save()
        }
        run("standard"){try standard(input[1])}
        split.challenge(stages)
        run("controls"){try exerciseControls(input[1])}
        for name in ["direct","rotate","swap","rebuild"] {
            run(name) {
                let ok=try trial(name,size)
                if name=="direct" && !ok {throw StudyError("partial direct drift")}
            }
        }
        // Only the unchanged positive input goes through the product batch
        // encoder. Neither an experimental mask nor a replay of a damaged
        // output may create a misleading LIVE failure.
        if stages["reopened"] != nil {
            run("forward"){try batch(size,false);controls["forward"]=true}
            run("inverse"){try batch(size,true);controls["inverse"]=true}
        }
        if !split.passed {
            split.failure("incomplete")
            if issue==nil {issue="split63"}
            save()
            if failure==nil {failure=StudyError("independent split marker proof")}
        }
        if !edges.passed {
            edges.fail("incomplete")
            if issue==nil {issue="split64"}
            save()
            if failure==nil {failure=StudyError("split marker edge certificate")}
        }
        if let failure {throw failure}
        if let outputError {throw outputError}
        guard first==nil else {return} // The caller rethrows its original error.
        guard missing.isEmpty else {issue="incomplete";save();throw StudyError("partial evidence incomplete")}
        stage="complete";save(complete:true)
        if let outputError {throw outputError}
    }
}
#endif

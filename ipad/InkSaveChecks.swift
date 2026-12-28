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
    func verifySaveRecovery(_ source:BoardController,_ bad:InkStack) async throws {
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
        let all=good.drawing.strokes+sliver.drawing.strokes+bad.drawing.strokes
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
        try await verifyFailedEditReversal(paper,geometry,good,sliver,bad)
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
        do {try measureResidue(mixed,size:size,proof:proof)}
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
            try InkArchive.verify(state.drawing.strokes,restored.drawing.strokes)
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
#endif

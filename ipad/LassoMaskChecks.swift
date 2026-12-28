#if SIM_CHECK
import UIKit
import PencilKit

extension StudyController {
    // The marker centre was erased along its entire length. The two islands
    // belong to one native stroke. A partial loop must never take both.
    func proveEnclosedMarker() throws {
        let line=HeldLine(CGPoint(x:100,y:130),CGPoint(x:360,y:130),zoom:2.22,marker:true)
        var stripe=line.stroke(16,ink:PKInk(.marker,color:UIColor(rgb:0xffd922).withAlphaComponent(0.42)))
        let a=CGRect(x:16,y:0.65,width:76,height:4.25)
        let b=CGRect(x:132,y:0.65,width:100,height:4.25)
        let mask=UIBezierPath(rect:a)
        mask.append(UIBezierPath(rect:b))
        stripe.mask=mask
        let region=CGRect(x:0,y:0,width:1000,height:1414)
        let whole=CGRect(x:108,y:125,width:232,height:20)
        func box(_ rect:CGRect)->CGMutablePath {
            let p=CGMutablePath();p.addRect(rect);return p
        }
        func pick(_ stroke:PKStroke,_ loop:CGPath,crop:CGRect?=nil,tap:Bool=false,marker:Bool=true)->LassoPage {
            let area=crop ?? region
            let window=InkWindow(page:1,region:area,origin:area.origin)
            var page=LassoPage(InkStack(PKDrawing(strokes:[stroke]),rows:[[0,7,-1]]))
            page.select(loop,window:window,options:LassoOptions(marker:marker),tap:tap)
            return page
        }
        func intact(_ s:PKStroke)->Bool {
            guard let m=s.mask else {return false}
            return m.contains(CGPoint(x:32,y:2)) && !m.contains(CGPoint(x:110,y:2)) &&
                m.contains(CGPoint(x:160,y:2)) && !m.contains(CGPoint(x:32,y:0))
        }
        var chosen=pick(stripe,box(whole))
        try check(chosen.hasSelection && chosen.rows.count==1 && intact(chosen.rows[0].stroke) &&
                  InkFragment([1:chosen])?.drawing.strokes.count==1,"whole side bands lift without splitting the mask")
        chosen.apply(.move(CGAffineTransform(translationX:18,y:9)))
        let native=try PKDrawing(data:chosen.base.drawing.dataRepresentation())
        guard let moved=native.strokes.first else {throw StudyError("missing moved side bands")}
        try check(native.strokes.count==1 && intact(moved) && chosen.base.rows==[[0,7,-1]] &&
                  abs(moved.transform.tx-118)<0.05 && abs(moved.transform.ty-139)<0.05,
                  "move and native reload keep both islands, tag and gap")
        var restored=pick(moved,box(whole.offsetBy(dx:18,dy:9)))
        try check(restored.hasSelection,"select restored side bands")
        restored.apply(.remove)
        try check(restored.base.drawing.strokes.isEmpty && restored.base.tags.isEmpty,"remove one fully surrounded masked stroke")

        let gap=box(CGRect(x:200,y:130,width:23,height:10))
        let one=box(CGRect(x:110,y:125,width:90,height:20))
        let hole=box(whole)
        hole.addRect(CGRect(x:260,y:132,width:12,height:4))
        let partial=box(CGRect(x:108,y:132,width:232,height:12))
        for loop in [gap,one,hole,partial] {
            let rejected=pick(stripe,loop)
            try check(!rejected.hasSelection && rejected.rows.count==1 && intact(rejected.rows[0].stroke),
                      "gap, single island, hole and clipped outline leave mask intact")
        }
        try check(!pick(stripe,box(whole),crop:CGRect(x:0,y:0,width:230,height:200)).hasSelection &&
                  !pick(stripe,box(whole),tap:true).hasSelection && !pick(stripe,box(whole),marker:false).hasSelection,
                  "crop, tap and disabled marker cannot use full-mask lift")
        var rotated=stripe
        rotated.transform=CGAffineTransform(a:0,b:1,c:-1.55,d:0,tx:450.014,ty:228.017)
        let upright=a.union(b).applying(rotated.transform).insetBy(dx:-5,dy:-5)
        try check(pick(rotated,box(upright)).hasSelection,"full vertical side bands use one transform")
        var empty=stripe
        let cancelled=UIBezierPath(rect:a)
        cancelled.append(UIBezierPath(rect:a))
        cancelled.usesEvenOddFillRule=true
        empty.mask=cancelled
        try check(!pick(empty,box(whole)).hasSelection,"empty even-odd mask cannot be lifted")
        var offBody=stripe
        offBody.mask=UIBezierPath(rect:a.offsetBy(dx:0,dy:6))
        try check(!pick(offBody,box(whole.insetBy(dx:-20,dy:-20))).hasSelection,"mask outside marker body cannot be lifted")
        var sliver=stripe
        sliver.mask=UIBezierPath(rect:CGRect(x:18,y:2,width:80,height:1))
        try check(!pick(sliver,box(whole)).hasSelection,"thin side remnant is never widened for a hit")
        try proveMixedLasso(sliver)
    }
}

// Separate from the numbered trace. A rejected candidate never becomes
// the input to the next edit. No system pasteboard or session is used.
private struct MixedLassoReceipt:Encodable {
    let v=1,kind="synthetic-lasso-v1"
    var ok=false,stage="start",steps=[String](),parts=[[Int]]()
    var selected=0,blocked=[Bool](),preserved=false,cleared=false,restored=false

    mutating func begin(_ name:String) {
        if stage != "start" {steps.append(stage)}
        stage=name
    }
    func save() throws {
        let dir=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
        try JSONEncoder().encode(self).write(to:dir.appendingPathComponent("cycle10-lasso61.json"),options:.atomic)
    }
}

extension StudyController {
    private func proveMixedLasso(_ marker:PKStroke) throws {
        var proof=MixedLassoReceipt()
        try proof.save()
        do {
            try exerciseMixedLasso(marker,&proof)
            proof.begin("complete")
            guard proof.steps==["mixed","enclose","exclude","rotate","block","pair","move","clear","history","reopen"],
                  proof.parts==[[1,0,0],[0,0],[]],proof.selected==3,proof.blocked==[true,true],
                  proof.preserved,proof.cleared,proof.restored else {throw StudyError("incomplete mixed lasso proof")}
            proof.ok=true
            try proof.save()
        } catch {
            proof.ok=false
            do {try proof.save()} catch {print("Could not save first mixed lasso failure")}
            throw error
        }
    }

    private func exerciseMixedLasso(_ marker:PKStroke,_ proof:inout MixedLassoReceipt) throws {
        let size=CGSize(width:1000,height:1414),region=CGRect(origin:.zero,size:size)
        let sizes=[CGSize.zero,size,size]
        func box(_ frame:CGRect)->CGMutablePath {let p=CGMutablePath();p.addRect(frame);return p}
        func pick(_ source:InkStack,_ loop:CGPath,page:Int=1,crop:CGRect?=nil,
                  options:LassoOptions=LassoOptions(),tap:Bool=false,bound:Bool=true)->LassoPage {
            let area=crop ?? region
            let w=InkWindow(page:page,region:area,origin:area.origin)
            var slice=LassoPage(source)
            slice.select(loop,window:w,options:options,tap:tap,mixedSize:bound ? size:nil)
            return slice
        }
        func hits(_ slice:LassoPage)->[Int] {slice.rows.indices.filter{slice.rows[$0].picked}}
        func reopen(_ state:InkStack) throws ->InkStack {
            let page=try InkCodec.storagePage(state,page:1,size:size)
            guard page.inkStack==state.rows,page.inkBrush?.v==1,
                  page.inkBrush?.rows==[[1,2000,1],[3,16000,0],[1,5000,0]],page.strokes.count==1 else {
                throw StudyError("wrong mixed lasso metadata")
            }
            let decoded=try InkCodec.openPage(page,size:size)
            try InkArchive.verify(state.drawing.strokes,decoded.drawing.strokes)
            guard state.tags==decoded.tags,InkCodec.project(decoded,size:size).parts==[1,0,0] else {
                throw StudyError("changed mixed lasso archive")
            }
            return decoded
        }

        proof.begin("mixed")
        let line=InkCodec.stroke([CGPoint(x:100,y:220),CGPoint(x:200,y:220)],pen:.black,width:2)
        var pen=InkCodec.stroke([CGPoint(x:50,y:80),CGPoint(x:180,y:80)],pen:.black,width:5)
        pen.mask=UIBezierPath(rect:CGRect(x:70,y:81,width:80,height:1))
        let source=InkStack(PKDrawing(strokes:[line,marker,pen]),rows:[[0,7,0],[1,7,0],[2,7,1]])
        let mixed=try reopen(source)
        proof.parts.append(InkCodec.project(mixed,size:size).parts)
        proof.begin("enclose")
        let whole=CGRect(x:40,y:60,width:205,height:190)
        let full=pick(mixed,box(whole))
        proof.selected=hits(full).count
        guard hits(full)==[0,1,2],full.rows.count==3,
              InkFragment([1:full])?.drawing.strokes.count==3 else {throw StudyError("missing enclosed side ink")}
        try InkArchive.verify(mixed.drawing.strokes,full.rows.map(\.stroke))

        proof.begin("exclude")
        let edge=CGRect(x:110,y:128,width:87.95,height:14)
        let stripe=box(CGRect(x:110,y:128,width:100,height:14))
        let hole=box(whole)
        hole.addRect(CGRect(x:160,y:133,width:4,height:1))
        let justLine=box(CGRect(x:90,y:209,width:130,height:24))
        guard hits(pick(mixed,stripe))==[1],hits(pick(mixed,box(edge))).isEmpty,
              hits(pick(mixed,hole))==[0,2],hits(pick(mixed,stripe,crop:edge)).isEmpty,
              hits(pick(mixed,box(whole),options:LassoOptions(marker:false)))==[0,2],
              hits(pick(mixed,box(whole),options:LassoOptions(writing:false)))==[1],
              hits(pick(mixed,justLine,tap:true))==[0],hits(pick(mixed,stripe,tap:true)).isEmpty,
              hits(pick(mixed,stripe,bound:false)).isEmpty,
              !pick(InkStack(PKDrawing(strokes:[marker])),stripe).hasSelection else {
            throw StudyError("side ink escaped selection permission")
        }
        var neighbour=pick(mixed,stripe)
        guard let part=InkFragment([1:neighbour]) else {throw StudyError("missing side clip")}
        let target=InkWindow(page:2,region:region,origin:.zero)
        let fragment=part.placed(at:CGPoint(x:280,y:270),within:target)
        guard fragment.count==1,!LassoPage.canProject([2:LassoPage(InkStack.assembled(fragment))],sizes:sizes),
              LassoPage.canProject([2:LassoPage(InkStack.assembled([InkStack.Entry(stroke:line)]+fragment))],sizes:sizes)
        else {throw StudyError("unprotected paste destination")}
        guard neighbour.apply(.remove),LassoPage.canProject([1:neighbour],sizes:sizes),
              neighbour.base.rows==[[0,7,0],[1,7,1]] else {throw StudyError("lost untouched pen")}
        try InkArchive.verify([mixed.drawing.strokes[0],mixed.drawing.strokes[2]],neighbour.base.drawing.strokes)

        proof.begin("rotate")
        try checkRotatedResidue(marker,line)
        proof.begin("block")
        let picked=pick(mixed,justLine)
        var staged=picked
        guard hits(picked)==[0],staged.apply(.remove) else {throw StudyError("line-only selection")}
        proof.parts.append(InkCodec.project(staged.base,size:size).parts)
        proof.blocked.append(!LassoPage.canProject([1:staged],sizes:sizes))
        guard proof.blocked==[true],proof.parts.last==[0,0] else {throw StudyError("residue became clear")}
        do {
            _=try InkCodec.storagePage(staged.base,page:1,size:size)
            throw StudyError("residue unexpectedly saved")
        } catch InkSaveFailure.projection {}

        proof.begin("pair")
        let other=pick(InkStack(PKDrawing(strokes:[line])),justLine,page:2)
        var second=other
        guard second.apply(.remove),second.base==InkStack(),LassoPage.canProject([2:second],sizes:sizes) else {
            throw StudyError("valid partner was not clearable")
        }
        proof.blocked.append(!LassoPage.canProject([2:second,1:staged],sizes:sizes))
        guard proof.blocked==[true,true],picked.base==mixed,picked.base.rows==source.rows,
              hits(picked)==[0],hits(other)==[0],other.base.drawing.strokes.count==1 else {
            throw StudyError("partial application of mixed pair")
        }
        try InkArchive.verify(source.drawing.strokes,picked.rows.map(\.stroke))
        proof.preserved=true

        proof.begin("move")
        var moved=pick(picked.base,box(whole))
        guard moved.apply(.move(CGAffineTransform(translationX:17,y:9))),
              LassoPage.canProject([1:moved],sizes:sizes),moved.base.rows==mixed.rows else {
            throw StudyError("mixed move")
        }
        for (old,new) in zip(mixed.drawing.strokes,moved.base.drawing.strokes) {
            guard abs(new.transform.tx-old.transform.tx-17)<0.01,abs(new.transform.ty-old.transform.ty-9)<0.01 else {
                throw StudyError("mismatched side displacement")
            }
        }
        let before=try reopen(moved.base)
        proof.begin("clear")
        var cleared=pick(before,box(whole.offsetBy(dx:17,dy:9)))
        guard hits(cleared)==[0,1,2],cleared.apply(.remove),
              LassoPage.canProject([1:cleared,2:second],sizes:sizes),
              cleared.base.drawing.strokes.isEmpty,cleared.base.tags.isEmpty else {throw StudyError("false clear")}
        proof.parts.append(InkCodec.project(cleared.base,size:size).parts)
        proof.cleared=true
        proof.begin("history")
        let change=InkChange(page:1,before:before,after:cleared.base)
        let undo=try reopen(change.before)
        let redo=try InkCodec.storagePage(change.after,page:change.page,size:size)
        guard redo.strokes.isEmpty,redo.pencilKit=="",redo.inkStack==nil,redo.inkBrush==nil,
              try InkCodec.openPage(redo,size:size)==InkStack() else {throw StudyError("nonempty redo")}
        proof.begin("reopen")
        let last=try reopen(undo)
        try InkArchive.verify(moved.base.drawing.strokes,last.drawing.strokes)
        guard hits(pick(last,box(whole.offsetBy(dx:17,dy:9))))==[0,1,2] else {throw StudyError("reopen selection")}
        proof.restored=true
    }

    private func checkRotatedResidue(_ marker:PKStroke,_ line:PKStroke) throws {
        var rotated=marker
        rotated.transform=CGAffineTransform(a:0,b:1,c:-1.55,d:0,tx:450,ty:228)
        let islands=UIBezierPath(rect:CGRect(x:18,y:2,width:80,height:1))
        islands.append(UIBezierPath(rect:CGRect(x:132,y:2,width:50,height:1)))
        rotated.mask=islands
        let size=CGSize(width:1000,height:1414)
        let w=InkWindow(page:1,region:CGRect(origin:.zero,size:size),origin:CGPoint(x:32,y:456))
        func hit(_ gap:CGRect,_ stroke:PKStroke)->Bool {
            let p=CGMutablePath()
            p.addRect(CGRect(x:438,y:238,width:20,height:185).applying(w.shift))
            p.addRect(gap.applying(w.shift))
            var slice=LassoPage(InkStack(PKDrawing(strokes:[line,stroke])))
            slice.select(p,window:w,options:LassoOptions(),tap:false,mixedSize:size)
            return slice.hasSelection
        }
        let blank=CGRect(x:443,y:338,width:6,height:8)
        var holed=rotated
        let cut=CGPath(rect:CGRect(x:30,y:2.15,width:30,height:0.7),transform:nil)
        holed.mask=UIBezierPath(cgPath:islands.cgPath.subtracting(cut,using:.winding))
        let hollow=CGRect(x:445.9,y:266,width:0.4,height:8)
        var bent=InkCodec.stroke([CGPoint(x:0,y:0),CGPoint(x:100,y:2),CGPoint(x:260,y:0)],pen:.black,width:5)
        bent.transform=CGAffineTransform(a:0,b:1,c:-1,d:0,tx:450,ty:228)
        bent.mask=UIBezierPath(rect:CGRect(x:18,y:-1.3,width:20,height:0.4))
        var empty=rotated
        let cancelled=UIBezierPath(cgPath:islands.cgPath)
        cancelled.append(islands)
        cancelled.usesEvenOddFillRule=true
        empty.mask=cancelled
        guard hit(blank,rotated),!hit(blank.offsetBy(dx:0,dy:40),rotated),!hit(blank,empty),
              hit(hollow,holed),!hit(hollow,rotated),!hit(blank,bent) else {
            throw StudyError("rotated gap or island misclassified")
        }
    }
}

// A separate SIM receipt, never a substitute for the numbered lasso checks.
private struct CutReceipt:Encodable {
    static let order=["normal","esc","suspend","replace","queue","next","undo","redo"]
    let v=1,kind="synthetic-cut-ownership"
    var ok=false,stage="start",steps=[String]()
    var notReached=CutReceipt.order,published=[Int](),batches=[Int]()
    var preserved=false,replacementKept=false,history=false
    func save() throws {
        let dir=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
        try JSONEncoder().encode(self).write(to:dir.appendingPathComponent("cycle10-cut61.json"),options:.atomic)
    }
}

extension StudyController {
    func proveCutOwnership(_ source:BoardController) async throws {
        var result=CutReceipt()
        try result.save()
        do {
            var resumed:CutProbe?
            for name in CutReceipt.order {
                result.stage=name
                result.notReached.removeFirst()
                try result.save()
                let probe:CutProbe
                if ["next","undo","redo"].contains(name) {
                    guard let resumed else {throw StudyError("missing cancelled cut board")}
                    probe=resumed
                } else {
                    probe=CutProbe()
                    try probe.prepare(source)
                    if name=="esc" {resumed=probe}
                }
                let (published,batches)=try await probe.run(name,self)
                result.steps.append(name)
                result.published.append(published)
                result.batches.append(batches)
                if name=="replace" {result.replacementKept=true}
                if name=="queue" {result.preserved=true}
                if name=="redo" {result.history=true}
            }
            guard result.steps==CutReceipt.order,result.notReached.isEmpty,
                  result.published==[1,0,0,0,0,1,0,0],result.batches==[1,0,0,0,0,1,1,1],
                  result.preserved,result.replacementKept,result.history else {throw StudyError("cut receipt mismatch")}
            result.stage="complete";result.ok=true
            try result.save()
        } catch {
            result.ok=false
            do {try result.save()} catch {print("Could not record first cut failure")}
            throw error
        }
    }
}

// Isolate the presentation, ticket, bridge and clipboard. Use the actual
// selection, preparation, encoders, FIFO and history on a detached board.
@MainActor private final class CutProbe:SaveRecheckHost {
    private struct Batch:Decodable {
        let scope:String
        let sequence:Int
        let members:[Int]
        let pages:[InkPage]
    }
    let activeTicket:String?="cut61"
    weak var presentedViewController:UIViewController?
    private lazy var board=BoardController(connection:BoardConnection("cut61",self))
    private var originals=[InkStack]()
    private var received=[Batch]()
    private var published=0
    private var invalid=false
    private var flushes=0

    func call(_ ticket:String,_ operation:String,_ payload:[String:Any]) async throws ->String {
        guard ticket==activeTicket,presentedViewController === board,let scope=board.paper?.scope else {
            invalid=true;throw StudyError("cut owner")
        }
        if operation=="flush",payload["scope"] as? String == scope {
            flushes+=1
        } else if operation=="inkBatch",let json=payload["batchJSON"] as? String {
            let row=try JSONDecoder().decode(Batch.self,from:Data(json.utf8))
            guard row.scope==scope,row.sequence==received.count+1,row.members==[1,2],
                  row.pages.map(\.page)==row.members else {throw StudyError("cut members")}
            received.append(row)
        } else {
            invalid=true;throw StudyError("unexpected cut operation")
        }
        return "ok"
    }

    func prepare(_ source:BoardController) throws {
        guard var paper=source.paper,let geometry=source.geometry,geometry.pages.count>2 else {
            throw StudyError("cut source")
        }
        paper.pages=[];paper.marks=[:];paper.locked=true;paper.graded=false
        let b=board
        presentedViewController=b
        b.paper=paper;b.geometry=geometry;b.onExit={ [weak self] _,_ in self?.invalid=true }
        b.layoutBusy=true // suppress persistence of the detached board's position
        b.entry = .visible;b.pens.mode = .lasso;b.lasso.owner=b;b.bar.owner=b
        for page in [1,2] {
            guard let base=source.tiles.first(where:{$0.page==page}) else {throw StudyError("cut tile")}
            let tile=PaperTile(base.cut,base.size,[])
            let box=tile.region
            guard box.width>200,box.height>100 else {throw StudyError("cut size")}
            tile.frame.origin.y=(b.tiles.last?.frame.maxY ?? -12)+12
            b.tiles.append(tile)
            let y=page==1 ? box.maxY-36:box.minY+36
            let line=InkCodec.stroke([CGPoint(x:box.midX-64,y:y),CGPoint(x:box.midX+64,y:y)],
                                     pen:page==1 ? .black:.red,width:2)
            let stack=InkStack(PKDrawing(strokes:[line]),rows:[[0,page,1]])
            originals.append(stack)
            b.drawings[page]=stack.drawing;b.inkTags[page]=stack.tags
        }
        b.lasso.cutSink={ [weak self] fragment,png in
            guard let self else {return}
            self.published+=1
            let b=self.board
            // Publication follows enqueue, both replacements and one undo.
            if fragment.drawing.strokes.count != 2 || UIImage(data:png)==nil ||
                b.sheetInk(1) != InkStack() || b.sheetInk(2) != InkStack() ||
                b.connection.nextBatchSequence != 2 || b.recentEdits.count != 1 {
                self.invalid=true
            }
        }
    }

    private func start(_ name:String) throws {
        let b=board,editor=b.lasso
        if name=="undo" || name=="redo" {
            b.travel(redo:name=="redo")
            return
        }
        let path=CGMutablePath()
        path.addRect(b.tiles[0].frame.union(b.tiles[1].frame))
        editor.pick(path)
        guard editor.fragment?.drawing.strokes.count==2,editor.pages.count==2,
              editor.pages[1]?.base==originals[0],editor.pages[2]?.base==originals[1],
              editor.owner === b,b.connection.canRecheck(b),b.onExit != nil else {throw StudyError("cut selection")}
        let revision=editor.revision
        editor.copy(cutting:true)
        guard let preparation=b.batchPreparation,b.busy else {throw StudyError("cut did not start")}
        // Complete a synthetic preceding conversion on the same actor. The
        // real prepare task must wait for it or see the changed selection.
        guard name != "normal",name != "next" else {return}
        b.encoding[1]=Task { @MainActor in
            defer {b.encoding[1]=nil}
            guard b.busy,b.batchPreparation==preparation,editor.revision==revision else {
                self.invalid=true;return
            }
            switch name {
            case "esc":b.closeFromKeys()
            case "suspend":b.suspended()
            case "replace":editor.replaceCutSelectionForCheck(with:2)
            case "queue":b.connection.retainRetryFailure(StudyError("cut queue control"))
            default:self.invalid=true
            }
        }
    }

    func run(_ name:String,_ host:StudyController) async throws ->(Int,Int) {
        let b=board,q=b.connection
        guard let scope=b.paper?.scope,let geometry=b.geometry,!b.busy,!q.pending,
              b.encoding.isEmpty,b.batchPreparation==nil,q.canRecheck(b) else {throw StudyError("cut setup")}
        let session=b.inkSession,sequence=q.nextBatchSequence,ack=q.acknowledged
        let n=received.count,p=published,r=b.lasso.cutRejections
        let versions=b.versions,before=[b.sheetInk(1),b.sheetInk(2)]
        let recent=b.recentEdits.count,future=b.futureEdits.count
        try start(name)
        guard b.busy,b.batchPreparation != nil,q.nextBatchSequence==sequence,
              [b.sheetInk(1),b.sheetInk(2)]==before,b.versions==versions,
              b.recentEdits.count==recent,b.futureEdits.count==future,published==p else {
            throw StudyError("cut mutated before preparation")
        }
        try await host.wait("cut preparation timeout"){
            !b.busy && b.batchPreparation==nil && b.encoding.isEmpty && b.safeSave==nil && !q.sendingSave
        }
        guard !invalid,q.canRecheck(b),b.inkSession==session,b.paper?.scope==scope else {
            throw StudyError("cut board changed")
        }
        let after=[b.sheetInk(1),b.sheetInk(2)]
        if ["esc","suspend","replace","queue"].contains(name) {
            guard after==before,before==originals,b.versions==versions,
                  b.recentEdits.count==recent,b.futureEdits.count==future,
                  q.nextBatchSequence==sequence,q.acknowledged==ack,
                  received.count==n,published==p,b.lasso.cutRejections==r+1 else {
                throw StudyError("cancelled cut changed state")
            }
            if name=="queue" {
                // The detached board cannot present an alert. The persistent
                // failure, retry command and input lock must still be real.
                guard q.failure != nil,q.retainedFailure,b.saveStatus?.action == .retry,
                      b.saveStatus?.current == .retained,!b.paperArea.isUserInteractionEnabled,
                      b.bar.detail.text=="저장 확인 필요",b.lasso.fragment?.drawing.strokes.count==2 else {
                    throw StudyError("active enqueue failure hidden")
                }
                b.toastWork?.cancel()
            } else {
                guard !q.pending,b.saveStatus==nil,b.toastWork==nil else {throw StudyError("false cut failure")}
                if name=="replace" {
                    guard b.lasso.pages.count==1,b.lasso.pages[2]?.base==originals[1],
                          b.lasso.fragment?.drawing.strokes.count==1 else {throw StudyError("new selection cleared")}
                } else {
                    guard !b.lasso.hasSelection,name != "suspend" || flushes==1 else {
                        throw StudyError("cut cancellation or suspension")
                    }
                }
            }
        } else {
            let undo=name=="undo",posting=name=="normal" || name=="next"
            guard q.failure==nil,!q.pending,b.saveStatus==nil,b.toastWork==nil,
                  b.lasso.cutRejections==r,!b.lasso.hasSelection,
                  q.nextBatchSequence==sequence+1,q.acknowledged==ack+1,received.count==n+1,
                  published==p+(posting ? 1:0),b.recentEdits.count==(undo ? 0:1),
                  b.futureEdits.count==(undo ? 1:0),after==(undo ? originals:[InkStack(),InkStack()]) else {
                throw StudyError("cut acceptance or history")
            }
            for row in received[n].pages {
                let page=row.page
                let decoded=try InkCodec.openPage(row,size:geometry.pages[page])
                guard b.versions[page]==(versions[page] ?? 0)+1,decoded.tags==after[page-1].tags else {
                    throw StudyError("cut version or tags")
                }
                if undo {
                    try InkArchive.verify(originals[page-1].drawing.strokes,decoded.drawing.strokes)
                    guard row.inkBrush != nil,row.strokes.count==1,decoded.drawing.strokes.count==1,
                          row.strokes[0].tool==(page==1 ? Pen.black.rawValue:Pen.red.rawValue) else {
                        throw StudyError("cut inverse")
                    }
                } else {
                    guard row.pencilKit=="",row.strokes.isEmpty,decoded==InkStack() else {throw StudyError("cut clear")}
                }
            }
            b.sharpWork?.cancel()
        }
        return (published-p,received.count-n)
    }
}
#endif

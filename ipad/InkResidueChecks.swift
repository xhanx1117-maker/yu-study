#if SIM_CHECK
import UIKit
import PencilKit

// Run inside the existing two-page simulation. This is an in-memory wire
// peer, not a substitute for the separate browser persistence tests.
@MainActor final class InkResidueChecks:SaveRecheckHost {
    private struct Receipt:Encodable {
        let v=1
        var ok=false,completed=[String](),first="started",reason="started"
        var counts=["forms":0,"rejected":0,"attached":0,"residue":0,"mixed":0,
                    "clear":0,"marks":0,"close":0,"reopen":0]
        func write() throws {
            let file=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
                .appendingPathComponent("cycle13-residue71.json")
            try JSONEncoder().encode(self).write(to:file,options:.atomic)
        }
        mutating func step(_ name:String,_ why:String) {
            completed.append(first)
            first=name;reason=why
        }
    }
    private var receipt=Receipt()
    private var stored:InkPage?
    private var ticket="residue-a",scope=""
    private var size=CGSize.zero
    private var marks=[String:Pick]()
    private var flushes=0
    var activeTicket:String? {ticket}
    weak var presentedViewController:UIViewController?

    static func invalid(_ state:InkStack)->InkStack {
        var broken=state
        broken.tags[state.drawing.strokes.count]=InkTag(group:1)
        return broken
    }

    static func run(_ source:BoardController,pen:InkStack,band:InkStack,hole:InkStack) async throws {
        let test=InkResidueChecks()
        try test.receipt.write()
        test.receipt.first="digest";test.receipt.reason="control"
        do {
            try await test.exercise(source,pen,band,hole)
            var success=test.receipt
            success.step("","")
            success.ok=true
            try success.write()
        } catch {
            test.receipt.ok=false
            try? test.receipt.write()
            throw error
        }
    }

    private func digestControl() throws {
        // Hash fixture only. Do not pass these four bytes to a drawing reader.
        let key=try InkBrush.digest([[3,16000,0]],Data([0,1,254,255]))
        let empty="3c4ade59fe7a8d15d292ad87bc57b386db8b0a2d835eb7f5e06c1a65a91deb70"
        guard key=="7f608f139fbbf5ac438e59351fc6a653e0596fb087cfc3bf869f3e7326fa70fa",
              try InkResidue.digest(key,nil)==empty,try InkResidue.digest(key,[])==empty,
              try InkResidue.digest(key,[[0,7,1]])=="dc500e7a688d33ed47bdff47c4b1cdb2369d78034cad948dc11211c2d4dfb7d6"
        else {throw StudyError("residue digest")}
    }

    private func read(_ row:InkPage,_ original:InkStack) throws ->InkStack {
        let page=try JSONDecoder().decode(InkPage.self,from:JSONEncoder().encode(row))
        guard page.inkBrush?.v==3,page.inkStack==(original.rows ?? []),
              page.strokes.isEmpty,InkCodec.verifiedPayload(page) else {throw StudyError("residue wire")}
        let value=try InkCodec.openPage(page,size:size,legacy:CGAffineTransform(translationX:15,y:20))
        try InkArchive.verify(original.drawing.strokes,value.drawing.strokes)
        try InkArchive.requireMasks(original.drawing.strokes,value.drawing.strokes)
        guard value.tags==original.tags,InkCodec.project(value,size:size).lines.isEmpty
        else {throw StudyError("residue projection")}
        return value
    }

    private func native(_ state:InkStack) throws ->InkPage {
        do {
            _=try InkCodec.storagePage(state,page:1,size:size)
            throw StudyError("portable guard bypass")
        } catch InkSaveFailure.projection {}
        let row=try InkCodec.verifiedPage(state,page:1,size:size)
        let value=try read(row,state)
        let repeated=try InkCodec.verifiedPage(value,page:1,size:size)
        _=try read(repeated,state)
        receipt.counts["forms",default:0]+=1
        return row
    }

    private func reject(_ page:InkPage) throws {
        do {
            _=try InkCodec.openPage(page,size:size)
            throw StudyError("opened damaged residue")
        } catch is InkArchive.Fault {}
        if page.inkBrush?.v==3 && page.strokes.isEmpty {
            guard InkCodec.displayOnly(page,size:size,legacy:.identity).strokes.isEmpty
            else {throw StudyError("unverified display")}
        }
        receipt.counts["rejected",default:0]+=1
    }

    private func controls(_ pen:InkStack,_ row:InkPage,_ normal:InkStack) throws {
        guard let text=row.pencilKit,let pk=Data(base64Encoded:text),let rows=row.inkBrush?.rows,
              let original=pen.drawing.strokes.first?.mask,let shape=InkMaskAlignment(original),
              shape.aligned(original,exact:true) != nil,
              shape.aligned(original.reversing(),exact:false)==nil
        else {throw StudyError("residue control source")}
        // Exercise a genuine native reader with the attachment even if this
        // OS did not round the integer rectangle in the unassisted write.
        let mask=try InkMaskEnvelope(entries:[.init(index:0,shape:shape)])
            .encoded(pk,rows:rows,remaining:48*1024*1024)
        let hex=try InkBrush.maskDigest(rows,pk:pk,mask:mask)
        var paired=row
        paired.inkMask=mask.base64EncodedString()
        paired.inkBrush=InkBrush(v:3,sha256:try InkResidue.digest(hex,row.inkStack),rows:rows)
        _=try read(paired,pen)
        receipt.counts["attached"]=1
        var bad=paired
        bad.inkMask=nil
        try reject(bad)
        var corrupt=mask
        corrupt[corrupt.count-1] ^= 1
        bad.inkMask=corrupt.base64EncodedString()
        let rehashed=try InkBrush.maskDigest(rows,pk:pk,mask:corrupt)
        bad.inkBrush=InkBrush(v:3,sha256:try InkResidue.digest(rehashed,row.inkStack),rows:rows)
        try reject(bad) // even a new outer digest cannot replace the inner seal
        bad=paired;bad.inkBrush=InkBrush(v:2,sha256:hex,rows:rows)
        try reject(bad)
        bad=row;bad.inkMask=nil;bad.inkBrush=InkBrush(v:1,sha256:try InkBrush.digest(rows,pk),rows:rows)
        try reject(bad)
        bad=row;bad.inkStack=[[0,3,1]]
        try reject(bad)
        bad=row;bad.projection=nil
        try reject(bad)
        bad=row;bad.inkBrush=InkBrush(v:3,sha256:String(repeating:"0",count:64),rows:rows)
        try reject(bad)
        let visible=try InkCodec.storagePage(normal,page:1,size:size)
        let extra=InkPage(page:1,strokes:visible.strokes,pencilKit:text,projection:2,inkStack:row.inkStack,
                          inkBrush:row.inkBrush,inkMask:row.inkMask)
        try reject(extra)
        guard !InkCodec.verifiedPayload(extra) else {throw StudyError("accepted v3 lines")}
        // Authentic PK bytes and a matching digest are insufficient without
        // a native mask and a genuinely empty reprojection.
        for masked in [false,true] {
            var s=InkCodec.stroke([CGPoint(x:40,y:50),CGPoint(x:180,y:50)],pen:.black,width:3)
            if masked {s.mask=UIBezierPath(rect:CGRect(x:50,y:48,width:110,height:4))}
            let state=InkStack(PKDrawing(strokes:[s]))
            let data=state.drawing.dataRepresentation()
            let (brush,_)=try InkBrush.bind(state,parts:[0],bytes:data)
            let fake=InkBrush(v:3,sha256:try InkResidue.digest(brush.sha256,[]),rows:brush.rows)
            try reject(InkPage(page:1,strokes:[],pencilKit:data.base64EncodedString(),
                               projection:2,inkStack:[],inkBrush:fake))
        }
        guard receipt.counts["rejected"]==10 else {throw StudyError("residue controls")}
    }

    // Persist the wire form only. The next ticket must decode this row and
    // cannot see the previous board's in-memory drawing.
    func call(_ id:String,_ operation:String,_ payload:[String:Any]) async throws ->String {
        guard id==ticket,payload["scope"] as? String==scope else {throw StudyError("residue owner")}
        switch operation {
        case "flush":flushes+=1
        case "mark":
            guard payload["n"] as? Int==1,let mark=payload["mark"] as? [String:Any],
                  mark["choice"] as? Int==2 else {throw StudyError("residue answer")}
            marks["1"]=Pick(choice:2)
            receipt.counts["marks",default:0]+=1
        case "ink":
            let data=try JSONSerialization.data(withJSONObject:payload)
            var row=try JSONDecoder().decode(InkPage.self,from:data)
            guard row.page==1,row.projection==nil || row.projection==2 else {throw StudyError("residue page")}
            row.projection=2
            guard InkCodec.verifiedPayload(row) else {throw StudyError("residue payload")}
            let value=try InkCodec.openPage(row,size:size)
            let label:String
            if row.inkBrush?.v==3,value.drawing.strokes.count==1 {label="residue"}
            else if row.strokes.count==1,row.inkBrush?.rows.map({$0[2]})==[1,0],
                    value.drawing.strokes.count==2 {label="mixed"}
            else if row.pencilKit=="",value.drawing.strokes.isEmpty {label="clear"}
            else {throw StudyError("residue unexpected send")}
            receipt.counts[label,default:0]+=1
            stored=row
        default:throw StudyError("residue operation")
        }
        return "ok"
    }

    private func board(_ paper:Paper,_ geometry:PaperGeometry)->BoardController {
        let b=BoardController(connection:BoardConnection(ticket,self))
        presentedViewController=b
        b.layoutBusy=true;b.entry = .rendering;b.paper=paper;b.geometry=geometry
        b.onExit={_,_ in};b.bar.owner=b
        return b
    }

    private func exercise(_ source:BoardController,_ pen:InkStack,_ band:InkStack,_ hole:InkStack) async throws {
        try digestControl()
        receipt.step("native","fixture")
        guard var paper=source.paper,let geometry=source.geometry,geometry.pages.count>1 else {
            throw StudyError("residue geometry")
        }
        size=geometry.pages[1];scope=paper.scope
        paper.locked=false;paper.graded=false;paper.marks=[:];paper.pages=[]
        let good=source.sheetInk(1)
        var s=InkCodec.stroke([CGPoint(x:30,y:60),CGPoint(x:90,y:60),CGPoint(x:155,y:60),
                               CGPoint(x:155,y:110)],pen:.yellow,width:16)
        let tip=UIBezierPath()
        tip.move(to:CGPoint(x:52.33,y:62.13))
        tip.addLine(to:CGPoint(x:56.38,y:63.89))
        tip.addLine(to:CGPoint(x:54.62,y:64.11))
        tip.close()
        s.mask=tip
        let diagonal=InkStack(PKDrawing(strokes:[s]),rows:[[0,7,1]])
        receipt.reason="pen"
        let row=try native(pen)
        receipt.reason="band"
        _=try native(band)
        receipt.reason="hole"
        _=try native(hole)
        receipt.reason="diagonal"
        let first=try native(diagonal)
        receipt.step("reject","binding")
        try controls(pen,row,good)
        receipt.step("support","preservation")
        let loaded=try read(first,diagonal)
        let kept=try InkCodec.recoveryPages([first],keeping:[],snapshots:[(1,loaded,size)])
        guard let original=kept.first,original.pencilKit==first.pencilKit,original.inkMask==first.inkMask,
              original.inkBrush==first.inkBrush,original.inkStack==first.inkStack else {throw StudyError("residue source")}
        let updated=try InkCodec.recoveryPages([row],keeping:[],snapshots:[(1,diagonal,size)])
        guard let edited=updated.first else {throw StudyError("residue export")}
        _=try read(edited,diagonal)
        receipt.step("single","started")
        try receipt.write()
        receipt.reason="queue"
        let b=board(paper,geometry)
        defer {b.toastWork?.cancel()}
        b.answer(1,2,blue:false)
        try await b.flush(scope)
        guard b.commitInk([1:diagonal],fromCanvas:true) else {throw StudyError("residue edit")}
        try await b.flush(scope)
        guard b.connection.failure==nil,!b.connection.pending,let live=stored,b.paper?[1].choice==2
        else {throw StudyError("residue single")}
        _=try read(live,diagonal)
        receipt.step("reverse","unsent")
        guard b.commitInk([1:Self.invalid(band)]) else {throw StudyError("residue invalid edit")}
        await b.encoding[1]?.value
        guard let edit=b.connection.failedEdit,b.reversalTarget(edit)?.state==diagonal,
              !b.connection.reverseConversion(edit,restoring:nil),
              !b.connection.reverseConversion(edit,restoring:["scope":scope,"page":1,
                  "pencilKit":live.pencilKit ?? "","strokes":[[String:Any]]()]),
              receipt.counts["residue"]==1 else {throw StudyError("residue failed edit")}
        b.retrySave(reversing:edit)
        await b.acting?.value
        guard !b.connection.pending,b.connection.failure==nil,b.sheetInk(1)==diagonal,
              receipt.counts["residue"]==2,let restored=stored else {throw StudyError("residue undo failure")}
        _=try read(restored,diagonal)
        receipt.step("close","flush")
        let before=flushes
        b.close()
        await b.acting?.value
        guard b.entry == .leaving,b.onExit==nil,flushes==before+1,!b.connection.pending,
              b.connection.failure==nil,b.paper?[1].choice==2 else {throw StudyError("residue close")}
        receipt.counts["close"]=1
        receipt.step("reopen","ticket")
        ticket="residue-b"
        paper.pages=[restored];paper.marks=marks
        let next=try JSONDecoder().decode(Paper.self,from:JSONEncoder().encode(paper))
        let second=board(next,geometry)
        defer {second.toastWork?.cancel()}
        guard let entry=next.pages.first,second.inkSession != b.inkSession,next[1].choice==2
        else {throw StudyError("residue new ticket")}
        let ink=try read(entry,diagonal)
        second.drawings[1]=ink.drawing;second.inkTags[1]=ink.tags
        receipt.counts["reopen"]=1
        receipt.step("edit","history")
        let mixed=InkStack.assembled(good.entries()+ink.entries())
        guard second.commitInk([1:mixed],fromCanvas:true) else {throw StudyError("residue append")}
        try await second.flush(scope)
        second.travel(redo:false)
        try await second.flush(scope)
        guard second.sheetInk(1)==ink,let undo=stored else {throw StudyError("residue undo")}
        _=try read(undo,ink)
        second.travel(redo:true)
        try await second.flush(scope)
        guard second.sheetInk(1)==mixed,receipt.counts["mixed"]==2,let written=stored
        else {throw StudyError("residue redo")}
        let afterRedo=try InkCodec.openPage(written,size:size)
        guard afterRedo.rows==mixed.rows else {throw StudyError("residue mixed tags")}
        try InkArchive.verify(mixed.drawing.strokes,afterRedo.drawing.strokes)
        let remaining=InkStack.assembled(Array(afterRedo.entries().dropFirst()))
        guard second.commitInk([1:remaining],fromCanvas:true) else {throw StudyError("residue re-erase")}
        try await second.flush(scope)
        guard let last=stored,receipt.counts["residue"]==4 else {throw StudyError("residue repeated write")}
        _=try read(last,diagonal)
        receipt.step("clear","deletion")
        guard second.commitInk([1:InkStack()],fromCanvas:true) else {throw StudyError("residue clear")}
        try await second.flush(scope)
        guard receipt.counts["clear"]==1,receipt.counts["marks"]==1,stored?.pencilKit=="",
              second.paper?[1].choice==2,second.connection.failure==nil,!second.connection.pending
        else {throw StudyError("residue clear confirmation")}
    }
}
#endif

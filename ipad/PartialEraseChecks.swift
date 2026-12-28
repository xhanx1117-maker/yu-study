#if SIM_CHECK
import UIKit
import PencilKit

// Synthetic gesture footprints. These do not simulate PKCanvasView callbacks
// or speak for the separate bitmap eraser UI test. No test switches in the
// codec: observe the first production read before an alternate can replace it.
enum PartialEraseChecks {
    private final class Round:Encodable {
        var first="unreached",stage="setup",repair="unused",attempted=false,recovered=false,ok=false
        var source=[[Int]](),raw=[[Int]](),bound=[[Int]](),parts=[Int]()
        var index:Int?,baseline=[String]()
        var localDelta:Double=0,setterDelta:Double=0
        var probe68=[String:[String:Double]]()
        var steps69=[String]()
    }
    private final class Trial:Encodable {
        var rounds=[Round](),saved=0
        var error:String?
    }
    private struct Receipt:Encodable {
        let v=1,synthetic=true
        var cases=[String:Trial](),controls=[String:Bool](),ok=false
        var controls68=[String:Bool]()
        var controls69=[String:Bool]()
        var support69=[String:Bool]()
        var wire70=[String:Bool]()
        var failure:String?
        func write() throws {
            let url=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
                .appendingPathComponent("cycle12-erase67.json")
            try JSONEncoder().encode(self).write(to:url,options:.atomic)
        }
    }
    private static let key="study.sim.erase67"
    private static var current:Round? {Thread.current.threadDictionary[key] as? Round}
    static func observeRaw(_ strokes:[PKStroke]) {
        if let item=current,item.raw.isEmpty {item.raw=MaskObservation.shapes(strokes)}
    }
    static func firstRejection(_ observation:MaskObservation?) {
        guard let item=current,let observation else {return}
        item.first=observation.at+"."+(observation.comparison ?? "mask")
        item.index=observation.index
        item.baseline=observation.checks
        item.bound=observation.bound ?? []
        item.attempted=true
    }
    static func phase(_ step:String) {current?.repair=step}
    static func recovered() {current?.recovered=true;phase("matched")}
    static func envelopeStep(_ name:String) {current?.steps69.append(name)}
    // Maximum absolute component in stroke-local coordinates after matching
    // rings. -1 is an inconclusive correspondence, never zero displacement.
    static func measure(_ i:Int,_ stage:String,_ target:[CGPoint],_ value:[CGPoint]?) {
        guard let row=current else {return}
        var maximum:Double = -1
        if let value,value.count==target.count {
            maximum=0
            for (p,q) in zip(target,value) {
                maximum=max(maximum,Double(abs(p.x-q.x)),Double(abs(p.y-q.y)))
            }
        }
        row.probe68[String(i),default:[:]][stage]=maximum
        if stage=="initial" {row.localDelta=max(row.localDelta,maximum)}
        if stage=="restoredRaw" {row.setterDelta=max(row.setterDelta,maximum)}
    }
    static func measureRestored(_ envelope:InkMaskEnvelope,_ stage:String,_ strokes:[PKStroke]) {
        guard current != nil else {return}
        for entry in envelope.entries {
            let values=strokes[entry.index].mask.flatMap{entry.shape.aligned($0,exact:true)}
            measure(entry.index,stage,entry.shape.points,values)
        }
    }

    private static let size=CGSize(width:600,height:800)
    private static func zigzag(_ pen:Pen,_ y:CGFloat)->PKStroke {
        var points=[CGPoint]()
        for i in 0...100 {
            let t=abs(CGFloat(i%20)-10)
            points.append(CGPoint(x:80+CGFloat(i)*4,y:y+3*t))
        }
        let pressure=pen == .red ? PKInk(.pen,color:pen.color):nil
        return InkCodec.stroke(points,pen:pen,width:pen == .red ? 2.85:1.7,ink:pressure)
    }

    // Cross the ink in paper space. A ruler marker has its own local frame,
    // so subtracting the screen-space cut directly would leave its mask intact.
    private static func erased(_ s:PKStroke,_ x:CGFloat,half:Int=0) throws ->PKStroke {
        let sweep=CGMutablePath()
        sweep.move(to:CGPoint(x:x-15.73,y:80))
        sweep.addCurve(to:CGPoint(x:x+12.69,y:390),control1:CGPoint(x:x+48.17,y:164),
                       control2:CGPoint(x:x-46.31,y:295))
        let eraser=sweep.copy(strokingWithWidth:18,lineCap:.round,lineJoin:.round,miterLimit:2)
        var inverse=s.transform.inverted()
        guard let gap=eraser.copy(using:&inverse) else {throw StudyError("eraser frame")}
        let area=s.mask?.cgPath ?? CGPath(rect:CGRect(x:50,y:110,width:460,height:250),transform:nil)
        var kept=area.subtracting(gap,using:.winding)
        if half != 0 {
            // Two independent PKStroke fragments of the same pen trajectory.
            let side=CGRect(x:half<0 ? 0:x,y:0,width:half<0 ? x:600-x,height:800)
            kept=kept.intersection(CGPath(rect:side,transform:nil),using:.winding)
        }
        var result=s
        result.mask=UIBezierPath(cgPath:kept)
        guard let mask=result.mask,!mask.cgPath.isEmpty else {throw StudyError("erased all ink")}
        return result
    }

    private static func fixture(_ name:String,_ previous:InkStack?) throws ->InkStack {
        let black=zigzag(.black,150)
        var strokes=[PKStroke]()
        switch name {
        case "black":strokes=[try erased(black,220)]
        case "colour":strokes=try [zigzag(.red,190),zigzag(.sky,240)].map{try erased($0,220)}
        case "marker":
            for y:CGFloat in [160,225,290] {
                let path=[CGPoint(x:80,y:y),CGPoint(x:480,y:y)]
                let stroke=InkCodec.stroke(path,pen:.yellow,width:y==225 ? 5.3/0.21:3.3/0.21)
                guard stroke.mask != nil else {throw StudyError("missing marker outline")}
                strokes.append(try erased(stroke,220))
            }
        case "fragments":
            strokes=try [-1,1].map{try erased(black,220,half:$0)}
        case "redraw":
            guard let previous,previous.drawing.strokes.count==1 else {throw StudyError("no reopened ink")}
            strokes=previous.drawing.strokes
            strokes.append(zigzag(.black,205))
            strokes=try strokes.map{try erased($0,355)}
        default:throw StudyError("unknown erase case")
        }
        let rows=strokes.indices.map{[$0,7,$0==0 ? -1:1]}
        return InkStack(PKDrawing(strokes:strokes),rows:rows)
    }

    private static func roundTrip(_ initial:InkStack,_ input:InkStack,_ row:Round,
                                  _ minimum:[Int]) throws ->InkStack {
        let local=Thread.current.threadDictionary
        guard local[key]==nil else {throw StudyError("nested erase observation")}
        let item=MaskObservation("erase67")
        let page:InkPage
        row.stage="store"
        do {
            local[key]=row
            defer {
                local.removeObject(forKey:key)
                row.source=item.source ?? []
                row.parts=item.parts ?? []
                if !row.attempted {
                    row.bound=item.bound ?? []
                    row.baseline=item.checks
                    row.index=item.index
                }
            }
            page=try item.run {try InkCodec.storagePage(input,page:4,size:size)}
            if !row.attempted {row.first="pass"}
        } catch {
            if !row.attempted {row.first=item.at+"."+(item.fault ?? "failure")}
            throw error
        }
        row.stage="open"
        let wire=try JSONEncoder().encode(page)
        let received=try JSONDecoder().decode(InkPage.self,from:wire)
        guard received.inkBrush==page.inkBrush,received.pencilKit==page.pencilKit,
              received.inkMask==page.inkMask,received.inkStack==page.inkStack,received.page==4,
              let value=received.pencilKit,let data=Data(base64Encoded:value),
              !InkMaskEnvelope.recognizes(data),(received.inkMask != nil)==row.attempted,
              received.inkBrush?.v==(row.attempted ? 2:1) else {throw StudyError("erase wire")}
        let opened=try InkCodec.openPage(received,size:size)
        row.stage="mask"
        let strokes=opened.drawing.strokes
        try InkArchive.verify(input.drawing.strokes,strokes)
        try InkArchive.verify(initial.drawing.strokes,strokes)
        if row.attempted {
            guard row.steps69==["raw","regenerated","bound","raw","regenerated","bound","open"],
                  !row.probe68.isEmpty else {throw StudyError("incomplete envelope verification")}
            for key in Array(row.probe68.keys) {
                guard let i=Int(key),strokes.indices.contains(i),
                      let root=initial.drawing.strokes[i].mask,let shape=InkMaskAlignment(root),
                      shape.matches(strokes[i]),
                      row.probe68[key]?["restoredRaw"]==0,row.probe68[key]?["regenerated"]==0,
                      row.probe68[key]?["finalBound"]==0 else {throw StudyError("reopened mask drift")}
                row.probe68[key]?["wireOpen"]=0
            }
        }
        row.steps69.append("wire")
        row.stage="parts"
        guard row.parts.count==minimum.count,zip(row.parts,minimum).allSatisfy({$0.0 >= $0.1}),
              let brush=page.inkBrush,!row.raw.isEmpty,row.raw.count==strokes.count,
              row.bound.count==strokes.count,strokes.allSatisfy({$0.mask != nil}),
              opened.rows==initial.rows,brush.rows.map({$0[2]})==row.parts,
              InkCodec.project(opened,size:size).parts==row.parts,
              InkCodec.project(initial,size:size).parts==row.parts,
              row.parts.reduce(0,+)==page.strokes.count,
              !row.attempted || row.recovered else {throw StudyError("erase round trip")}
        row.stage="done"
        row.ok=true
        return opened
    }

    private static func controls() throws ->[String:Bool] {
        func rejects(_ s:[PKStroke],_ t:[PKStroke])->Bool {
            do {try InkArchive.verify(s,t);return false}
            catch is InkArchive.Fault {return true}
            catch {return false}
        }
        let pen=zigzag(.black,150),cut=try erased(pen,220)
        let shifted=try erased(pen,220.35)
        var filled=pen,hole=pen,shard=pen
        let outer=CGRect(x:60,y:110,width:450,height:160)
        let opening=CGPath(ellipseIn:CGRect(x:260,y:150,width:10,height:12),transform:nil)
        let full=CGPath(rect:outer,transform:nil)
        let inside=full.subtracting(opening,using:.winding)
        filled.mask=UIBezierPath(cgPath:full)
        hole.mask=UIBezierPath(cgPath:inside)
        let rest=UIBezierPath(cgPath:inside)
        rest.append(UIBezierPath(rect:CGRect(x:264,y:155,width:0.35,height:0.25)))
        shard.mask=rest
        let probe=CGPoint(x:264.15,y:155.12)
        guard filled.mask?.contains(probe)==true,hole.mask?.contains(probe)==false,
              shard.mask?.contains(probe)==true else {throw StudyError("missing control island")}
        let wide=InkCodec.stroke(pen.path.map{$0.location},pen:.black,width:4)
        var other=cut
        other.ink=PKInk(.pen,color:Pen.black.color)
        return ["missing":rejects([cut],[pen]),"bridge":rejects([cut],[filled]),
                "shift":rejects([cut],[shifted]),"hole":rejects([hole],[filled]),
                "island":rejects([shard],[hole]),"count":rejects([cut,cut],[cut]),
                "width":rejects([pen],[wide]),"tool":rejects([cut],[other])]
    }
    private static func alignmentControls() throws ->[String:Bool] {
        let a=[CGPoint(x:80,y:100),CGPoint(x:170,y:100),CGPoint(x:165,y:220),CGPoint(x:80,y:220)]
        let b=[CGPoint(x:230,y:100),CGPoint(x:410,y:100),CGPoint(x:410,y:220),CGPoint(x:230,y:220)]
        func outline(_ rings:[[CGPoint]])->UIBezierPath {
            let path=UIBezierPath()
            for ring in rings {
                path.move(to:ring[0])
                for p in ring.dropFirst() {path.addLine(to:p)}
                path.close()
            }
            return path
        }
        let mask=outline([a,b])
        guard let shape=InkMaskAlignment(mask) else {throw StudyError("no control shape")}
        var corner=a
        corner[2].x+=0.02
        let rotated=Array(a.dropFirst())+[a[0]]
        let delta=outline([a,b])
        delta.apply(CGAffineTransform(translationX:0.02,y:0))
        var s=zigzag(.black,150)
        s.mask=mask
        var moved=s
        moved.mask=delta
        var refused=false
        do {try InkArchive.verify([s],[moved])}
        catch InkArchive.Fault.mask {refused=true}
        let curve=UIBezierPath()
        curve.move(to:a[0]);curve.addCurve(to:a[1],controlPoint1:a[2],controlPoint2:a[3]);curve.close()
        let changed=UIBezierPath()
        changed.move(to:a[0]);changed.addCurve(to:a[1],controlPoint1:corner[2],controlPoint2:a[3]);changed.close()
        guard let bezier=InkMaskAlignment(curve) else {throw StudyError("no control curve")}
        return ["rotation":shape.aligned(outline([b,rotated]),exact:true)==shape.points,
                "reverse":shape.aligned(outline([Array(a.reversed()),b]),exact:true)==nil,
                "corner":shape.aligned(outline([corner,b]),exact:true)==nil,
                "translation":refused && shape.aligned(delta,exact:true)==nil,
                "control":bezier.aligned(curve,exact:true)==bezier.points &&
                    bezier.aligned(changed,exact:true)==nil,
                "ambiguous":shape.aligned(outline([a,a]),exact:false)==nil]
    }
    private static func envelopeControls(_ checks:inout [String:Bool]) throws ->[String:Bool] {
        let black=try fixture("black",nil),marker=try fixture("marker",nil)
        var results=[String:Bool]()
        var sample:InkPage?
        for reverse in [false,true] {
            let states=reverse ? [marker,black]:[black,marker]
            var pages=[InkPage](),remaining=16*1024*1024
            for (i,state) in states.enumerated() {
                let page=try InkCodec.batchPage(state,page:i+1,size:size,reverse:reverse,remaining:remaining)
                remaining-=page.pencilKit?.utf8.count ?? 0
                remaining-=page.inkMask?.utf8.count ?? 0
                pages.append(page)
            }
            let wire=try JSONEncoder().encode(pages)
            let received=try JSONDecoder().decode([InkPage].self,from:wire)
            guard received.count==2,wire.count<=16*1024*1024 else {throw StudyError("erase pair")}
            for (i,page) in received.enumerated() {
                let opened=try InkCodec.openPage(page,size:size)
                guard page.page==i+1,page.pencilKit==pages[i].pencilKit,page.inkBrush==pages[i].inkBrush,
                      page.inkMask==pages[i].inkMask,(page.inkMask != nil)==(page.inkBrush?.v==2),
                      opened.rows==states[i].rows else {throw StudyError("erase pair mismatch")}
                try InkArchive.verify(states[i].drawing.strokes,opened.drawing.strokes)
            }
            if !reverse {sample=received[0]}
            results[reverse ? "inverse":"forward"]=true
        }
        guard let page=sample,let ink=page.pencilKit,let data=Data(base64Encoded:ink),
              !InkMaskEnvelope.recognizes(data),let brush=page.inkBrush,brush.v==2,
              let text=page.inkMask,let mask=Data(base64Encoded:text),InkMaskEnvelope.recognizes(mask),
              let source=black.drawing.strokes.first,let original=source.mask else {
            throw StudyError("no real envelope readback")
        }
        // A v1-only client sees a real PK and the three brush keys, but
        // drops the unknown page field. Never pass an attachment to PK.
        let raw=try PKDrawing(data:data)
        let standard=raw.strokes.count==black.drawing.strokes.count && !raw.strokes.isEmpty
        checks["standardPK"]=standard
        let refused:Bool
        do {
            _=try brush.opening(data,segments:page.strokes.count)
            refused=false
        } catch InkArchive.Fault.brush {refused=true}
        checks["legacyEditRejected"]=refused
        results["legacyReject"]=standard && refused
        let plain=InkStack(PKDrawing(strokes:[zigzag(.black,170)]))
        let plainPage=try InkCodec.storagePage(plain,page:1,size:size)
        guard let base=plainPage.pencilKit,let regular=Data(base64Encoded:base),
              !InkMaskEnvelope.recognizes(regular),plainPage.inkBrush?.v==1,plainPage.inkMask==nil
              else {throw StudyError("ordinary PK changed")}
        try InkArchive.verify(plain.drawing.strokes,InkCodec.openPage(plainPage,size:size).drawing.strokes)
        results["ordinary"]=true
        let support=try InkCodec.recoveryPage(black,page:1,size:size)
        let copy=try JSONDecoder().decode(InkPage.self,from:JSONEncoder().encode(support))
        let restored=try InkCodec.openPage(copy,size:size)
        guard let shape=InkMaskAlignment(original),let first=restored.drawing.strokes.first else {
            throw StudyError("no export mask")
        }
        results["recovery"]=shape.matches(first) && restored.rows==black.rows &&
            copy.inkBrush?.v==2 && copy.inkMask != nil && copy.inkMask==support.inkMask
        func rejects(_ bytes:Data?,_ binding:InkBrush?,pk:Data) throws ->Bool {
            let bad=InkPage(page:page.page,strokes:page.strokes,pencilKit:pk.base64EncodedString(),
                            projection:2,inkStack:page.inkStack,inkBrush:binding,
                            inkMask:bytes?.base64EncodedString())
            do {_=try InkCodec.openPage(bad,size:size);return false}
            catch is InkArchive.Fault {return true}
        }
        func rebound(_ bytes:Data,pk:Data) throws ->InkBrush {
            InkBrush(v:2,sha256:try InkBrush.maskDigest(brush.rows,pk:pk,mask:bytes),rows:brush.rows)
        }
        func sealed(_ body:Data) throws ->Data {
            var bytes=body
            let seal=try InkMaskEnvelope.seal(body,pk:data,rows:brush.rows)
            bytes.append(contentsOf:seal.utf8)
            return bytes
        }
        let body=Data(mask.dropLast(64))
        guard body.count>24 else {throw StudyError("short envelope")}
        // Byte-level fixtures only. Neither buffer is an input to PencilKit.
        let vector=try InkBrush.maskDigest([[1,1700,2]],pk:Data([0,1,254,255]),mask:Data([1,2,3,255,0]))
        checks["vector"]=vector=="cfc71f63f8fccc50673f7c502120cd2064a5b36f3f3e9bb487c6ce493afe42b6"
        var combined=Data(body.prefix(24))
        combined.append(data)
        combined.append(body.dropFirst(24))
        let oldSeal=try InkBrush.digest(brush.rows,combined)
        checks["seal"]=mask.suffix(64).elementsEqual(oldSeal.utf8)
        combined.append(contentsOf:oldSeal.utf8)
        checks["legacyGuard"]=InkMaskEnvelope.recognizes(combined)
        checks["noMask"]=try rejects(nil,brush,pk:data)
        let v1=InkBrush(v:1,sha256:try InkBrush.digest(brush.rows,data),rows:brush.rows)
        checks["v1Mask"]=try rejects(mask,v1,pk:data)
        checks["pkSwap"]=try rejects(mask,rebound(mask,pk:regular),pk:regular)
        var version=body
        version[11]=2
        var over=body
        over[12]=0xff
        var tail=body
        tail.append(0)
        let short=Data(body.dropLast())
        results["noBrush"]=try rejects(mask,nil,pk:data)
        let badDigest=InkBrush(v:2,sha256:v1.sha256,rows:brush.rows)
        results["digest"]=try rejects(short,brush,pk:data) && rejects(mask,badDigest,pk:data)
        for (name,b) in [("version",version),("length",over),("truncated",short),("tail",tail)] {
            let bytes=try sealed(b)
            results[name]=try rejects(bytes,rebound(bytes,pk:data),pk:data)
        }
        // Wrong geometry with *both* digests rebuilt must fail against the
        // actual native mask, even inside the scratch matching radius.
        let shifted=UIBezierPath(cgPath:original.cgPath)
        shifted.apply(CGAffineTransform(translationX:0.02,y:0))
        guard let wrong=InkMaskAlignment(shifted) else {throw StudyError("no shifted control")}
        let native=data
        let wrongShape=InkMaskEnvelope(entries:[.init(index:0,shape:wrong)])
        let wrongIndex=InkMaskEnvelope(entries:[.init(index:1,shape:shape)])
        for (name,wrapper) in [("shift",wrongShape),("index",wrongIndex)] {
            let bytes=try wrapper.encoded(native,rows:brush.rows,remaining:16*1024*1024)
            results[name]=try rejects(bytes,rebound(bytes,pk:native),pk:native)
        }
        do {
            _=try wrongShape.encoded(native,rows:brush.rows,remaining:4*((native.count+2)/3))
            results["limit"]=false
        } catch InkSaveFailure.limit {results["limit"]=true}
        return results
    }
    // Isolated fault at the final check, after real PK recovery and binding.
    // Only this synchronous mixed export test can install the fault.
    private static let supportKey="study.sim.erase69.support"
    private final class SupportProbe {
        var rejected=0
        var original:Data?
    }
    private static var support:SupportProbe? {
        Thread.current.threadDictionary[supportKey] as? SupportProbe
    }
    static func observeSupportSource(_ data:Data) {support?.original=data}
    static func checkSupportBoundary() throws {
        guard let probe=support else {return}
        probe.rejected+=1
        throw InkArchive.Fault.mask
    }

    private static func mixedSupport() throws ->[String:Bool] {
        let input=try fixture("black",nil)
        let other=InkStack(PKDrawing(strokes:[zigzag(.sky,185)]),rows:[[0,9,1]])
        let kept=InkStack(PKDrawing(strokes:[zigzag(.red,245)]))
        let protected=try InkCodec.storagePage(kept,page:3,size:size)
        let old=InkPage(page:1,strokes:[],pencilKit:"")
        let source=Paper(scope:"support",hash:String(repeating:"a",count:64),title:"SIM",subtitle:"",
                         bytes:1,sourceCount:3,position:0,startPage:1,focus:0,topic:false,single:false,
                         sizes:[4],targets:[],pages:[old,protected],frames:[],marks:["1":Pick(choice:2)],
                         locked:false,graded:false,minutes:7,manual:[],recordedWrong:0)
        let local=Thread.current.threadDictionary
        guard local[supportKey]==nil,current==nil else {throw StudyError("nested export check")}
        let probe=SupportProbe()
        local[supportKey]=probe
        defer {local.removeObject(forKey:supportKey)}
        let saveRejected:Bool
        do {
            _=try InkCodec.storagePage(input,page:1,size:size)
            throw StudyError("rejected support ink was writable")
        } catch InkSaveFailure.restore {
            saveRejected=probe.rejected==1
            guard saveRejected else {throw StudyError("missed save rejection")}
        }
        var copy=source
        copy.pages=try InkCodec.recoveryPages(source.pages,keeping:[3],
            snapshots:[(1,input,size),(2,other,size),(3,InkStack(),size)])
        let encoder=JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        let exported=try JSONDecoder().decode(Paper.self,from:encoder.encode(copy))
        guard let original=probe.original,
              exported.pages.map(\.page)==[1,3,2],
              let pk=exported.pages[0].pencilKit,let data=Data(base64Encoded:pk),
              !InkMaskEnvelope.recognizes(data),
              try PKDrawing(data:data).strokes.count==input.drawing.strokes.count else {
            throw StudyError("support-only source not preserved")
        }
        let first=exported.pages[0],normal=exported.pages[2]
        let reopened=try InkCodec.openPage(normal,size:size)
        try InkArchive.verify(other.drawing.strokes,reopened.drawing.strokes)
        let lines=InkCodec.project(input,size:size).lines
        let visible=try encoder.encode(lines)
        let preserved=try encoder.encode(protected)
        return ["injected":probe.rejected==2,"saveRejected":saveRejected,"original":data==original,
                "unbound":first.inkBrush==nil && first.inkMask==nil && first.inkStack==input.rows && first.projection==2,
                "segments":try encoder.encode(first.strokes)==visible && !lines.isEmpty,
                "other":normal.inkBrush != nil && reopened.rows==other.rows,
                "protected":try encoder.encode(exported.pages[1])==preserved,
                "answer":exported.marks==source.marks && exported.minutes==source.minutes]
    }

    static func run() throws {
        var receipt=Receipt(),first:Error?,black:InkStack?
        try receipt.write()
        for name in ["black","colour","marker","fragments","redraw"] {
            let trial=Trial()
            receipt.cases[name]=trial
            do {
                let seed=try fixture(name,black)
                let minimum:[Int]
                switch name {
                case "fragments":minimum=[1,1]
                case "redraw":minimum=[3,2]
                default:minimum=Array(repeating:2,count:seed.drawing.strokes.count)
                }
                var state=seed
                for pass in 1...3 {
                    let row=Round()
                    trial.rounds.append(row)
                    state=try roundTrip(seed,state,row,minimum)
                    if name=="black",pass==1 {black=state}
                    trial.saved+=1
                }
            } catch {
                let stage=trial.rounds.last?.stage ?? "fixture"
                trial.error=stage
                if first==nil {first=error;receipt.failure=name+"."+stage}
            }
            try receipt.write()
        }
        do {
            receipt.controls=try controls()
            guard receipt.controls.count==8,receipt.controls.values.allSatisfy({$0}) else {
                throw StudyError("erase damage accepted")
            }
        } catch {
            if first==nil {first=error;receipt.failure="controls"}
        }
        do {
            receipt.controls68=try alignmentControls()
            guard receipt.controls68.count==6,receipt.controls68.values.allSatisfy({$0}) else {
                throw StudyError("erase alignment control")
            }
        } catch {
            if first==nil {first=error;receipt.failure="controls68"}
        }
        do {
            let results=try envelopeControls(&receipt.wire70)
            receipt.controls69=results
            guard receipt.controls69.count==14,receipt.controls69.values.allSatisfy({$0}) else {
                throw StudyError("envelope control")
            }
        } catch {
            if first==nil {first=error;receipt.failure="controls69"}
        }
        if first==nil && (receipt.wire70.count != 8 || !receipt.wire70.values.allSatisfy({$0})) {
            first=StudyError("detached mask control")
            receipt.failure="wire70"
        }
        do {
            receipt.support69=try mixedSupport()
            guard receipt.support69.count==8,receipt.support69.values.allSatisfy({$0}) else {
                throw StudyError("incomplete mixed support export")
            }
        } catch {
            if first==nil {first=error;receipt.failure="support69"}
        }
        receipt.ok=first==nil
        try receipt.write()
        if let first {throw first}
    }
}
#endif

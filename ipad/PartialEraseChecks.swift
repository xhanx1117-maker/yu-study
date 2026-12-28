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
    }
    private final class Trial:Encodable {
        var rounds=[Round](),saved=0
        var error:String?
    }
    private struct Receipt:Encodable {
        let v=1,synthetic=true
        var cases=[String:Trial](),controls=[String:Bool](),ok=false
        var controls68=[String:Bool]()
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
    static func delta(_ v:CGFloat) {
        guard let item=current,v.isFinite else {return}
        if item.repair=="setter" {item.setterDelta=max(item.setterDelta,Double(v))}
        else {item.localDelta=max(item.localDelta,Double(v))}
    }
    static func recovered() {current?.recovered=true;phase("matched")}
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
    }
    static func unmatched(_ i:Int,_ count:Int) {
        guard let row=current else {return}
        row.probe68[String(i),default:[:]]["unmatched"]=Double(count)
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
        let opened=try InkCodec.openPage(page,size:size)
        row.stage="mask"
        let strokes=opened.drawing.strokes
        try InkArchive.verify(input.drawing.strokes,strokes)
        try InkArchive.verify(initial.drawing.strokes,strokes)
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
        receipt.ok=first==nil
        try receipt.write()
        if let first {throw first}
    }
}
#endif

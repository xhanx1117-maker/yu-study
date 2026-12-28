import UIKit
import PencilKit

// Project the source with the same nib interpretation used to check the
// outgoing bytes. One archive/read on the normal path, no shared encoder lock.
enum InkArchive {
    enum Fault:Error {
        case decode,count,path,mask,geometry,brush
        case kind(PKInkingTool.InkType,PKInkingTool.InkType)
    }

    static func encode(_ state:InkStack,parts:[Int],size:CGSize,remaining:Int,reverse:Bool?) throws ->(Data,InkBrush) {
        #if SIM_CHECK
        let start=ProcessInfo.processInfo.systemUptime
        var bound:[PKStroke]?
        let observation=MaskObservation.current
        observation?.at="prepare"
        #endif
        let source=state.drawing.strokes
        #if SIM_CHECK
        PartialMaskProbe.capture("drawing",source)
        #endif
        let prepared:(strokes:[PKStroke],pinned:[Int])
        do {prepared=try Capsule.prepare(source)}
        catch Fault.mask {
            #if SIM_CHECK
            observation?.fault="mask"
            record(reverse,"mask-lost preparation")
            #endif
            throw InkSaveFailure.restore
        }
        #if SIM_CHECK
        observation?.at="bytes"
        PartialMaskProbe.capture("prepared",prepared.strokes)
        #endif
        let snapshot=PKDrawing(strokes:prepared.strokes)
        #if SIM_CHECK
        PartialMaskProbe.capture("snapshot",snapshot.strokes)
        #endif
        let bytes=snapshot.dataRepresentation()
        guard !bytes.isEmpty else {throw InkSaveFailure.archive}
        guard bytes.count<=remaining/4*3 else {throw InkSaveFailure.limit}
        try Task.checkCancellation()
        do {
            // Capture the typed source before reading the outgoing bytes. Only
            // this read of these bytes can use the associated interpretation.
            #if SIM_CHECK
            observation?.at="bind"
            #endif
            var (brush,read)=try InkBrush.bind(state,parts:parts,bytes:bytes)
            var replacement:Data?
            #if SIM_CHECK
            bound=read.drawing.strokes
            PartialMaskProbe.capture("bound",read.drawing.strokes)
            observation?.bound=MaskObservation.shapes(read.drawing.strokes)
            observation?.at="verify"
            #endif
            do {try verify(source,read.drawing.strokes)}
            catch Fault.mask {
                #if SIM_CHECK
                PartialEraseChecks.firstRejection(observation)
                #endif
                // Only our own freshly encoded bytes qualify. Never repair a
                // received archive, direct verification or a missing mask.
                guard let clean=try exactCopy(state,prepared,read,parts,remaining) else {
                    throw Fault.mask
                }
                replacement=clean.0
                brush=clean.1
                read=clean.2
                #if SIM_CHECK
                PartialEraseChecks.recovered()
                observation?.bound=MaskObservation.shapes(read.drawing.strokes)
                #endif
            }
            #if SIM_CHECK
            observation?.at="confirm"
            #endif
            try Capsule.confirm(source,read.drawing.strokes,prepared.pinned)
            #if SIM_CHECK
            observation?.at="reproject"
            #endif
            if replacement != nil || parts.contains(where:{$0 != 1}) {
                guard InkCodec.project(read,size:size).parts==parts else {throw Fault.count}
            }
            #if SIM_CHECK
            let elapsed=(ProcessInfo.processInfo.systemUptime-start)*1000
            let timing=String(format:" totalMs=%.3f",elapsed)
            record(reverse,"verified source \(summary(source)) bound \(summary(read.drawing.strokes)) v1"+timing)
            #endif
            return (replacement ?? bytes,brush)
        } catch let fault as Fault {
            #if SIM_CHECK
            if case .mask = fault {observation?.fault="mask"}
            else {observation?.fault=label(fault)}
            if case .mask = fault,let bound {
                recordBoundMaskFailure(source,bound,reverse:reverse)
            }
            let raw=(try? PKDrawing(data:bytes)).map{summary($0.strokes)} ?? "unreadable"
            record(reverse,"\(label(fault)) source \(summary(source)) snapshot \(summary(snapshot.strokes)) read \(raw)")
            #endif
            throw InkSaveFailure.restore
        }
    }

    // A PK mask can lose a grid step between its getter and an archive read.
    // Probe bounded scratch masks in one archive. This is an encoder proposal,
    // never an acceptance tolerance. Every changed mask has to come back
    // EXACTLY, including holes, vertices and fill rule, in raw and bound PK.
    private static func exactCopy(_ state:InkStack,_ prepared:(strokes:[PKStroke],pinned:[Int]),
                                  _ first:InkStack,_ parts:[Int],_ remaining:Int) throws
                                  ->(Data,InkBrush,InkStack)? {
        let source=state.drawing.strokes,read=first.drawing.strokes
        guard source.count==read.count,source.count==prepared.strokes.count else {return nil}
        let pinned=Set(prepared.pinned)
        var copy=prepared.strokes,changed=[Int](),budget=16384
        var search=InkMaskAlignment.Search()
        for i in source.indices {
            if i.isMultiple(of:64) {try Task.checkCancellation()}
            let a=source[i],b=read[i]
            #if SIM_CHECK
            PartialEraseChecks.phase("line")
            #endif
            guard a.ink.inkType==b.ink.inkType,!a.path.isEmpty,!b.path.isEmpty,
                  equivalentLine(a,b,kind:a.ink.inkType) else {return nil}
            if a.mask==nil && b.mask==nil {continue}
            let check=compareMask(a,b)
            if check.accepted {continue}
            #if SIM_CHECK
            PartialEraseChecks.phase("proposal")
            #endif
            guard check.reason=="boundary" || check.reason=="contour",
                  !pinned.contains(i),let original=a.mask,let decoded=b.mask,
                  original.usesEvenOddFillRule==decoded.usesEvenOddFillRule else {return nil}
            let prior=MaskCopy.singleStep(a,original,decoded,budget:&budget)
            guard try search.add(i,a,b,prior),a.mask?.cgPath==original.cgPath else {return nil}
            changed.append(i)
        }
        guard !changed.isEmpty else {return nil}
        #if SIM_CHECK
        PartialEraseChecks.phase("probe")
        #endif
        let matched=try search.resolve(source,&copy)
        try Task.checkCancellation()
        guard matched else {return nil}
        #if SIM_CHECK
        PartialEraseChecks.phase("bytes")
        #endif
        let data=PKDrawing(strokes:copy).dataRepresentation()
        guard !data.isEmpty,data.count<=remaining/4*3 else {return nil}
        try Task.checkCancellation()
        guard let raw=(try? PKDrawing(data:data))?.strokes,raw.count==source.count else {return nil}
        let brush:InkBrush,reopened:InkStack
        do {(brush,reopened)=try InkBrush.bind(state,parts:parts,bytes:data)}
        catch is Fault {return nil}
        let restored=reopened.drawing.strokes
        guard restored.count==source.count else {return nil}
        var exact=true
        for i in changed {
            #if SIM_CHECK
            PartialEraseChecks.phase("exact")
            #endif
            guard let mask=source[i].mask,let x=raw[i].mask,let y=restored[i].mask,
                  let shape=InkMaskAlignment(mask) else {return nil}
            let rawMatch=shape.aligned(x,exact:true),boundMatch=shape.aligned(y,exact:true)
            #if SIM_CHECK
            PartialEraseChecks.measure(i,"finalRaw",shape.points,rawMatch ?? shape.aligned(x,exact:false))
            PartialEraseChecks.measure(i,"finalBound",shape.points,boundMatch ?? shape.aligned(y,exact:false))
            #endif
            if rawMatch==nil || boundMatch==nil ||
                !MaskCopy.sameFrame(source[i],raw[i],mask.cgPath) ||
                !MaskCopy.sameFrame(source[i],restored[i],mask.cgPath) {exact=false}
        }
        guard exact else {return nil}
        #if SIM_CHECK
        PartialEraseChecks.phase("verify")
        #endif
        do {try verify(source,restored)}
        catch is Fault {return nil}
        return (data,brush,reopened)
    }

    private enum MaskCopy {
        // Keep the previous measured setter candidate in the same probe.
        static func singleStep(_ a:PKStroke,_ original:UIBezierPath,_ decoded:UIBezierPath,
                               budget:inout Int)->PKStroke? {
            guard let target=inverse(original,decoded,budget:&budget) else {return nil}
            var stroke=a
            stroke.mask=target
            guard let formed=stroke.mask else {return nil}
            if formed.cgPath != target.cgPath {
                #if SIM_CHECK
                PartialEraseChecks.phase("setter")
                #endif
                guard let input=inverse(target,formed,budget:&budget) else {return nil}
                stroke.mask=input
            }
            guard let candidate=stroke.mask,candidate.usesEvenOddFillRule==original.usesEvenOddFillRule
                else {return nil}
            return stroke
        }

        // Equal local paths must also stay in the original paper frame.
        static func sameFrame(_ a:PKStroke,_ b:PKStroke,_ path:CGPath)->Bool {
            let box=path.boundingBoxOfPath
            guard !box.isNull,!box.isInfinite,!box.isEmpty else {return false}
            for x in [box.minX,box.maxX] {
                for y in [box.minY,box.maxY] {
                    let p=CGPoint(x:x,y:y),u=p.applying(a.transform),v=p.applying(b.transform)
                    guard hypot(u.x-v.x,u.y-v.y)<=0.0005 else {return false}
                }
            }
            return true
        }
        struct Command {
            let type:CGPathElementType
            let points:[CGPoint]
        }
        static func commands(_ path:CGPath,_ limit:Int)->[Command]? {
            var result=[Command](),valid=true
            path.applyWithBlock { item in
                guard valid,result.count<limit else {valid=false;return}
                let e=item.pointee,n:Int
                switch e.type {
                case .moveToPoint,.addLineToPoint:n=1
                case .addQuadCurveToPoint:n=2
                case .addCurveToPoint:n=3
                case .closeSubpath:n=0
                @unknown default:valid=false;return
                }
                result.append(Command(type:e.type,points:(0..<n).map{e.points[$0]}))
            }
            return valid ? result:nil
        }
        static func inverse(_ a:UIBezierPath,_ b:UIBezierPath,budget:inout Int)->UIBezierPath? {
            guard a.usesEvenOddFillRule==b.usesEvenOddFillRule,!a.cgPath.isEmpty,!b.cgPath.isEmpty,
                  let x=commands(a.cgPath,budget),let y=commands(b.cgPath,x.count),
                  x.count==y.count else {return nil}
            budget-=x.count
            let path=CGMutablePath()
            for (left,right) in zip(x,y) {
                guard left.type==right.type,!Task.isCancelled else {return nil}
                var p=[CGPoint]()
                for (s,t) in zip(left.points,right.points) {
                    let dx=s.x-t.x,dy=s.y-t.y
                    #if SIM_CHECK
                    PartialEraseChecks.delta(max(abs(dx),abs(dy)))
                    #endif
                    // The input can already have been rounded through Float.
                    // This budget bounds proposals only. No drift is accepted.
                    func grid(_ v:CGFloat,_ w:CGFloat)->CGFloat {
                        0.01+min(0.0005,CGFloat(max(Float(v).ulp,Float(w).ulp))*2)
                    }
                    guard dx.isFinite,dy.isFinite,Float(s.x).isFinite,Float(s.y).isFinite,
                          abs(dx)<=grid(s.x,t.x),abs(dy)<=grid(s.y,t.y)
                        else {return nil}
                    p.append(CGPoint(x:s.x+dx,y:s.y+dy))
                }
                switch left.type {
                case .moveToPoint:path.move(to:p[0])
                case .addLineToPoint:path.addLine(to:p[0])
                case .addQuadCurveToPoint:path.addQuadCurve(to:p[1],control:p[0])
                case .addCurveToPoint:path.addCurve(to:p[2],control1:p[0],control2:p[1])
                case .closeSubpath:path.closeSubpath()
                @unknown default:return nil
                }
            }
            let mask=UIBezierPath(cgPath:path)
            mask.usesEvenOddFillRule=a.usesEvenOddFillRule
            return mask
        }
    }

    // A caller-supplied replacement never acquires the right to change a
    // brush. Compare the actual editable result after the bound PK read.
    enum Step {
        case next
        #if SIM_CHECK
        case inverse,fromStart(Int)
        #endif
    }
    static func verify(_ source:[PKStroke],_ restored:[PKStroke],step:Step = .next) throws {
        #if SIM_CHECK
        let observation=MaskObservation.current
        #endif
        guard restored.count==source.count else {throw Fault.count}
        for i in source.indices {
            if i.isMultiple(of:64) {try Task.checkCancellation()}
            #if SIM_CHECK
            observation?.index=i
            observation?.comparison=nil
            observation?.drift=nil
            #endif
            let input=source[i],output=restored[i]
            guard !input.path.isEmpty,!output.path.isEmpty else {throw Fault.path}
            let a=input.ink.inkType,b=output.ink.inkType
            guard a==b else {throw Fault.kind(a,b)}
            if input.mask != nil || output.mask != nil {
                guard compareMask(input,output,step:step).accepted else {throw Fault.mask}
            }
            guard equivalentLine(input,output,kind:a) else {throw Fault.geometry}
        }
    }

    // Keep the direct Fault.mask contract for callers and negative controls.
    // The report distinguishes an absent mask from a rejected boundary.
    struct MaskCheck {
        let reason:String
        let accepted:Bool
        let drift:CGFloat?
        init(_ reason:String,_ accepted:Bool=false,_ drift:CGFloat?=nil) {
            self.reason=reason;self.accepted=accepted;self.drift=drift
            #if SIM_CHECK
            // Preserve the first comparison, not a later diagnostic replay
            // made by recordBoundMaskFailure after the codec rejected it.
            if let item=MaskObservation.current,item.fault==nil {
                item.comparison=reason
                item.checks.append(item.at+"."+String(item.index ?? -1)+"."+reason)
                if let drift,drift.isFinite {item.drift=Double(drift)}
                else {item.drift=nil}
            }
            #endif
        }
    }

    static func compareMask(_ a:PKStroke,_ b:PKStroke,step:Step = .next)->MaskCheck {
        guard let original=a.mask else {
            return b.mask==nil ? MaskCheck("none",true,0):MaskCheck("unexpected")
        }
        guard let copy=b.mask else {return MaskCheck("missing")}
        return boundaries(a,b,original,copy,step)
    }

    static func boundaries(_ a:PKStroke,_ b:PKStroke,_ original:UIBezierPath,
                           _ copy:UIBezierPath,_ step:Step)->MaskCheck {
        let x=original.cgPath,y=copy.cgPath
        guard !x.isEmpty,!y.isEmpty else {return MaskCheck("empty")}
        let rule=original.usesEvenOddFillRule,other=copy.usesEvenOddFillRule
        let marker=a.ink.inkType == .marker
        if marker {
            let box=x.boundingBoxOfPath
            // A small change in a matrix component can displace a long stroke.
            // Bound its effect on the entire mask, not just the path samples.
            guard !box.isNull,!box.isInfinite,!box.isEmpty else {return MaskCheck("empty")}
            for px in [box.minX,box.maxX] {
                for py in [box.minY,box.maxY] {
                    let p=CGPoint(x:px,y:py),u=p.applying(a.transform),v=p.applying(b.transform)
                    let d=hypot(u.x-v.x,u.y-v.y)
                    guard d<=0.0005 else {return MaskCheck("transform",false,d)}
                }
            }
        }
        if rule==other,x==y {return MaskCheck("identical",true,0)}
        let left=x.normalized(using:rule ? .evenOdd:.winding)
        let right=y.normalized(using:other ? .evenOdd:.winding)
        guard !left.isEmpty,!right.isEmpty else {return MaskCheck("empty-fill")}
        if left.subtracting(right,using:.winding).isEmpty &&
           right.subtracting(left,using:.winding).isEmpty {return MaskCheck("equal-fill",true,0)}
        guard marker else {return MaskCheck("boundary")}
        // A normalized path may reverse winding or rearrange contours. Never
        // infer equivalence from overlap, extrema, samples or projected ink.
        // Compare the actual filled boundaries, including inner rings. A
        // near match on raw commands alone could join two touching islands.
        let box=left.boundingBoxOfPath
        let budget=min(CGFloat(0.0005),CGFloat(Float(max(1,box.width,box.height)).ulp)*4)
        let delta=MaskEdge.deviation(left,right,a.transform,b.transform,limit:budget)
        if let delta,delta<=budget {return MaskCheck("normalized",true,delta)}
        if let proof=Capsule.proof(a,b,step) {return MaskCheck("capsule",true,proof.d)}
        if let delta {return MaskCheck("boundary",false,delta)}
        if !rule,!other,let d=SplitMarker.proof(a,b,x,y,left,right,budget) {
            return MaskCheck("split-convex",true,d)
        }
        if !rule,!other,let d=CutStandard.proof(a,b,x,y,budget,step) {
            return MaskCheck("split-standard",true,d)
        }
        return MaskCheck("contour")
    }

    // Only for a two-point ruler marker whose ordinary comparison failed.
    // Never use either mask to construct the reference or write it to the page.
    enum Capsule {
        typealias Ring=[CGPoint]
        struct Delta {
            var x:CGFloat=0,y:CGFloat=0,d:CGFloat=0
            init(_ a:Ring,_ b:Ring,_ u:CGAffineTransform,_ v:CGAffineTransform) {
                guard !a.isEmpty,a.count==b.count else {d = .infinity;return}
                // Linear interpolation on each corresponding edge bounds its
                // entire displacement by the larger endpoint displacement.
                for (p,q) in zip(a,b) {
                    let l=p.applying(u),r=q.applying(v)
                    let dx=abs(l.x-r.x),dy=abs(l.y-r.y)
                    guard dx.isFinite,dy.isFinite else {d = .infinity;return}
                    x=max(x,dx);y=max(y,dy);d=max(d,hypot(dx,dy))
                }
            }
        }

        // One strictly convex, simple polygon. Every other vertex has to lie
        // strictly on the same side of each edge, including the closing edge.
        static func ring(_ s:PKStroke)->Ring? {
            guard let mask=s.mask,!mask.usesEvenOddFillRule else {return nil}
            var points=Ring(),closed=false,ok=true
            mask.cgPath.applyWithBlock { entry in
                guard ok,!closed,points.count<=34 else {ok=false;return}
                let e=entry.pointee
                switch e.type {
                case .moveToPoint where points.isEmpty,.addLineToPoint where !points.isEmpty:
                    let p=e.points[0]
                    guard p.x.isFinite,p.y.isFinite else {ok=false;return}
                    points.append(p)
                case .closeSubpath:closed=true
                default:ok=false
                }
            }
            let n=points.count
            guard ok,closed,n==18 || n==34 else {return nil}
            var sign:Bool?=nil
            for i in points.indices {
                let p=points[i],j=(i+1)%n,q=points[j]
                for k in points.indices where k != i && k != j {
                    let r=points[k]
                    let cross=(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x)
                    guard cross.isFinite,cross != 0 else {return nil}
                    if let sign,sign != (cross>0) {return nil}
                    sign=cross>0
                }
            }
            if sign==false {points.reverse()}
            guard let start=points.indices.min(by:{ i,j in
                points[i].x==points[j].x ? points[i].y<points[j].y:points[i].x<points[j].x
            }) else {return nil}
            return Array(points[start...])+Array(points[..<start])
        }

        fileprivate static func dimensions(_ s:PKStroke)->(CGFloat,CGFloat)? {
            guard s.ink.inkType == .marker,s.path.count==2 else {return nil}
            let t=s.transform,p=s.path[0],q=s.path[1]
            guard abs(hypot(t.a,t.b)-1)<0.00001,abs(t.c+1.55*t.b)<0.00001,
                  abs(t.d-1.55*t.a)<0.00001,hypot(p.location.x,p.location.y)<=0.0005,
                  abs(q.location.y)<=0.0005,p.size==q.size,p.size.width==p.size.height else {return nil}
            let length=q.location.x,width=InkCodec.paperWidth(p.size.width,kind:.marker)
            guard length>1,length<10000,width>=4.99999,width<=32.00001 else {return nil}
            // Undo at most the native Float rounding near integral settings.
            func integral(_ x:CGFloat)->CGFloat {
                abs(x-x.rounded())<=min(0.0005,CGFloat(Float(x).ulp)*2) ? x.rounded():x
            }
            return (integral(length),integral(width))
        }

        // Only synthetic reference polygons, keyed by their two dimensions.
        // A long-lived page may keep its original markers across many saves.
        private final class Series:NSObject {
            let rings:[Ring]
            let drifts:Bool
            init(_ rings:[Ring],_ drifts:Bool) {self.rings=rings;self.drifts=drifts}
        }
        private static let cache:NSCache<NSString,Series> = {
            let cache=NSCache<NSString,Series>()
            cache.countLimit=128
            return cache
        }()

        // The writable reference consists only of P0 and its first real PK
        // read P1. A further native read is a drift detector, never authority
        // to advance a user's drawing to a third polygon.
        private static func standard(_ length:CGFloat,_ width:CGFloat)->Series? {
            let key="\(Double(length).bitPattern)/\(Double(width).bitPattern)" as NSString
            if let hit=cache.object(forKey:key) {return hit}
            func roundTrip(_ s:PKStroke)->PKStroke? {
                guard !Task.isCancelled else {return nil}
                let bytes=PKDrawing(strokes:[s]).dataRepresentation()
                guard let copy=try? PKDrawing(data:bytes),copy.strokes.count==1,
                      let read=copy.strokes.first,read.ink.inkType == .marker else {return nil}
                return read
            }
            let s=InkCodec.stroke([.zero,CGPoint(x:length,y:0)],pen:.yellow,width:width)
            guard let p0=ring(s),let first=roundTrip(s),let p1=ring(first),
                  Delta(p0,p1,s.transform,first.transform).d<=0.0105 else {return nil}
            var drifts=false
            if p0 != p1 {
                guard let second=roundTrip(first),let p2=ring(second),
                      p2.count==p1.count,p2 != p0 else {return nil}
                drifts=p2 != p1
            }
            let value=Series(p0==p1 ? [p0]:[p0,p1],drifts)
            cache.setObject(value,forKey:key)
            return value
        }

        // Recreate the *unquantized* path on a value copy. Feeding the
        // already flattened mask back into its setter can itself round it.
        // No archived bytes, editable drawing or inkBrush are patched.
        static func prepare(_ source:[PKStroke]) throws ->(strokes:[PKStroke],pinned:[Int]) {
            var out=source,pinned=[Int]()
            for (i,s) in source.enumerated() {
                if i.isMultiple(of:64) {try Task.checkCancellation()}
                guard let (length,width)=dimensions(s),s.mask != nil,
                      let ref=standard(length,width),ref.drifts,
                      let input=ring(s),ref.rings.last==input else {continue}
                let radius=width/2
                let strip=CGRect(x:-radius,y:-radius,width:length+width,height:width)
                var local=CGAffineTransform(scaleX:1,y:1/1.55)
                var copy=s
                copy.mask=UIBezierPath(cgPath:CGPath(roundedRect:strip,cornerWidth:radius,
                                                     cornerHeight:radius,transform:&local))
                guard ring(copy)==ref.rings.first,ring(s)==input else {throw Fault.mask}
                out[i]=copy
                pinned.append(i)
            }
            return (out,pinned)
        }

        static func confirm(_ source:[PKStroke],_ output:[PKStroke],_ pinned:[Int]) throws {
            guard source.count==output.count else {throw Fault.count}
            for i in pinned {
                guard source.indices.contains(i) else {throw Fault.count}
                let a=source[i],b=output[i]
                guard a.transform==b.transform,let x=a.mask,let y=b.mask,
                      x.usesEvenOddFillRule==y.usesEvenOddFillRule,x.cgPath==y.cgPath,
                      let original=ring(a),ring(b)==original else {throw Fault.mask}
            }
        }

        #if SIM_CHECK
        // Compare the diagnostic copies to a fixed, independently generated
        // seed. Neither the delta nor the alpha image confers membership.
        static func reference(_ root:PKStroke)->[Ring]? {
            guard let (l,w)=dimensions(root) else {return nil}
            return standard(l,w)?.rings
        }
        #endif

        static func proof(_ a:PKStroke,_ b:PKStroke,_ step:Step)->Delta? {
            guard let (l,w)=dimensions(a),let (m,z)=dimensions(b),
                  abs(l-m)<=0.0005,abs(w-z)<=0.0005,
                  let x=ring(a),let y=ring(b),x.count==y.count else {return nil}
            let seed:(CGFloat,CGFloat)
            #if SIM_CHECK
            // In the reverse diagnostic the untouched original is on the right.
            if case .inverse = step {seed=(m,z)} else {seed=(l,w)}
            #else
            seed=(l,w)
            #endif
            guard let series=standard(seed.0,seed.1)?.rings,
                  let i=series.firstIndex(of:x),let j=series.firstIndex(of:y) else {return nil}
            let delta=Delta(x,y,a.transform,b.transform)
            guard delta.d.isFinite else {return nil}
            switch step {
            case .next:
                guard j==min(i+1,series.count-1),delta.d<=0.0105 else {return nil}
            #if SIM_CHECK
            case .inverse:
                guard i==min(j+1,series.count-1),delta.d<=0.0105 else {return nil}
            case .fromStart(let n):
                guard (1...4).contains(n),i==0,j==min(n,series.count-1),
                      delta.d<=0.0105 else {return nil}
            #endif
            }
            return delta
        }
    }

    // A single straight cut can leave two disjoint convex ends. A different
    // start vertex or traversal must not turn a nearest-vertex sample into a
    // tolerance. This fallback never reconstructs a missing corner or gap.
    struct SplitMarker {
        typealias Ring=[CGPoint]
        let rings:[Ring] // axial order; each starts on its upper cut corner
        let faces:Ring
        let transform:CGAffineTransform
        let length,width:CGFloat

        init?(_ stroke:PKStroke,_ path:CGPath) {
            guard let (span,diameter)=Capsule.dimensions(stroke),
                  stroke.mask?.usesEvenOddFillRule==false else {return nil}
            var loops=[Ring](),points=Ring(),valid=true
            path.applyWithBlock { item in
                guard valid else {return}
                let e=item.pointee
                switch e.type {
                case .moveToPoint where points.isEmpty && loops.count<2,
                     .addLineToPoint where !points.isEmpty && points.count<24:
                    let p=e.points[0]
                    guard p.x.isFinite,p.y.isFinite,abs(p.x)<=span+diameter,abs(p.y)<=diameter else {
                        valid=false;return
                    }
                    points.append(p)
                case .closeSubpath where !points.isEmpty:
                    if points.first==points.last {points.removeLast()}
                    guard points.count>=5 else {valid=false;return}
                    loops.append(points);points=[]
                default:valid=false
                }
            }
            guard valid,points.isEmpty,loops.count==2 else {return nil}
            if loops[0][0].x>loops[1][0].x {loops.swapAt(0,1)}
            var cuts=Ring()
            for side in 0...1 {
                var r=loops[side]
                // Every other point strictly on the same side of every edge:
                // reject backtracking, holes, self-intersections and notches.
                let n=r.count
                var sign:Bool?
                for i in r.indices {
                    let j=(i+1)%n,p=r[i],q=r[j]
                    for k in r.indices where k != i && k != j {
                        let v=r[k]
                        let d=(q.x-p.x)*(v.y-p.y)-(q.y-p.y)*(v.x-p.x)
                        guard abs(d)>1e-9 else {return nil}
                        if let sign,sign != (d>0) {return nil}
                        sign=d>0
                    }
                }
                if sign==false {r.reverse()}
                let edge=side==0 ? r.map(\.x).max():r.map(\.x).min()
                guard let edge,edge>0,edge<span else {return nil}
                let face=r.filter{$0.x==edge}.sorted{$0.y<$1.y}
                guard face.count==2,face[0].y<0,face[1].y>0,
                      face[0].y==r.map(\.y).min(),face[1].y==r.map(\.y).max(),
                      let start=r.firstIndex(of:face[0]) else {return nil}
                let cap=r.filter{$0.x != edge}
                guard cap.allSatisfy({side==0 ? $0.x<=0:$0.x>=span}),
                      cap.contains(where:{$0.y==face[0].y}),cap.contains(where:{$0.y==face[1].y}) else {return nil}
                cuts+=face
                loops[side]=Array(r[start...])+Array(r[..<start])
            }
            guard cuts[1].x<cuts[2].x,cuts[0].y==cuts[2].y,cuts[1].y==cuts[3].y else {return nil}
            let t=stroke.transform
            guard abs(t.tx)<=1_000_000,abs(t.ty)<=1_000_000 else {return nil}
            rings=loops;faces=cuts;transform=t;length=span;width=diameter
        }

        // For a convex target, distance to its filled set is convex. Its
        // maximum on a source polygon occurs at a vertex. Measure each pair
        // separately: the union across the cut is not convex.
        private static func directed(_ vertices:Ring,_ target:Ring,_ roundoff:CGFloat)->CGFloat {
            var maximum:CGFloat=0
            for p in vertices {
                var inside=true,best=CGFloat.infinity
                for i in target.indices {
                    let a=target[i],b=target[(i+1)%target.count]
                    let dx=b.x-a.x,dy=b.y-a.y,x=p.x-a.x,y=p.y-a.y
                    let square=dx*dx+dy*dy
                    guard square>roundoff*roundoff else {return .infinity}
                    if dx*y-dy*x<=roundoff*sqrt(square) {inside=false}
                    let t=min(1,max(0,(dx*x+dy*y)/square))
                    best=min(best,hypot(x-t*dx,y-t*dy))
                }
                if !inside {maximum=max(maximum,best)}
            }
            return maximum
        }

        struct Measurement {
            let distances:[CGFloat]
            let face,roundoff:CGFloat
            var upper:CGFloat {max(face,distances.max() ?? .infinity)+roundoff}
        }

        func measure(_ other:Self)->Measurement {
            let u=transform,v=other.transform
            let scale=max(1,length+width,other.length+other.width,abs(u.tx),abs(u.ty),abs(v.tx),abs(v.ty))
            let margin=scale*CGFloat.ulpOfOne*128
            var distances=[CGFloat]()
            for (x,y) in zip(rings,other.rings) {
                let a=x.map{$0.applying(u)},b=y.map{$0.applying(v)}
                distances.append(Self.directed(a,b,margin))
                distances.append(Self.directed(b,a,margin))
            }
            let face=Capsule.Delta(faces,other.faces,u,v).d
            return Measurement(distances:distances,face:face,roundoff:margin)
        }

        // Independent of either rounded end. Rebuild only a reference, never
        // the outgoing stroke. A sequence of small changes must also stay
        // within the original budget of this fixed shape.
        func reference()->PKStroke? {
            var ref=InkCodec.stroke([.zero,CGPoint(x:length,y:0)],pen:.yellow,width:width)
            guard let outline=ref.mask else {return nil}
            let gap=CGRect(x:faces[0].x,y:-width,width:faces[2].x-faces[0].x,height:2*width)
            ref.mask=UIBezierPath(cgPath:outline.cgPath.subtracting(CGPath(rect:gap,transform:nil),using:.winding))
            ref.transform=transform
            return ref
        }

        static func proof(_ a:PKStroke,_ b:PKStroke,_ x:CGPath,_ y:CGPath,
                          _ left:CGPath,_ right:CGPath,_ budget:CGFloat)->CGFloat? {
            guard let s=Self(a,x),let t=Self(b,y),s.faces==t.faces,
                  s.length==t.length,s.width==t.width,
                  s.rings.map(\.count)==t.rings.map(\.count),
                  s.faces[2].x-s.faces[0].x>2*budget,
                  Self(a,left)?.rings==s.rings,Self(b,right)?.rings==t.rings else {return nil}
            let upper=s.measure(t).upper
            guard upper<=budget,let ref=s.reference(),let path=ref.mask?.cgPath,
                  let root=Self(ref,path),root.faces==s.faces,root.rings.map(\.count)==s.rings.map(\.count),
                  root.measure(s).upper<=budget,root.measure(t).upper<=budget else {return nil}
            return upper
        }
    }

    // For a straight marker with one transverse gap, recover only the two
    // section planes. Never fit the end caps to either of the observed paths.
    // The previous convex proof is independent and may be unavailable even
    // on a new PK mask (e.g. a flattened tangent need not be an extremum).
    struct CutStandard {
        typealias Ring=[CGPoint]
        let rings:[Ring]
        let faces:Ring
        var gap:CGFloat {faces[2].x-faces[0].x}

        init?(_ path:CGPath,length:CGFloat,width:CGFloat) {
            var loops=[Ring](),points=Ring(),valid=true
            path.applyWithBlock { item in
                guard valid else {return}
                let e=item.pointee
                switch e.type {
                case .moveToPoint where points.isEmpty && loops.count<2,
                     .addLineToPoint where !points.isEmpty && points.count<40:
                    let p=e.points[0]
                    guard p.x.isFinite,p.y.isFinite,abs(p.x)<=length+width,abs(p.y)<=width else {
                        valid=false;return
                    }
                    points.append(p)
                case .closeSubpath where !points.isEmpty:
                    if points.first==points.last {points.removeLast()}
                    guard points.count>=5 else {valid=false;return}
                    loops.append(points);points=[]
                default:valid=false
                }
            }
            guard valid,points.isEmpty,loops.count==2 else {return nil}
            if loops[0][0].x>loops[1][0].x {loops.swapAt(0,1)}
            var cuts=Ring()
            for i in loops.indices {
                let r=loops[i],xs=r.map(\.x)
                guard let low=xs.min(),let high=xs.max(),low<high else {return nil}
                let x=i==0 ? high:low
                guard x>0,x<length else {return nil}
                let indices=r.indices.filter{r[$0].x==x}
                guard indices.count==2 else {return nil}
                let p=indices[0],q=indices[1]
                let start=r[p].y<r[q].y ? p:q
                let direction=(start+1)%r.count==(start==p ? q:p) ? 1:-1
                let ring=r.indices.map{r[(start+direction*$0+r.count)%r.count]}
                guard ring[1].x==x,ring[0].y<0,ring[1].y>0 else {return nil}
                // From the upper to the lower cut corner, then exactly one
                // turn around an interior point. No overlapping/backwards
                // edges, extra contours or requirements on cap tangencies.
                let mid=(low+high)/2
                var crossings=0
                for j in ring.indices {
                    let a=ring[j],b=ring[(j+1)%ring.count]
                    let cross=(a.x-mid)*b.y-(b.x-mid)*a.y
                    guard i==0 ? cross>0:cross<0 else {return nil}
                    if a.y<0 && b.y>=0 {crossings+=1}
                }
                guard crossings==1 else {return nil}
                cuts.append(contentsOf:ring.prefix(2))
                loops[i]=ring
            }
            guard cuts[1].x<cuts[2].x else {return nil}
            rings=loops;faces=cuts
        }

        // The sole permitted non-identity step is P0 -> P1. Check that a
        // second independent native write is already fixed, including the
        // editable line attributes. Dates and archive IDs are not geometry.
        static func fixed(_ a:PKStroke,_ b:PKStroke)->Bool {
            guard let x=a.mask,let y=b.mask,!x.usesEvenOddFillRule,!y.usesEvenOddFillRule,
                  x.cgPath==y.cgPath else {return false}
            return sameAttributes(a,b)
        }

        static func sameAttributes(_ a:PKStroke,_ b:PKStroke)->Bool {
            guard a.ink.inkType == .marker,b.ink.inkType == .marker,
                  let u=a.ink.color.inkComponents,let v=b.ink.color.inkComponents,
                  u.rgb==v.rgb,u.alpha==v.alpha,a.transform==b.transform,
                  a.path.count==2,b.path.count==2 else {return false}
            for (p,q) in zip(a.path,b.path) {
                guard p.location==q.location,p.size==q.size,p.opacity==q.opacity,
                      p.force==q.force,p.azimuth==q.azimuth,p.altitude==q.altitude,
                      p.timeOffset==q.timeOffset else {return false}
            }
            return true
        }

        #if SIM_CHECK
        static func size(_ s:PKStroke)->(CGFloat,CGFloat)? {Capsule.dimensions(s)}
        static func sameLine(_ a:PKStroke,_ b:PKStroke)->Bool {
            a.ink.inkType == .marker && b.ink.inkType == .marker &&
                InkArchive.equivalentLine(a,b,kind:.marker)
        }
        #endif

        private final class Reference:NSObject {
            let start,read:CGPath
            init(_ x:CGPath,_ y:CGPath) {start=x;read=y}
        }
        private static let cache:NSCache<NSString,Reference> = {
            let cache=NSCache<NSString,Reference>()
            cache.countLimit=64
            return cache
        }()

        // Both cut corners are anchors. Match the face itself and walk the
        // remaining arc from the lower corner all the way back to the upper.
        // Arc knots are strictly increasing. Their union splits BOTH walks
        // wherever either walk turns, so every interval is linear on each
        // side and its endpoint maximum bounds the entire interval.
        struct Walk {
            let points:Ring
            let knots:[CGFloat]
            init?(_ ring:Ring,_ frame:CGAffineTransform) {
                guard (3...40).contains(ring.count) else {return nil}
                let p=(Array(ring.dropFirst())+[ring[0]]).map{$0.applying(frame)}
                var cumulative:[CGFloat]=[0]
                var length:CGFloat=0
                for i in 1..<p.count {
                    let d=hypot(p[i].x-p[i-1].x,p[i].y-p[i-1].y)
                    guard d>0,d.isFinite,length+d>length else {return nil}
                    length+=d
                    cumulative.append(length)
                }
                guard length.isFinite else {return nil}
                points=p
                knots=cumulative.map{$0/length}
            }
            func at(_ i:Int,_ t:CGFloat)->CGPoint? {
                guard i>0,i<points.count,knots[i-1]<t,t<=knots[i] else {return nil}
                if t==knots[i] {return points[i]}
                let ratio=(t-knots[i-1])/(knots[i]-knots[i-1])
                guard ratio>0,ratio<1 else {return nil}
                let a=points[i-1],b=points[i]
                return CGPoint(x:a.x+(b.x-a.x)*ratio,y:a.y+(b.y-a.y)*ratio)
            }
        }

        struct Coverage {
            var maximum:CGFloat=0
            var intervals=0
            mutating func include(_ p:CGPoint,_ q:CGPoint)->Bool {
                let d=hypot(p.x-q.x,p.y-q.y)
                guard d.isFinite else {return false}
                maximum=max(maximum,d)
                intervals+=1
                return true
            }
        }
        static func partition(_ left:[Ring],_ right:[Ring],_ u:CGAffineTransform,
                              _ v:CGAffineTransform)->Coverage? {
            guard left.count==2,right.count==2 else {return nil}
            var result=Coverage()
            for (a,b) in zip(left,right) {
                guard !Task.isCancelled,let x=Walk(a,u),let y=Walk(b,v),
                      result.include(x.points[0],y.points[0]) else {return nil}
                var i=1,j=1
                while i<x.knots.count && j<y.knots.count {
                    let t=min(x.knots[i],y.knots[j])
                    guard let p=x.at(i,t),let q=y.at(j,t),result.include(p,q) else {return nil}
                    if t==x.knots[i] {i+=1}
                    if t==y.knots[j] {j+=1}
                }
                guard i==x.knots.count,j==y.knots.count else {return nil}
                // The last endpoint and points[0] also cover the fixed face.
            }
            return result
        }

        func direct(_ other:Self,_ u:CGAffineTransform,_ v:CGAffineTransform)->CGFloat {
            var d:CGFloat=0
            for (p,q) in zip(rings,other.rings) {d=max(d,Capsule.Delta(p,q,u,v).d)}
            return d
        }

        // The construction depends only on the source frame, physical width
        // and source section planes. It never sees an output path. Account
        // once for measured quantization of a plane by the native setter;
        // do not search for another gap, estimate caps or edit the input.
        struct Seed {
            var initial=false
            var corrected:Bool?
            var dx=[CGFloat]()
            var selected="none"
            var stroke:PKStroke?
            var code="outline"
        }
        func construct(_ original:CGPath,_ axis:Ring,_ length:CGFloat,_ width:CGFloat)->Seed {
            var result=Seed()
            let line=InkCodec.stroke(axis,pen:.yellow,width:width)
            guard let outline=line.mask?.cgPath else {return result}
            func cut(_ left:CGFloat,_ right:CGFloat)->PKStroke {
                var seed=line
                let rect=CGRect(x:left,y:-width,width:right-left,height:2*width)
                let path=outline.subtracting(CGPath(rect:rect,transform:nil),using:.winding)
                seed.mask=UIBezierPath(cgPath:path)
                return seed
            }
            let l=faces[0].x,r=faces[2].x
            let initial=cut(l,r)
            result.stroke=initial
            result.code="initialMask"
            guard let x=initial.mask,!x.usesEvenOddFillRule else {return result}
            result.initial=x.cgPath==original
            if result.initial {
                result.selected="initial";result.dx=[0,0];result.code="ok"
                return result
            }
            result.code="initialPlanes"
            guard let formed=Self(x.cgPath,length:length,width:width) else {return result}
            let dl=l-formed.faces[0].x,dr=r-formed.faces[2].x
            result.dx=[dl,dr]
            let quantum:CGFloat=0.01+max(length,width).ulp*4
            result.code="planeDelta"
            guard (dl != 0 || dr != 0),abs(dl)<=quantum,abs(dr)<=quantum,
                  l+dl>0,l+dl<r+dr,r+dr<length,!Task.isCancelled else {return result}
            let adjusted=cut(l+dl,r+dr)
            result.stroke=adjusted
            result.code="correctedMask"
            guard let y=adjusted.mask,!y.usesEvenOddFillRule else {return result}
            result.corrected=y.cgPath==original
            guard result.corrected==true else {return result}
            result.selected="corrected";result.code="ok"
            return result
        }

        static func axis(_ stroke:PKStroke)->Ring {
            [stroke.path[0].location.applying(stroke.transform),
             stroke.path[1].location.applying(stroke.transform)]
        }

        private func matchFailure(_ original:CGPath,_ copy:CGPath,_ source:PKStroke,
                                  _ length:CGFloat,_ width:CGFloat)->String? {
            let endpoints=Self.axis(source)
            guard !Task.isCancelled else {return "cancelled"}
            let parameters=[length,width,faces[0].x,faces[2].x,endpoints[0].x,endpoints[0].y,
                            endpoints[1].x,endpoints[1].y]
            guard parameters.allSatisfy({$0.isFinite && abs($0)<=1_000_000}) else {return "axis"}
            let key=parameters.map{String(Double($0).bitPattern)}.joined(separator:"/") as NSString
            if let ref=Self.cache.object(forKey:key) {
                guard original==ref.start else {return "cachedP0"}
                return copy==ref.read ? nil:"cachedP1"
            }
            let built=construct(original,endpoints,length,width)
            guard built.code=="ok",let seed=built.stroke,let x=seed.mask else {return built.code}
            func read(_ s:PKStroke)->PKStroke? {
                guard !Task.isCancelled else {return nil}
                let bytes=PKDrawing(strokes:[s]).dataRepresentation()
                guard let page=try? PKDrawing(data:bytes),page.strokes.count==1 else {return nil}
                return page.strokes.first
            }
            guard let first=read(seed) else {return "readP1"}
            guard first.ink.inkType == .marker,let y=first.mask,!y.usesEvenOddFillRule,
                  y.cgPath==copy else {return "p1"}
            guard InkArchive.equivalentLine(seed,first,kind:.marker) else {return "line"}
            guard let second=read(first) else {return "readP2"}
            guard Self.fixed(first,second) else {return "fixedP2"}
            guard let p0=x.cgPath.copy(),let p1=y.cgPath.copy() else {return "cacheCopy"}
            Self.cache.setObject(Reference(p0,p1),forKey:key)
            return nil
        }

        private static func evaluate(_ a:PKStroke,_ b:PKStroke,_ x:CGPath,_ y:CGPath,
                                     _ budget:CGFloat)->(code:String,upper:CGFloat?) {
            guard let (length,width)=Capsule.dimensions(a) else {return ("sourceSize",nil)}
            guard let (l,w)=Capsule.dimensions(b) else {return ("readSize",nil)}
            guard abs(l-length)<=0.0005,abs(w-width)<=0.0005 else {return ("size",nil)}
            guard let s=Self(x,length:length,width:width) else {return ("sourceTopology",nil)}
            guard let t=Self(y,length:length,width:width) else {return ("readTopology",nil)}
            guard s.gap>2*budget,s.gap==t.gap else {return ("gap",nil)}
            guard s.faces==t.faces else {return ("planes",nil)}
            let u=a.transform,v=b.transform
            guard Capsule.Delta(s.faces,t.faces,u,v).d<=budget else {return ("faceUpper",nil)}
            let direct=s.direct(t,u,v)
            let mode:String,upper:CGFloat
            if direct<=0.0105 {
                mode="direct";upper=direct
            } else {
                guard let forward=partition(s.rings,t.rings,u,v) else {return ("forwardWalk",nil)}
                guard let reverse=partition(t.rings,s.rings,v,u) else {return ("reverseWalk",nil)}
                mode="partition";upper=max(forward.maximum,reverse.maximum)
                guard upper<=0.0105 else {return ("walkLimit",nil)}
            }
            if let reason=s.matchFailure(x,y,a,length,width) {return (reason,nil)}
            return (mode,upper)
        }

        static func proof(_ a:PKStroke,_ b:PKStroke,_ x:CGPath,_ y:CGPath,
                          _ budget:CGFloat,_ step:Step)->CGFloat? {
            #if SIM_CHECK
            if case .inverse = step {return proof(b,a,y,x,budget,.next)}
            if case .fromStart(let n)=step,!(1...4).contains(n) {return nil}
            #endif
            let result=evaluate(a,b,x,y,budget)
            #if SIM_CHECK
            PartialMaskProbe.captureEdge(result.code,result.upper)
            #endif
            return result.upper
        }
    }

    // Express lines and quadratics in the cubic Bernstein basis. The maximum
    // control-point difference bounds the entire corresponding curve since
    // the four coefficients are nonnegative and sum to one. Work only on
    // mismatched marker masks, cap work and require every contour to match.
    private struct MaskEdge {
        let start,u,v,end:CGPoint
        let line:Bool
        init(_ start:CGPoint,_ u:CGPoint,_ v:CGPoint,_ end:CGPoint,line:Bool=false) {
            self.start=start;self.u=u;self.v=v;self.end=end;self.line=line
        }
        static func mix(_ a:CGPoint,_ b:CGPoint,_ t:CGFloat)->CGPoint {
            CGPoint(x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t)
        }
        static func distance(_ a:CGPoint,_ b:CGPoint)->CGFloat {hypot(a.x-b.x,a.y-b.y)}
        static func straight(_ a:CGPoint,_ b:CGPoint)->Self {
            Self(a,mix(a,b,1/3),mix(a,b,2/3),b,line:true)
        }
        func error(_ other:Self)->CGFloat {
            max(Self.distance(start,other.start),Self.distance(u,other.u),
                Self.distance(v,other.v),Self.distance(end,other.end))
        }
        // A genuine subdivision must share its join and both de Casteljau
        // control nets. An extra notch, doubled-back edge or hole is not a split.
        func divided(_ l:Self,_ r:Self)->CGFloat? {
            guard line==l.line,line==r.line,l.end==r.start else {return nil}
            let p=Self.distance(l.v,l.end),q=Self.distance(r.start,r.u)
            guard p>0,q>0 else {return nil}
            let t=p/(p+q)
            let a=Self.mix(start,u,t),b=Self.mix(u,v,t),c=Self.mix(v,end,t)
            let d=Self.mix(a,b,t),e=Self.mix(b,c,t),k=Self.mix(d,e,t)
            if line,Self.distance(k,l.end)>0.0000001 {return nil}
            return max(l.error(Self(start,a,d,k)),r.error(Self(k,e,c,end)))
        }

        static func contours(_ path:CGPath,_ transform:CGAffineTransform)->[[Self]]? {
            var result=[[Self]](),ring=[Self]()
            var at:CGPoint?=nil,origin:CGPoint?=nil,valid=true,count=0
            func finish() {
                guard let start=origin,let p=at else {return}
                if p != start {ring.append(straight(p,start))}
                if ring.isEmpty {valid=false}
                result.append(ring)
                ring=[];at=nil;origin=nil
            }
            path.applyWithBlock { element in
                count+=1
                guard valid,count<=4096 else {valid=false;return}
                let e=element.pointee
                func point(_ i:Int)->CGPoint {
                    let p=e.points[i].applying(transform)
                    if !p.x.isFinite || !p.y.isFinite {valid=false}
                    return p
                }
                switch e.type {
                case .moveToPoint:
                    finish()
                    at=point(0);origin=at
                case .closeSubpath:finish()
                case .addLineToPoint:
                    guard let p=at else {valid=false;return}
                    let q=point(0)
                    if p != q {ring.append(straight(p,q))}
                    at=q
                case .addQuadCurveToPoint:
                    guard let p=at else {valid=false;return}
                    let c=point(0),q=point(1)
                    ring.append(Self(p,mix(p,c,2/3),mix(q,c,2/3),q));at=q
                case .addCurveToPoint:
                    guard let p=at else {valid=false;return}
                    let q=point(2)
                    ring.append(Self(p,point(0),point(1),q));at=q
                @unknown default:valid=false
                }
            }
            finish()
            return valid && !result.isEmpty ? result:nil
        }

        static func deviation(_ x:CGPath,_ y:CGPath,_ a:CGAffineTransform,_ b:CGAffineTransform,
                              limit:CGFloat)->CGFloat? {
            guard let lhs=contours(x,a),let rhs=contours(y,b),lhs.count==rhs.count else {return nil}
            func match(_ left:[Self],_ right:[Self])->CGFloat? {
                var maximum:CGFloat=0
                guard let first=left.first,
                      let offset=right.firstIndex(where:{distance($0.start,first.start)<=limit}) else {return nil}
                var i=0,j=0
                func edge(_ n:Int)->Self {right[(n+offset)%right.count]}
                while i<left.count && j<right.count {
                    let l=left[i],r=edge(j)
                    if distance(l.end,r.end)<=limit {
                        maximum=max(maximum,l.error(r))
                        i+=1;j+=1
                    } else if j+1<right.count,distance(l.end,edge(j+1).end)<=limit,
                              let d=l.divided(r,edge(j+1)) {
                        maximum=max(maximum,d)
                        i+=1;j+=2
                    } else if i+1<left.count,distance(left[i+1].end,r.end)<=limit,
                              let d=r.divided(l,left[i+1]) {
                        maximum=max(maximum,d)
                        i+=2;j+=1
                    } else {return nil}
                }
                return i==left.count && j==right.count ? maximum:nil
            }
            var maximum:CGFloat=0
            for (left,right) in zip(lhs,rhs) {
                // A subdivision may make the first point internal on one
                // side. A single filled ring also permits reversed traversal.
                var delta=match(left,right) ?? match(right,left)
                if delta==nil,lhs.count==1 {
                    let flipped=right.reversed().map{Self($0.end,$0.v,$0.u,$0.start,line:$0.line)}
                    delta=match(left,flipped) ?? match(flipped,left)
                }
                guard let delta else {return nil}
                maximum=max(maximum,delta)
            }
            return maximum
        }
    }

    // Compare in paper space with the original tolerances for native rounding.
    private static func equivalentLine(_ a:PKStroke,_ b:PKStroke,kind:PKInkingTool.InkType)->Bool {
        guard let u=a.ink.color.inkComponents,let v=b.ink.color.inkComponents,
              u.rgb==v.rgb,abs(u.alpha-v.alpha)<0.005,a.path.count==b.path.count else {return false}
        let ta=a.transform,tb=b.transform
        guard abs(ta.a-tb.a)<0.0001,abs(ta.b-tb.b)<0.0001,
              abs(ta.c-tb.c)<0.0001,abs(ta.d-tb.d)<0.0001,
              abs(ta.tx-tb.tx)<0.05,abs(ta.ty-tb.ty)<0.05 else {return false}
        let sa=hypot(ta.a,ta.b),sb=hypot(tb.a,tb.b)
        for (p,q) in zip(a.path,b.path) {
            let x=p.location.applying(ta),y=q.location.applying(tb)
            let w=InkCodec.paperWidth(p.size.width,kind:kind)*sa
            let z=InkCodec.paperWidth(q.size.width,kind:kind)*sb
            guard hypot(x.x-y.x,x.y-y.y)<=0.18,abs(w-z)<=0.05,
                  abs(p.size.height-q.size.height)<=0.05,abs(p.opacity-q.opacity)<=0.005,
                  abs(p.force-q.force)<=0.01 else {return false}
        }
        return true
    }

    #if SIM_CHECK
    private static func name(_ kind:PKInkingTool.InkType)->String {
        switch kind {
        case .monoline:return "monoline"
        case .pen:return "pen"
        case .marker:return "marker"
        default:return "other"
        }
    }
    static func summary(_ strokes:[PKStroke])->String {
        let first=strokes.prefix(3).map { s in
            let mask=s.mask==nil ? "0":"1"
            return "\(name(s.ink.inkType))/path=\(s.path.count)/mask=\(mask)"
        }
        return "n=\(strokes.count) "+first.joined(separator:",")
    }
    static func label(_ fault:Fault)->String {
        switch fault {
        case .decode:return "decode"
        case .count:return "count"
        case .path:return "empty-path"
        case .kind(let a,let b):return "type "+name(a)+"->"+name(b)
        case .mask:return "mask-lost"
        case .geometry:return "line-geometry"
        case .brush:return "brush-binding"
        }
    }
    // Diagnostic only, when no exact correspondence could be proved. Report
    // the largest nearest-sample distance in both directions, in paper units.
    // Different segmentations can give a nonzero value even for equal shapes.
    static func sampleGap(_ a:PKStroke,_ b:PKStroke)->(CGFloat,CGFloat)? {
        func points(_ s:PKStroke)->[CGPoint]? {
            guard let mask=s.mask,let rings=MaskEdge.contours(mask.cgPath,s.transform) else {return nil}
            var points=[CGPoint]()
            for ring in rings {
                for e in ring {
                    let n=e.line ? 1:16
                    guard points.count+n<=512 else {return nil}
                    for i in 0..<n {
                        let t=CGFloat(i)/CGFloat(n)
                        let p=MaskEdge.mix(e.start,e.u,t),q=MaskEdge.mix(e.u,e.v,t),r=MaskEdge.mix(e.v,e.end,t)
                        points.append(MaskEdge.mix(MaskEdge.mix(p,q,t),MaskEdge.mix(q,r,t),t))
                    }
                }
            }
            return points
        }
        func gap(_ from:[CGPoint],_ to:[CGPoint])->CGFloat {
            var maximum:CGFloat=0
            for p in from {
                var nearest=CGFloat.infinity
                for q in to {nearest=min(nearest,MaskEdge.distance(p,q))}
                maximum=max(maximum,nearest)
            }
            return maximum
        }
        guard let x=points(a),let y=points(b) else {return nil}
        return (gap(x,y),gap(y,x))
    }
    private static let logLock=NSLock()
    static func maskLog(_ text:String,start:Bool=false) throws {
        logLock.lock()
        defer {logLock.unlock()}
        let url=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
            .appendingPathComponent("ink-mask.txt")
        let before:String
        if start {before=""}
        else {before=try String(contentsOf:url,encoding:.utf8)}
        let pass="MASK-SUITE PASS\n",fail="MASK-SUITE FAIL\n"
        var result=before+text+"\n"
        if text.hasPrefix("LIVE "),before.hasSuffix(pass) || before.hasSuffix(fail) {
            result=String(before.dropLast(pass.count))+text+"\n"+fail
        }
        let conflict=before.contains("\nLIVE ") && result.hasSuffix(pass)
        if conflict {result=String(result.dropLast(pass.count))+fail}
        try result.write(to:url,atomically:true,encoding:.utf8)
        if conflict {throw Fault.mask}
    }

    // The actual bound comparison is distinct from a new raw decode in
    // ink-archive.txt. Only the positive save path reports a live failure.
    private static func recordBoundMaskFailure(_ source:[PKStroke],_ bound:[PKStroke],reverse:Bool?) {
        let lane=reverse.map{$0 ? "inverse":"forward"} ?? "single"
        for i in source.indices where bound.indices.contains(i) {
            let report=compareMask(source[i],bound[i])
            if !report.accepted {
                let details=maskDetails(source[i],bound[i])
                try? maskLog("LIVE "+lane+" index=\(i) "+details)
                return
            }
        }
        try? maskLog("LIVE "+lane+" mismatch-not-repeatable")
    }

    // Only simulator diagnostics need serialization. Keep the first evidence even when a later
    // UI action surfaces only a generic preflight error. No ink or identifiers.
    private static func record(_ reverse:Bool?,_ stage:String) {
        logLock.lock()
        defer {logLock.unlock()}
        let lane=reverse.map{$0 ? "inverse":"forward"} ?? "single"
        let url=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
            .appendingPathComponent("ink-archive.txt")
        let log=(try? String(contentsOf:url,encoding:.utf8)) ?? ""
        if log.utf8.count < (stage.hasPrefix("verified") ? 2048:8192) {
            try? (log+lane+" "+stage+"\n").write(to:url,atomically:true,encoding:.utf8)
        }
    }
    #endif
}

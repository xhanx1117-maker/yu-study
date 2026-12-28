import UIKit
import PencilKit

// A closed path is a list of directed edges. Each entry stores the start
// and any controls; the next entry supplies its endpoint. Never flatten
// curves, drop a vertex, reverse a ring or infer winding from the bounds.
struct InkMaskAlignment {
    private struct Ring {
        var edges=[[CGPoint]]()
        var implicit=false
    }
    private var rings=[Ring]()
    private let evenOdd:Bool
    let points:[CGPoint]

    init?(_ mask:UIBezierPath,limit:Int=16384) {
        var list=[Ring](),ring=Ring(),count=0
        var here:CGPoint?,start:CGPoint?,valid=true
        mask.cgPath.applyWithBlock { item in
            guard valid,count<=limit else {valid=false;return}
            let e=item.pointee
            switch e.type {
            case .moveToPoint:
                guard start==nil,list.count<128 else {valid=false;return}
                start=e.points[0];here=start
            case .closeSubpath:
                guard let first=start,let last=here else {valid=false;return}
                if last != first {
                    ring.edges.append([last]);ring.implicit=true;count+=1
                }
                guard ring.edges.count>=2 else {valid=false;return}
                list.append(ring)
                ring=Ring();start=nil;here=nil
            case .addLineToPoint,.addQuadCurveToPoint,.addCurveToPoint:
                guard let p=here else {valid=false;return}
                let n=e.type == .addCurveToPoint ? 2:(e.type == .addQuadCurveToPoint ? 1:0)
                var controls=[p]
                for i in 0..<n {controls.append(e.points[i])}
                here=e.points[n]
                ring.edges.append(controls);count+=controls.count
            @unknown default:valid=false
            }
        }
        guard valid,start==nil,count<=limit,!list.isEmpty else {return nil}
        rings=list
        evenOdd=mask.usesEvenOddFillRule
        points=list.flatMap{$0.edges.flatMap{$0}}
        guard points.allSatisfy({Float($0.x).isFinite && Float($0.y).isFinite}) else {return nil}
    }

    // A neighbourhood is used only to track scratch vertices. The final
    // archive and its nib-bound read both use zero, on every coordinate.
    func aligned(_ mask:UIBezierPath,exact:Bool)->[CGPoint]? {
        guard mask.usesEvenOddFillRule==evenOdd,
              let other=Self(mask,limit:points.count),other.points.count==points.count,
              other.rings.count==rings.count else {return nil}
        let radius:CGFloat=exact ? 0:0.065
        func near(_ p:CGPoint,_ q:CGPoint)->Bool {
            abs(p.x-q.x)<=radius && abs(p.y-q.y)<=radius
        }
        var remaining=Set(other.rings.indices),answer=[CGPoint]()
        var work=points.count*256
        for ring in rings {
            guard !Task.isCancelled else {return nil}
            let a=ring.edges
            var match:(Int,Int)?
            for j in remaining {
                let b=other.rings[j].edges
                guard a.count==b.count else {continue}
                for offset in b.indices {
                    work-=1
                    guard work>=0 else {return nil}
                    if !near(a[0][0],b[offset][0]) {continue}
                    var equal=true
                    for k in a.indices {
                        work-=1
                        guard work>=0 else {return nil}
                        let l=a[k],r=b[(k+offset)%b.count]
                        if l.count != r.count || !l.indices.allSatisfy({near(l[$0],r[$0])}) {
                            equal=false;break
                        }
                    }
                    if equal {
                        guard match==nil else {return nil}
                        match=(j,offset)
                    }
                }
            }
            guard let (j,offset)=match else {return nil}
            remaining.remove(j)
            let b=other.rings[j].edges
            for k in b.indices {answer.append(contentsOf:b[(k+offset)%b.count])}
        }
        return remaining.isEmpty ? answer:nil
    }

    private func path(_ p:[CGPoint])->UIBezierPath {
        let out=CGMutablePath()
        var i=0
        for ring in rings {
            let first=p[i]
            out.move(to:first)
            for k in ring.edges.indices {
                let n=ring.edges[k].count,last=k==ring.edges.count-1
                let end=last ? first:p[i+n]
                if n==3 {out.addCurve(to:end,control1:p[i+1],control2:p[i+2])}
                else if n==2 {out.addQuadCurve(to:end,control:p[i+1])}
                else if !last || !ring.implicit {out.addLine(to:end)}
                i+=n
            }
            out.closeSubpath()
        }
        let result=UIBezierPath(cgPath:out)
        result.usesEvenOddFillRule=evenOdd
        return result
    }

    // One isolated PK round trip for all rejected strokes, never a loop
    // re-encoding the page. A per-axis match is only a proposed preimage.
    // No independence of axes, vertices or strokes is assumed at acceptance.
    struct Search {
        private struct Job {
            let index:Int,shape:InkMaskAlignment,range:Range<Int>
        }
        private var jobs=[Job](),samples=[PKStroke](),inputs=[[CGPoint]]()
        private var capacity=16384,pathLimit=65536
        private var identified=true
        init() {}

        mutating func add(_ index:Int,_ a:PKStroke,_ b:PKStroke,_ prior:PKStroke?) throws ->Bool {
            guard jobs.count<64,a.path.count<=pathLimit,let x=a.mask,let y=b.mask,
                  let shape=InkMaskAlignment(x,limit:capacity) else {return false}
            capacity-=shape.points.count;pathLimit-=a.path.count
            let start=samples.count
            let observed=shape.aligned(y,exact:false)
            #if SIM_CHECK
            PartialEraseChecks.measure(index,"initial",shape.points,observed)
            #endif
            // Cover both signed truncation and rounding without relying on
            // either. Even a perfect setter result cannot authorize a save.
            for step:CGFloat in [0.005,-0.005,0.015,-0.015,0.025,-0.025,0] {
                try Task.checkCancellation()
                func centre(_ v:CGFloat)->CGFloat {
                    if step==0 {return v}
                    let base=(v*100).rounded()/100
                    return base+(v<0 ? -step:step)
                }
                let p=shape.points.map{CGPoint(x:centre($0.x),y:centre($0.y))}
                var stroke=a
                stroke.mask=shape.path(p)
                #if SIM_CHECK
                if step==0.005 {
                    let formed=stroke.mask.flatMap{shape.aligned($0,exact:false)}
                    PartialEraseChecks.measure(index,"centreSetter",shape.points,formed)
                }
                #endif
                samples.append(stroke);inputs.append(p)
            }
            if let prior {
                samples.append(prior);inputs.append([])
            }
            jobs.append(Job(index:index,shape:shape,range:start..<samples.count))
            if observed==nil {identified=false}
            return true
        }

        func resolve(_ source:[PKStroke],_ copy:inout [PKStroke]) throws ->Bool {
            try Task.checkCancellation()
            guard !samples.isEmpty else {return false}
            let bytes=PKDrawing(strokes:samples).dataRepresentation()
            try Task.checkCancellation()
            guard !bytes.isEmpty,let decoded=(try? PKDrawing(data:bytes))?.strokes,
                  decoded.count==samples.count else {return false}
            var complete=true
            for job in jobs {
                try Task.checkCancellation()
                let shape=job.shape,target=shape.points
                var input=target,found=[Int](repeating:0,count:target.count)
                var whole:PKStroke?
                for i in job.range {
                    let result=decoded[i].mask.flatMap{shape.aligned($0,exact:false)}
                    #if SIM_CHECK
                    if i==job.range.lowerBound {
                        PartialEraseChecks.measure(job.index,"centreRaw",target,result)
                    }
                    #endif
                    guard let values=result else {continue}
                    if values==target {whole=samples[i];break}
                    guard !inputs[i].isEmpty else {continue}
                    for k in target.indices {
                        if (found[k] & 1)==0,values[k].x==target[k].x {
                            input[k].x=inputs[i][k].x;found[k] |= 1
                        }
                        if (found[k] & 2)==0,values[k].y==target[k].y {
                            input[k].y=inputs[i][k].y;found[k] |= 2
                        }
                    }
                }
                let missing=whole==nil ? found.reduce(0){$0 + 2 - $1.nonzeroBitCount}:0
                #if SIM_CHECK
                PartialEraseChecks.unmatched(job.index,missing)
                #endif
                if let whole {copy[job.index]=whole}
                else if missing==0 {
                    var s=source[job.index]
                    s.mask=shape.path(input)
                    copy[job.index]=s
                } else {complete=false}
            }
            return identified && complete
        }
    }
}

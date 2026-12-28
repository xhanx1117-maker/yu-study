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

    // A neighbourhood is used only to relate the embedded native mask.
    // The restored and nib-bound masks require zero on every coordinate.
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

    // Persist directed commands, never a sampled outline or raster. An edge
    // carries its start point and 0/1/2 controls, ending at the next start.
    func write(to writer:inout InkMaskEnvelope.Writer) {
        writer.byte(evenOdd ? 1:0)
        writer.count(rings.count)
        for ring in rings {
            writer.byte(ring.implicit ? 1:0)
            writer.count(ring.edges.count)
            for edge in ring.edges {
                writer.byte(UInt8(edge.count))
                for p in edge {writer.scalar(p.x);writer.scalar(p.y)}
            }
        }
    }

    init(reading reader:inout InkMaskEnvelope.Reader,remaining:inout Int) throws {
        evenOdd=try reader.flag()
        let count=try reader.count(1...128)
        var all=[CGPoint](),list=[Ring]()
        for _ in 0..<count {
            var ring=Ring()
            ring.implicit=try reader.flag()
            let edges=try reader.count(2...16384)
            guard edges<=remaining else {throw InkArchive.Fault.mask}
            for _ in 0..<edges {
                let n=Int(try reader.byte())
                guard (1...3).contains(n),n<=remaining else {throw InkArchive.Fault.mask}
                remaining-=n
                var edge=[CGPoint]()
                for _ in 0..<n {
                    let x=try reader.scalar(),y=try reader.scalar()
                    edge.append(CGPoint(x:x,y:y))
                }
                ring.edges.append(edge)
                all.append(contentsOf:edge)
            }
            guard !ring.implicit || ring.edges.last?.count==1 else {throw InkArchive.Fault.mask}
            list.append(ring)
        }
        rings=list
        points=all
    }

    func matches(_ stroke:PKStroke)->Bool {
        guard let mask=stroke.mask else {return false}
        return aligned(mask,exact:true) != nil
    }

    func restoring(_ stroke:PKStroke) throws ->PKStroke {
        guard stroke.mask != nil else {throw InkArchive.Fault.mask}
        if matches(stroke) {return stroke}
        // Only a setter input. Never store rounded coordinates in the attachment.
        func centre(_ v:CGFloat)->CGFloat {
            (v*100).rounded()/100+(v<0 ? -0.005:0.005)
        }
        let input=points.map{CGPoint(x:centre($0.x),y:centre($0.y))}
        var copy=stroke
        copy.mask=path(input)
        guard matches(copy) else {throw InkArchive.Fault.mask}
        return copy
    }
}

import UIKit
import PencilKit

extension InkCodec {
    // A longitudinal erasure can leave a real strip on one side of the
    // straightedge while removing its centre line in that area. Keep the actual
    // PencilKit stroke and mask. Only the portable copy needs a new axis.
    static func remainingMarkerBands(_ stroke:PKStroke,size:CGSize,diameter:CGFloat,
                                     centre:[(CGPoint,CGPoint)],width:CGFloat)->[StrokeLine] {
        let t=stroke.transform,xScale=hypot(t.a,t.b),yScale=hypot(t.c,t.d)
        guard centre.count<=64,stroke.ink.inkType == .marker,let mask=stroke.mask,
              let color=stroke.ink.color.inkComponents,color.alpha>0,
              let a=stroke.path.first?.location,let b=stroke.path.last?.location,
              size.width>0,size.height>0,size.width.isFinite,size.height.isFinite,
              xScale.isFinite,yScale.isFinite,xScale>0,yScale>0,diameter.isFinite,diameter>0,
              t.tx.isFinite,t.ty.isFinite,
              abs(t.a*t.c+t.b*t.d)<0.0001*xScale*yScale,
              abs(a.x)<0.35,b.x>1,b.x<10000,
              stroke.path.allSatisfy({abs($0.location.y)<0.35 &&
                  abs(paperWidth($0.size.width,kind:.marker)*xScale-diameter)<0.01}) else {return []}
        let margin=hypot(size.width,size.height)/20000+0.01
        let minimum=Pen.yellow.limits.lowerBound+2*margin
        let clearance=(width/2+margin)/xScale
        guard diameter/2>=minimum else {return []}
        if !centre.isEmpty {
            let extent=mask.cgPath.boundingBoxOfPath
            var start=max(a.x,extent.minX),gap:CGFloat=0
            let end=min(b.x,extent.maxX)
            for run in centre {
                gap=max(gap,min(end,run.0.x-clearance)-start)
                start=max(start,run.1.x+clearance)
            }
            guard max(gap,end-start)*xScale>minimum else {return []}
        }

        // Restrict the mask to the body of the original straight marker.
        // A hole, curved island or thin remnant that cannot be represented by
        // a real round stroke must never be bridged or thickened to fit.
        let body=CGRect(x:a.x,y:-diameter/(2*yScale),width:b.x-a.x,height:diameter/yScale)
        let shape=mask.cgPath.normalized(using:mask.usesEvenOddFillRule ? .evenOdd:.winding)
        let local=shape.intersection(CGPath(rect:body,transform:nil),using:.winding)
        var matrix=t
        guard !local.isEmpty,let paper=local.copy(using:&matrix) else {return []}
        var boxes=[CGRect](),box=CGRect.null
        local.applyWithBlock { element in
            guard boxes.count<=64 else {return}
            let e=element.pointee
            if e.type == .moveToPoint {
                if !box.isNull {boxes.append(box)}
                box = .null
            }
            if e.type == .closeSubpath {return}
            let end=e.type == .addCurveToPoint ? 2:(e.type == .addQuadCurveToPoint ? 1:0)
            let point=e.points[end]
            if box.isNull {box=CGRect(origin:point,size:.zero)}
            else {
                let x=min(box.minX,point.x),y=min(box.minY,point.y)
                box=CGRect(x:x,y:y,width:max(box.maxX,point.x)-x,height:max(box.maxY,point.y)-y)
            }
        }
        if !box.isNull {boxes.append(box)}
        guard (1...64).contains(boxes.count) else {return []}

        var result=[StrokeLine]()
        for band in boxes {
            // Existing centre segments already include round caps. Exclude
            // their full extent including worst-case coordinate rounding.
            if !centre.isEmpty && centre.contains(where:{ run in
                run.0.x-clearance<=band.maxX && run.1.x+clearance>=band.minX
            }) {continue}
            let span=band.width*xScale,thickness=band.height*yScale
            guard span>thickness,band.minY>0 || band.maxY<0 else {return []}
            let width=(min(32,thickness-2*margin)*100).rounded(.down)/100
            guard Pen.yellow.limits.contains(width) else {return []}
            let cap=(width/2+margin)/xScale
            var points=[Int](),ends=[CGPoint]()
            for x in [band.minX+cap,band.maxX-cap] {
                let p=CGPoint(x:x,y:band.midY).applying(t)
                guard p.x>=0,p.x<=size.width,p.y>=0,p.y<=size.height else {return []}
                let u=Int((p.x/size.width*10000).rounded()),v=Int((p.y/size.height*10000).rounded())
                points.append(contentsOf:[u,v])
                ends.append(CGPoint(x:CGFloat(u)*size.width/10000,y:CGFloat(v)*size.height/10000))
            }
            // Test the complete footprint *after* portable coordinate rounding.
            guard ends[0] != ends[1] else {return []}
            let path=CGMutablePath()
            path.addLines(between:ends)
            let footprint=path.copy(strokingWithWidth:width,lineCap:.round,lineJoin:.round,miterLimit:2,transform:.identity)
            guard !footprint.isEmpty,footprint.subtracting(paper,using:.winding).isEmpty else {return []}
            result.append(StrokeLine(tool:Pen.yellow.rawValue,width:width,points:points,rgb:color.rgb,alpha:color.alpha))
        }
        return result
    }
}

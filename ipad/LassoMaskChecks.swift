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
    }
}
#endif

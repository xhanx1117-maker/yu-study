import UIKit
import PencilKit

// After the initial hold only the tip moves. Do not re-fit a rotated line
// from the trailing arc and never replace its original point with a midpoint.
struct HeldLine {
    let start:CGPoint
    private(set) var tip:CGPoint
    private let lockedAt:CGPoint
    private let threshold:CGFloat
    private let jitter:CGFloat
    private var adjusting=false

    init(_ start:CGPoint,_ end:CGPoint,zoom:CGFloat,marker:Bool=false) {
        self.start=start
        lockedAt=end
        threshold=3.4/zoom
        jitter=marker ? 0.65/zoom:0
        let snap:CGFloat=(marker ? 1.25:9)/zoom
        let dx=abs(end.x-start.x),dy=abs(end.y-start.y)
        if dy<min(snap,dx*0.062) {tip=CGPoint(x:end.x,y:start.y)}
        else if dx<min(snap,dy*0.062) {tip=CGPoint(x:start.x,y:end.y)}
        else {tip=end}
    }
    mutating func drag(_ p:CGPoint) {
        // Resting pressure jitters slightly. Once intentionally dragged there
        // is no angle magnet, even when passing the start or crossing 0°.
        if !adjusting && hypot(p.x-lockedAt.x,p.y-lockedAt.y)<threshold {return}
        if adjusting && jitter>0 && hypot(p.x-tip.x,p.y-tip.y)<jitter {return}
        adjusting=true
        tip=p
    }
    func stroke(_ width:CGFloat,ink:PKInk)->PKStroke {
        // Keep collinear control points for predictable selection and partial
        // erasing. Corrected lines have constant width even when pressure
        // varies during a hold. Freehand ink keeps its original pressure.
        let dx=tip.x-start.x,dy=tip.y-start.y
        let count=max(4,min(512,Int(ceil(hypot(dx,dy)/5))))
        var dots=[start]
        dots.reserveCapacity(count+1)
        for i in 1..<count {
            let k=CGFloat(i)/CGFloat(count)
            dots.append(CGPoint(x:start.x+k*dx,y:start.y+k*dy))
        }
        dots.append(tip)
        let brush=ink.inkType == .marker ? ink:PKInk(.monoline,color:ink.color)
        return InkCodec.stroke(dots,pen:Pen(brush),width:width,ink:brush)
    }
}

enum StraightInk {
    static let delay=0.36
    static func fit(_ points:[CGPoint],width:CGFloat,zoom:CGFloat,held:Bool,marker:Bool=false)->HeldLine? {
        guard zoom.isFinite,zoom>0,points.count>=2,let start=points.first,let end=points.last else {return nil}
        let dx=end.x-start.x,dy=end.y-start.y
        let distance=hypot(dx,dy)
        guard distance*zoom>=30,distance>max(width*1.25,6) else {return nil}
        let penLimit=held ? min(22/zoom,max(6/zoom,0.085*distance)):min(14/zoom,max(4/zoom,0.059*distance))
        let limit=marker ? min(penLimit,min((held ? 6:2.5)/zoom,width*(held ? 0.45:0.2))):penLimit
        var last=start,length:CGFloat=0,along:CGFloat=0
        for p in points {
            let x=p.x-start.x,y=p.y-start.y
            let projection=(dx*x+dy*y)/distance
            guard abs(dy*x-dx*y)<=distance*limit,projection>=along-limit else {return nil}
            along=max(along,projection)
            length+=hypot(p.x-last.x,p.y-last.y)
            last=p
        }
        guard length<=distance*1.33 else {return nil}
        return HeldLine(start,end,zoom:zoom,marker:marker)
    }
    static func finish(_ stroke:PKStroke,width:CGFloat,zoom:CGFloat,held:Bool,marker:Bool)->PKStroke? {
        let highlight=marker && stroke.ink.inkType == .marker
        guard held || highlight,stroke.mask==nil,stroke.transform.isIdentity,
              stroke.path.count>2 || (highlight && stroke.path.count==2) else {return nil}
        let points=stroke.path.map{$0.location}
        if let line=fit(points,width:width,zoom:zoom,held:held,marker:highlight) {
            return line.stroke(width,ink:stroke.ink)
        }
        guard highlight else {return nil}
        return markerBand(points,ink:stroke.ink,width:width,zoom:zoom)
    }

    // A gently uneven underline should not jump to the chord on lift.
    // Keep the endpoints and direction, damping only small transverse noise.
    // Do not reconstruct handwriting, loops, sharp corners or long paths.
    private static func markerBand(_ points:[CGPoint],ink:PKInk,width:CGFloat,zoom:CGFloat)->PKStroke? {
        guard zoom.isFinite,zoom>0,width.isFinite,width>0,(5...512).contains(points.count),
              let start=points.first,let end=points.last else {return nil}
        let dx=end.x-start.x,dy=end.y-start.y,distance=hypot(dx,dy)
        guard distance*zoom>=30,distance>width*1.25 else {return nil}
        let c=dx/distance,s=dy/distance
        let bound=min(width*0.08,0.8/zoom)
        var band=points
        for i in 1..<points.count {
            let a=points[i-1],p=points[i]
            let step=(p.x-a.x)*c+(p.y-a.y)*s
            let across=(p.y-a.y)*c-(p.x-a.x)*s
            let offset=(p.y-start.y)*c-(p.x-start.x)*s
            guard step>=0,abs(across)<=max(1.5/zoom,step*0.65),
                  abs(offset)<=min(14/zoom,width) else {return nil}
            guard i+1<points.count else {continue}
            let next=points[i+1]
            let span=(next.x-a.x)*c+(next.y-a.y)*s
            guard span>0 else {continue}
            let chord=((next.y-a.y)*c-(next.x-a.x)*s)*step/span
            let correction=max(-bound,min(bound,(chord-across)*0.5))
            band[i]=CGPoint(x:p.x-s*correction,y:p.y+c*correction)
        }
        let stroke=InkCodec.stroke(band,pen:.yellow,width:width,ink:ink)
        if stroke.mask != nil {return stroke}
        let center=CGMutablePath()
        center.addLines(between:band)
        let outline=center.copy(strokingWithWidth:width,lineCap:.round,lineJoin:.round,miterLimit:2,transform:.identity)
        return PKStroke(ink:ink,path:stroke.path,transform:.identity,mask:UIBezierPath(cgPath:outline))
    }
}

// Observe without delaying or cancelling PencilKit. A timer is necessary
// because a stationary pencil can go quiet until the next move or lift.
final class StrokeClock:UIGestureRecognizer {
    weak var tile:PaperTile?
    private var points=[CGPoint]()
    private var changed:TimeInterval=0
    private var last=CGPoint.zero
    private var scale:CGFloat=1
    private var generation=0
    private var armed=false
    private var listening=false
    private(set) var stopped=false
    override func canPrevent(_ other:UIGestureRecognizer)->Bool {false}
    override func canBePrevented(by other:UIGestureRecognizer)->Bool {false}
    override func touchesBegan(_ touches:Set<UITouch>,with event:UIEvent) {
        stop()
        stopped=false
        guard let t=touches.first,let tile,let host=tile.owner,host.showInk,!host.busy else {state = .failed;return}
        host.pencilActivity(tile,point:tile.pagePoint(t))
        guard host.pens.mode == .write,host.pens.tool != .eraser,
              (host.pens.tool == .yellow ? host.pens.markerLine : host.pens.holdLine) else {
            state = .failed;return
        }
        scale=host.effectiveScale
        listening=true
        last=tile.tip(t)
        points.append(last)
        changed=t.timestamp
    }
    private func arm(_ interval:TimeInterval) {
        let key=generation
        armed=true
        DispatchQueue.main.asyncAfter(deadline:.now()+interval) { [weak self] in
            guard let self,key==self.generation,self.listening,let tile=self.tile,let owner=tile.owner else {return}
            let remaining=StraightInk.delay-(ProcessInfo.processInfo.systemUptime-self.changed)
            if remaining>0.005 {self.arm(min(StraightInk.delay,remaining));return}
            self.armed=false
            guard tile.writing,let line=StraightInk.fit(self.points,width:owner.pens.width,zoom:self.scale,
                held:true,marker:owner.pens.isMarker) else {return}
            self.stopped=tile.lockLine(line,points:self.points)
        }
    }
    private func update(_ t:UITouch,final:Bool=false) {
        guard listening,let tile,let first=points.first else {return}
        let point=tile.tip(t)
        if tile.lineLocked {
            if !final {tile.rotateLine(point)}
            return
        }
        if hypot(point.x-last.x,point.y-last.y)*scale>3.4 {
            changed=t.timestamp;last=point
        }
        if final {stopped=t.timestamp-changed>=StraightInk.delay;return}
        if let p=points.last,hypot(point.x-p.x,point.y-p.y)*scale>=1.1 {
            if points.count>=3072 {stop();return}
            points.append(point)
            if !armed && hypot(point.x-first.x,point.y-first.y)*scale>=30 {arm(StraightInk.delay)}
        }
    }
    override func touchesMoved(_ touches:Set<UITouch>,with event:UIEvent) {
        guard let t=touches.first else {return}
        for dot in event.coalescedTouches(for:t) ?? [t] {update(dot)}
    }
    override func touchesEnded(_ touches:Set<UITouch>,with event:UIEvent) {
        if let t=touches.first {update(t,final:true)}
        stop()
        state = .failed
    }
    override func touchesCancelled(_ touches:Set<UITouch>,with event:UIEvent) {
        stopped=false;stop();tile?.abortLine()
        state = .failed
    }
    private func stop() {
        listening=false;generation+=1;armed=false
        points.removeAll(keepingCapacity:true)
    }
    override func reset() {stop();super.reset()}
}

// Keep the live PencilKit canvas visible. Cover only the trail of the
// unfinished stroke, with the paper and committed ink at those locations.
// Older ink outside this narrow corridor never changes renderers.
@MainActor
final class RulerPreview {
    private(set) var line:HeldLine
    private let width:CGFloat
    private let ink:PKInk
    private let region:CGRect
    private let overlay=UIView()
    private let guide=CAShapeLayer()
    private let corridor=CAShapeLayer()
    private let trace=CGMutablePath()
    private let origin:CGPoint
    private let sample:CGFloat
    private var last:CGPoint
    init(line:HeldLine,tile:PaperTile,pad:PKCanvasView,prior:PKDrawing,pens:PenSettings,scale:CGFloat,
         points:[CGPoint]=[],hideTrail:Bool=true) {
        self.line=line
        width=pens.width
        ink=PKInk(pens.tool.kind,color:pens.color)
        region=tile.region
        sample=0.8/max(scale,0.01)
        let visible=tile.window.map{tile.convert($0.bounds,from:$0).insetBy(dx:-12,dy:-12).intersection(tile.bounds)} ?? tile.bounds
        let box=visible.isEmpty ? tile.bounds:visible
        let area=box.offsetBy(dx:region.minX,dy:region.minY)
        origin=area.origin
        last=line.start
        overlay.frame=box
        overlay.isUserInteractionEnabled=false
        if hideTrail {
            let patch=UIImageView(frame:overlay.bounds)
            patch.backgroundColor = .white
            let pixelScale=min(6,scale*tile.traitCollection.displayScale,sqrt(3600000/max(1,area.width*area.height)))
            patch.image=tile.restingInk(prior,area:area,scale:pixelScale)
            corridor.frame=overlay.bounds
            corridor.lineWidth=width*2+10/max(scale,0.01)
            corridor.lineCap = .round
            corridor.lineJoin = .round
            corridor.fillColor=nil
            corridor.strokeColor=UIColor.black.cgColor
            corridor.actions=["path":NSNull()]
            trace.move(to:local(line.start))
            for p in points {extend(p)}
            if points.count<2 {extend(line.tip)}
            corridor.path=trace
            patch.layer.mask=corridor
            overlay.addSubview(patch)
        }
        guide.fillColor=nil
        guide.lineWidth=width
        guide.lineCap = .round
        guide.strokeColor=pens.color.cgColor
        guide.actions=["path":NSNull(),"position":NSNull(),"bounds":NSNull()]
        guide.frame=overlay.bounds
        overlay.layer.addSublayer(guide)
        redraw()
        UIView.performWithoutAnimation {tile.insertSubview(overlay,aboveSubview:pad)}
    }
    private func local(_ p:CGPoint)->CGPoint { CGPoint(x:p.x-origin.x,y:p.y-origin.y) }
    private func extend(_ p:CGPoint) {
        if hypot(p.x-last.x,p.y-last.y)<sample {return}
        trace.addLine(to:local(p))
        last=p
    }
    private func redraw(){
        let p=CGMutablePath()
        p.move(to:local(line.start))
        p.addLine(to:local(line.tip))
        guide.path=p
    }
    func drag(_ p:CGPoint) {
        if corridor.path != nil {
            extend(p)
            corridor.path=trace
        }
        line.drag(p)
        redraw()
    }
    var committed:PKStroke {line.stroke(width,ink:ink)}
    func handOff()->PKStroke {
        // After pivoting, the final line can be outside the raw pencil trail.
        // Keep the translucent guide from stacking on the new native stroke.
        if ink.inkType == .marker && corridor.path != nil {
            trace.move(to:local(line.start))
            trace.addLine(to:local(line.tip))
            corridor.path=trace
        }
        return committed
    }
    func hide(){overlay.removeFromSuperview()}
}

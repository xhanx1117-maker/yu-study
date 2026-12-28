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
        if marker {
            guard let (a,b)=MarkerLine.endpoints(points,width:width,zoom:zoom,held:held) else {return nil}
            return HeldLine(a,b,zoom:zoom,marker:true)
        }
        let dx=end.x-start.x,dy=end.y-start.y
        let distance=hypot(dx,dy)
        guard distance*zoom>=30,distance>max(width*1.25,6) else {return nil}
        let limit=held ? min(22/zoom,max(6/zoom,0.085*distance)):min(14/zoom,max(4/zoom,0.059*distance))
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
        guard stroke.mask==nil else {return nil}
        if highlight {
            // Only a newly appended, unmasked stroke enters this path. The
            // canvas can record its control points in a local frame. Project
            // once and use the selected paper width, never a tapered nib size.
            let t=stroke.transform
            let determinant=t.a*t.d-t.b*t.c
            guard determinant.isFinite,abs(determinant)>0.000001,
                  (2...4096).contains(stroke.path.count) else {return nil}
            let points=stroke.path.map{$0.location.applying(t)}
            return fit(points,width:width,zoom:zoom,held:held,marker:true)?.stroke(width,ink:stroke.ink)
        }
        guard held,stroke.ink.inkType != .marker,stroke.transform.isIdentity,stroke.path.count>2 else {return nil}
        let points=stroke.path.map{$0.location}
        return fit(points,width:width,zoom:zoom,held:true)?.stroke(width,ink:stroke.ink)
    }
}

// Evidence of a real stroke is independent of both straightening switches.
// Never synthesize ink from these points. Only PencilKit supplies the stroke.
final class InkMotion {
    let start:CGPoint
    // The two recognizers may begin in either order. A recycled UITouch
    // must not transfer a number decision to the next pencil contact.
    let touchID:ObjectIdentifier?
    let timestamp:TimeInterval
    var routed=false
    var published=false
    private(set) var last:CGPoint
    private(set) var extent:CGRect
    private(set) var moved=false
    var cancelled=false
    init(_ start:CGPoint,touchID:ObjectIdentifier?=nil,timestamp:TimeInterval=0){
        self.start=start;last=start
        extent=CGRect(origin:start,size:.zero)
        self.touchID=touchID;self.timestamp=timestamp
    }
    func observe(_ p:CGPoint){
        if p != start {moved=true}
        last=p
        extent=extent.union(CGRect(origin:p,size:.zero))
    }
}

// PKCanvasView may publish a contact after tool-up or together with the
// next one. Keep its own settings and final pivot until the stroke arrives.
struct InkContact {
    let id=UUID()
    var motion:InkMotion?
    #if SIM_CHECK
    // The synthetic ordering probe owns its inputs. Never extend their lifetime.
    weak var observedStart:InkMotion?
    #endif
    var sawAppend=false
    // Only for a multi-component publication seen under this tool-down.
    var liveParts=[PKStroke]()
    var expectsStroke:Bool {sawAppend || pivot != nil || motion?.moved==true}
    let width,zoom:CGFloat
    let marker,enabled:Bool
    let began=Date()
    var ended=Date.distantFuture
    var held=false
    var pivot:PKStroke?

    @MainActor init(_ pens:PenSettings,zoom:CGFloat) {
        self.zoom=zoom
        width=pens.width
        marker=pens.tool == .yellow
        enabled=pens.tool == .yellow ? pens.markerLine:pens.holdLine
    }
    func finish(_ stroke:PKStroke)->PKStroke? {
        guard enabled,marker==(stroke.ink.inkType == .marker),stroke.mask==nil else {return nil}
        return pivot ?? StraightInk.finish(stroke,width:width,zoom:zoom,held:held,marker:marker)
    }
    func contains(_ stroke:PKStroke)->Bool {
        let date=stroke.path.creationDate
        return marker==(stroke.ink.inkType == .marker) && began<=date && date<=ended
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
    private var motion:InkMotion?
    private(set) var stopped=false
    override func canPrevent(_ other:UIGestureRecognizer)->Bool {false}
    override func canBePrevented(by other:UIGestureRecognizer)->Bool {false}
    override func touchesBegan(_ touches:Set<UITouch>,with event:UIEvent) {
        stop()
        motion=nil
        stopped=false
        guard let t=touches.first,let tile,let host=tile.owner,host.showInk,!host.busy else {state = .failed;return}
        host.pencilActivity(tile,point:tile.pagePoint(t))
        guard host.pens.mode == .write,host.pens.tool != .eraser else {
            state = .failed;return
        }
        motion=tile.observeInk(at:tile.tip(t),touchID:ObjectIdentifier(t),timestamp:t.timestamp)
        guard (host.pens.tool == .yellow ? host.pens.markerLine : host.pens.holdLine) else {return}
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
            // The sampling stride may exclude the last real movement before
            // the hold. Use that tip for the fit, never an extrapolated point.
            if owner.pens.isMarker,let end=self.motion?.last,end != self.points.last {
                self.points.append(end)
            }
            guard tile.writing,let line=StraightInk.fit(self.points,width:owner.pens.width,zoom:self.scale,
                held:true,marker:owner.pens.isMarker) else {return}
            self.stopped=tile.lockLine(line,points:self.points)
        }
    }
    private func update(_ t:UITouch,final:Bool=false) {
        guard let tile else {return}
        let point=tile.tip(t)
        motion?.observe(point)
        guard listening,let first=points.first else {return}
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
            if !armed && hypot(point.x-first.x,point.y-first.y)*scale>=(tile.owner?.pens.isMarker == true ? 16:30) {arm(StraightInk.delay)}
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
        if let motion {tile?.cancelInk(motion)}
        stopped=false;stop();tile?.abortLine()
        state = .failed
    }
    private func stop() {
        listening=false;generation+=1;armed=false
        points.removeAll(keepingCapacity:true)
    }
    override func reset() {motion=nil;stop();super.reset()}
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

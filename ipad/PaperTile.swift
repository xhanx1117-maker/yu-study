import UIKit
import PencilKit
import CoreGraphics

// Each render queue owns one Core Graphics document. Rendering a scaled visible
// patch after a zoom leaves the full page underneath it throughout the gesture.
final class PaperRenderer {
    private let queue=DispatchQueue(label:"yu.paper.pages",qos:.userInitiated)
    let source: Data
    private var document: CGPDFDocument?
    init(_ source:Data) { self.source=source }
    func render(page:Int, size:CGSize, rect:CGRect, crop:CGRect, scale:CGFloat, deliver:@escaping (UIImage?)->Void) -> DispatchWorkItem {
        let job=DispatchWorkItem { [weak self] in
            guard let self else {return}
            autoreleasepool {
                if self.document==nil, let provider=CGDataProvider(data:self.source as CFData) {
                    self.document=CGPDFDocument(provider)
                }
                guard let pdf=self.document?.page(at:page), rect.width>0,rect.height>0 else {
                    DispatchQueue.main.async { deliver(nil) };return
                }
                let format=UIGraphicsImageRendererFormat()
                format.opaque=true
                format.preferredRange = .standard
                let areaLimit=sqrt(9_000_000/max(1,rect.width*rect.height))
                format.scale=min(scale,areaLimit,7680/max(rect.width,rect.height))
                let renderer=UIGraphicsImageRenderer(size:rect.size,format:format)
                let image=renderer.image { context in
                    let c=context.cgContext
                    c.setFillColor(UIColor.white.cgColor)
                    c.fill(CGRect(origin:.zero,size:rect.size))
                    c.translateBy(x:-rect.minX,y:-rect.minY)
                    c.clip(to:crop)
                    c.translateBy(x:0,y:size.height)
                    c.scaleBy(x:1,y:-1)
                    c.concatenate(pdf.getDrawingTransform(.cropBox, rect:CGRect(origin:.zero,size:size), rotate:0,preserveAspectRatio:true))
                    c.interpolationQuality = .high
                    c.drawPDFPage(pdf)
                }
                DispatchQueue.main.async { deliver(image) }
            }
        }
        queue.async(execute:job)
        return job
    }
}

// XCTest cannot generate hardware Apple Pencil events. The simulator's
// isolated routing test substitutes direct input into this same recognizer.
private let inkTouchKind:UITouch.TouchType = {
    #if SIM_CHECK
    if ProcessInfo.processInfo.arguments.contains("-RouteProbe") {return .direct}
    #endif
    return .pencil
}()

// PencilKit gets ordinary handwriting immediately. Reserve only strokes
// starting on an answer target. A non-check gesture there is committed as ink.
final class NumberGesture: UIGestureRecognizer {
    weak var tile: PaperTile?
    private var dots=[CGPoint]()
    private var start: TimeInterval=0
    private var pen=Pen.black
    private var width:CGFloat=1
    private var factor:CGFloat=1
    private var tracking=false
    private let trail=CAShapeLayer()
    private let trace=UIBezierPath()
    override func touchesBegan(_ touches:Set<UITouch>,with event:UIEvent) {
        guard let t=touches.first,t.type == inkTouchKind,dots.isEmpty,let tile,let host=tile.owner,
              host.canMark,host.pens.tool.canAnswer,host.pens.automatic else { state = .failed;return }
        factor=host.effectiveScale
        let pt=tile.pagePoint(t)
        guard AnswerGesture.target(tile.anchors,pt,size:tile.size,scale:factor,loose:true) != nil else {state = .failed;return}
        start=t.timestamp
        tracking=true
        tile.active=true
        host.penDidBegin(tile.page)
        pen=host.pens.tool;width=host.pens.width
        state = .began
        trail.fillColor=nil;trail.strokeColor=pen.color.cgColor;trail.lineWidth=width
        trail.lineJoin = .round;trail.lineCap = .round
        trail.actions=["path":NSNull(),"position":NSNull(),"bounds":NSNull()]
        trail.frame=tile.bounds
        tile.layer.addSublayer(trail)
        add(pt)
    }
    private func add(_ point:CGPoint) {
        guard let tile,point != dots.last else {return}
        dots.append(point)
        let p=CGPoint(x:point.x-tile.region.minX,y:point.y-tile.region.minY)
        if dots.count==1 {trace.move(to:p)}else{trace.addLine(to:p)}
        trail.path=trace.cgPath
    }
    override func touchesMoved(_ touches:Set<UITouch>,with event:UIEvent) {
        guard let tile,let t=touches.first,!dots.isEmpty else {return}
        for value in event.coalescedTouches(for:t) ?? [t] {add(tile.pagePoint(value))}
        state = .changed
    }
    override func touchesEnded(_ touches:Set<UITouch>,with event:UIEvent) {
        guard let tile,let host=tile.owner,let t=touches.first,!dots.isEmpty else {state = .failed;return}
        add(tile.pagePoint(t))
        if let hit=AnswerGesture.match(tile.anchors,points:dots,duration:t.timestamp-start,size:tile.size,scale:factor),
           host.canMark {
            host.answer(hit.n,hit.choice,blue:pen == .sky)
        }else{
            let points=dots.map { CGPoint(x:min(max(tile.region.minX,$0.x),tile.region.maxX),
                                          y:min(max(tile.region.minY,$0.y),tile.region.maxY)) }
            tile.addInk(InkCodec.stroke(points,pen:pen,width:width))
        }
        state = .ended
    }
    override func touchesCancelled(_ touches:Set<UITouch>,with event:UIEvent) {state = .cancelled}
    override func reset() {
        if tracking {
            tile?.active=false
            tile?.owner?.penDidEnd()
            tracking=false
        }
        super.reset()
        trail.removeFromSuperlayer()
        trace.removeAllPoints()
        dots.removeAll(keepingCapacity:true)
    }
}

final class PaperTile: UIView, PKCanvasViewDelegate {
    weak var owner: BoardController?
    let cut:Cut
    let size:CGSize
    let region:CGRect
    let crop:CGRect
    let anchors:[OptionAnchor]
    private let base=UIImageView()
    private let detail=UIImageView()
    private let marks=UIView()
    private var lowJob:DispatchWorkItem?
    private var highJob:DispatchWorkItem?
    private var serial=0, detailSerial=0
    private(set) var canvas:PKCanvasView?
    fileprivate var active=false
    private var lastScale:CGFloat=1
    private var highRegion=CGRect.null
    private var highScale:CGFloat=0
    private var committed=PKDrawing()
    private var lastMark:[Int:Pick]=[:]
    private var renderedResults=false, hiddenMarks=false
    var page:Int { cut.page }
    var writing:Bool { active }
    var imageReady:Bool { base.image != nil }
    var live:Bool { canvas != nil }
    init(_ cut:Cut, _ size:CGSize, _ anchors:[OptionAnchor]) {
        self.cut=cut;self.size=size;self.anchors=anchors
        self.region=cut.frame.rect(size);self.crop=cut.crop.rect(size)
        super.init(frame:CGRect(origin:.zero,size:region.size))
        overrideUserInterfaceStyle = .light
        backgroundColor = .white
        clipsToBounds=true
        layer.cornerRadius=3
        marks.isUserInteractionEnabled=false
        for v in [base,detail,marks] { addSubview(v) }
        base.frame=bounds
        marks.frame=bounds
        base.layer.magnificationFilter = .linear
    }
    required init?(coder:NSCoder) {fatalError()}
    func pagePoint(_ touch:UITouch) -> CGPoint {
        let p=touch.location(in:self)
        return CGPoint(x:p.x+region.minX,y:p.y+region.minY)
    }
    func attach(_ owner:BoardController, renderer:PaperRenderer, drawing:PKDrawing, scale:CGFloat) {
        self.owner=owner
        if base.image==nil && lowJob==nil {
            let now=serial
            let initial=min(3.5,max(2.25,scale*2.15))
            lowJob=renderer.render(page:page,size:size,rect:region,crop:crop,scale:initial) { [weak self] image in
                guard let self,self.serial==now else { return }
                self.base.image=image
                self.lowJob=nil
                if image==nil {self.owner?.renderError(self.page)}
            }
        }
        if canvas != nil { return }
        let pad=PKCanvasView(frame:CGRect(origin:CGPoint(x:-region.minX,y:-region.minY),size:size))
        pad.overrideUserInterfaceStyle = .light
        pad.contentInsetAdjustmentBehavior = .never
        pad.backgroundColor = .clear
        pad.isOpaque=false
        pad.drawingPolicy = .pencilOnly
        #if SIM_CHECK
        if inkTouchKind == .direct {pad.drawingPolicy = .anyInput}
        #endif
        pad.isScrollEnabled=false
        pad.panGestureRecognizer.isEnabled=false
        pad.pinchGestureRecognizer?.isEnabled=false
        pad.showsVerticalScrollIndicator=false
        pad.showsHorizontalScrollIndicator=false
        pad.bounces=false
        pad.contentSize=size
        pad.drawingGestureRecognizer.allowedTouchTypes=[NSNumber(value:inkTouchKind.rawValue)]
        pad.tool=owner.pens.pencil
        pad.isRulerActive=false
        committed=drawing
        pad.drawing=drawing
        pad.delegate=self
        if !anchors.isEmpty {
            let route=NumberGesture(target:nil,action:nil)
            route.tile=self
            route.allowedTouchTypes=[NSNumber(value:inkTouchKind.rawValue)]
            route.requiresExclusiveTouchType=true
            route.delaysTouchesBegan=false
            route.delaysTouchesEnded=false
            pad.addGestureRecognizer(route)
            pad.drawingGestureRecognizer.require(toFail:route)
        }
        canvas=pad
        insertSubview(pad,belowSubview:marks)
        updateResolution(scale)
        paint()
    }
    func tune() {
        guard let owner, let pad=canvas else {return}
        pad.tool=owner.pens.pencil
    }
    func updateResolution(_ scale:CGFloat) {
        guard let pad=canvas,!active else {return}
        // Maintain 1:1 view resolution without changing the drawing coordinates.
        // No resizing while fingers are pinching or a tip is touching the glass.
        let z=min(3,max(1,(scale*4).rounded()/4))
        if abs(z-lastScale)<0.01 {return}
        lastScale=z
        UIView.performWithoutAnimation {
            pad.transform = .identity
            pad.bounds=CGRect(origin:.zero,size:CGSize(width:size.width*z,height:size.height*z))
            pad.center=CGPoint(x:size.width/2-region.minX,y:size.height/2-region.minY)
            pad.minimumZoomScale=1;pad.maximumZoomScale=4
            pad.setZoomScale(z, animated:false)
            // PKCanvasView is itself a scroll view. Its private zoom only
            // matches screen resolution. All finger gestures belong to
            // the whole paper stage, including after the canvas scale changes.
            pad.minimumZoomScale=z;pad.maximumZoomScale=z
            pad.panGestureRecognizer.isEnabled=false
            pad.pinchGestureRecognizer?.isEnabled=false
            pad.contentOffset = .zero
            pad.transform=CGAffineTransform(scaleX:1/z,y:1/z)
        }
    }
    func sharpen(_ renderer:PaperRenderer, visible:CGRect, zoom:CGFloat, displayScale:CGFloat) {
        guard canvas != nil,!visible.isEmpty,!active else {return}
        updateResolution(zoom)
        let scale=min(9,zoom*displayScale*1.1)
        let visible=visible.offsetBy(dx:region.minX,dy:region.minY).intersection(region)
        if scale<=2.25 {
            highJob?.cancel(); highJob=nil;detailSerial+=1
            detail.image=nil;highRegion = .null;highScale=0;return
        }
        if highRegion.contains(visible) && abs(highScale-scale)<0.17 {return}
        let rect=visible.insetBy(dx:-86/zoom,dy:-86/zoom).intersection(region)
        guard !rect.isEmpty else {return}
        highJob?.cancel()
        detailSerial+=1
        let now=detailSerial
        highJob=renderer.render(page:page,size:size,rect:rect,crop:crop,scale:scale) { [weak self] image in
            guard let self,self.detailSerial==now,let image else {return}
            self.highRegion=rect;self.highScale=scale
            self.detail.frame=rect.offsetBy(dx:-self.region.minX,dy:-self.region.minY)
            self.detail.image=image
            self.highJob=nil
        }
    }
    func detach() {
        guard !active else {return}
        serial+=1;detailSerial+=1
        lowJob?.cancel();highJob?.cancel();lowJob=nil;highJob=nil
        base.image=nil;detail.image=nil;highRegion = .null;highScale=0
        canvas?.delegate=nil;canvas?.removeFromSuperview();canvas=nil
        lastScale=1
        committed=PKDrawing()
        marks.layer.sublayers?.forEach { $0.removeFromSuperlayer() }
        lastMark=[:]
    }
    func addInk(_ stroke:PKStroke) {
        var drawing=committed
        drawing.strokes.append(stroke)
        apply(drawing)
        owner?.didDraw(page:page, value:drawing, origin:self)
    }
    func apply(_ drawing:PKDrawing) {
        guard let canvas,committed != drawing else {return}
        committed=drawing;canvas.drawing=drawing
    }
    func canvasViewDidBeginUsingTool(_ canvasView:PKCanvasView) {
        active=true
        owner?.penDidBegin(page)
    }
    func canvasViewDrawingDidChange(_ canvasView:PKCanvasView) {
        if !active { capture() }
    }
    func canvasViewDidEndUsingTool(_ canvasView:PKCanvasView) {
        active=false
        capture()
        owner?.penDidEnd()
    }
    func capture() {
        guard let canvas,committed != canvas.drawing else {return}
        committed=canvas.drawing
        owner?.didDraw(page:page,value:committed,origin:self)
    }
    func paint() {
        guard live,let owner,let paper=owner.paper else {return}
        var selected=[Int:Pick]()
        for a in anchors {
            if let mark=paper.marks[String(a.n)] { selected[a.n]=mark }
        }
        let results=paper.graded&&owner.showResults
        let hide=paper.graded && !owner.showResults
        if lastMark==selected && renderedResults==results && hiddenMarks==hide {return}
        lastMark=selected;renderedResults=results;hiddenMarks=hide
        CATransaction.begin();CATransaction.setDisableActions(true)
        defer { CATransaction.commit() }
        marks.layer.sublayers?.forEach{$0.removeFromSuperlayer()}
        for symbol in symbols(paper,show:owner.showResults) {
            switch symbol {
            case let .stroke(points,thickness,color):
                line(points,width:thickness,color:color)
            case let .number(p,r,choice,color):
                let disk=CALayer()
                disk.backgroundColor=color.cgColor
                disk.frame=CGRect(x:p.x-r,y:p.y-r,width:2*r,height:2*r)
                disk.cornerRadius=r
                let label=CATextLayer()
                label.contentsScale=4
                let font=UIFont.monospacedDigitSystemFont(ofSize:r*1.31,weight:.semibold)
                label.font=font;label.fontSize=font.pointSize
                label.frame=CGRect(x:0,y:r-font.lineHeight/2,width:2*r,height:font.lineHeight+1)
                label.string=String(choice)
                label.alignmentMode = .center
                label.foregroundColor=UIColor.white.cgColor
                disk.addSublayer(label)
                marks.layer.addSublayer(disk)
            }
        }
    }

    // A PDF copy and a live board share exactly the same masks and geometry.
    func symbols(_ paper:Paper,show:Bool)->[PaperSymbol] {
        let results=paper.graded && show
        if paper.graded && !show {return []}
        var out=[PaperSymbol]()
        for a in anchors {
            guard let mark=paper.marks[String(a.n)] else { continue }
            let v=a.center(size)
            let p=CGPoint(x:v.x-region.minX,y:v.y-region.minY)
            guard bounds.contains(p) else {continue}
            let w=a.w*size.width,h=a.h*size.height
            if a.choice>0 {
                let key=results && mark.wrong && mark.keys.contains(a.choice)
                if !key && mark.choice != a.choice {continue}
                let color:UIColor = key ? Pen.red.color : mark.blue ? Pen.sky.color : Pen.black.color
                let r=max(w,h)*0.56+0.35
                out.append(.number(p,r,a.choice,color))
            }else{
                if results && mark.wrong { out.append(.stroke([CGPoint(x:p.x-w*0.45,y:p.y+h*0.77),CGPoint(x:p.x+w*0.45,y:p.y-h*0.77)],2.6,Pen.red.color)) }
                if mark.doubt {
                    let s=max(4.4,min(7,h*0.54)), l=p.x-w*0.5-s-2
                    let x=l<s ? p.x:l, y=l<s ? p.y-h*0.6-s-1:p.y
                    let tip=CGPoint(x:x,y:y-s)
                    out.append(.stroke([tip,CGPoint(x:x-s,y:y+s*0.75),CGPoint(x:x+s,y:y+s*0.75),tip],1.6,UIColor(rgb:0xa0690e)))
                }
            }
        }
        return out
    }
    private func line(_ points:[CGPoint],width:CGFloat,color:UIColor) {
        let path=UIBezierPath();path.move(to:points[0])
        for p in points.dropFirst() {path.addLine(to:p)}
        let shape=CAShapeLayer()
        shape.path=path.cgPath;shape.fillColor=nil;shape.strokeColor=color.cgColor
        shape.lineWidth=width;shape.lineJoin = .round;shape.lineCap = .round
        marks.layer.addSublayer(shape)
    }
}

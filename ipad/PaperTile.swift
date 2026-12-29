import UIKit
import PencilKit
import CoreGraphics

// Each render queue owns one Core Graphics document. Rendering a scaled visible
// patch after a zoom leaves the full page underneath it throughout the gesture.
final class PaperRenderer {
    // Owned by the requesting tile, never by the render queue. A cancelled
    // work item may already be painting a PDF when the viewport moves.
    final class Interest {}
    private let queue=DispatchQueue(label:"yu.paper.pages",qos:.userInitiated)
    let source: Data
    private var document: CGPDFDocument?
    #if SIM_CHECK
    // Synthetic jobs can deliver in any order, including after cancellation.
    var intercept: ((Int,CGRect,@escaping (UIImage?)->Void)->DispatchWorkItem)?
    #endif
    init(_ source:Data) { self.source=source }
    func render(page:Int, size:CGSize, rect:CGRect, crop:CGRect, scale:CGFloat, foreground:Bool=false,
                interest:Interest?=nil,deliver:@escaping (UIImage?)->Void) -> DispatchWorkItem {
        #if SIM_CHECK
        if let intercept {return intercept(page,rect,deliver)}
        #endif
        let watched=interest != nil
        let cancelled:()->Bool={ [weak interest] in watched && interest==nil }
        let job=DispatchWorkItem { [weak self] in
            guard let self,!cancelled() else {return}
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
                if foreground {
                    let image=PaperForeground.render(pdf,size:size,rect:rect,crop:crop,scale:format.scale,cancelled:cancelled)
                    guard !cancelled() else {return}
                    DispatchQueue.main.async {deliver(image)}
                    return
                }
                let renderer=UIGraphicsImageRenderer(size:rect.size,format:format)
                let image=renderer.image { context in
                    let c=context.cgContext
                    c.setFillColor(UIColor.white.cgColor)
                    c.fill(CGRect(origin:.zero,size:rect.size))
                    SheetProjection.paint(pdf,in:c,size:size,rect:rect,crop:crop)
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
let inkTouchKind:UITouch.TouchType = {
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
    private var tint=UIColor.black
    private var width:CGFloat=1
    private var factor:CGFloat=1
    private var observation:InkMotion?
    fileprivate private(set) var tracking=false
    private var reading=false
    private let trail=CAShapeLayer()
    private let trace=UIBezierPath()
    func setGuiding(_ value:Bool) {trail.isHidden=value}
    override func touchesBegan(_ touches:Set<UITouch>,with event:UIEvent) {
        guard let t=touches.first,t.type == inkTouchKind,let tile,
              begin(tile.pagePoint(t),time:t.timestamp,tip:tile.tip(t),id:ObjectIdentifier(t))
        else {state = .failed;return}
        state = .began
    }
    private func begin(_ pt:CGPoint,time:TimeInterval,tip:CGPoint,id:ObjectIdentifier)->Bool {
        guard dots.isEmpty,let tile,let host=tile.owner,!host.busy,host.showInk,
              host.pens.mode == .write else {return false}
        reading=host.paper?.graded==true
        guard reading || (host.canMark && host.pens.tool.canAnswer && host.pens.automatic) else {return false}
        factor=host.effectiveScale
        guard let initial=AnswerGesture.target(tile.anchors,pt,size:tile.size,scale:factor,loose:!reading),
              !reading || (initial.choice==0 && host.pens.tool != .eraser && host.pens.tool != .yellow) else {return false}
        observation=tile.observeInk(at:tip,touchID:id,timestamp:time)
        start=time
        tracking=true
        tile.abortLine()
        tile.active=true
        host.penDidBegin(tile.page)
        pen=host.pens.tool;width=host.pens.width;tint=host.pens.color
        trail.fillColor=nil;trail.strokeColor=tint.cgColor;trail.lineWidth=width
        trail.lineJoin = .round;trail.lineCap = .round
        trail.actions=["path":NSNull(),"position":NSNull(),"bounds":NSNull()]
        trail.frame=tile.bounds
        tile.layer.addSublayer(trail)
        add(pt)
        return true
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
        guard let tile,let t=touches.first,finish(tile.pagePoint(t),time:t.timestamp)
        else {state = .failed;return}
        state = .ended
    }
    private func finish(_ point:CGPoint,time:TimeInterval)->Bool {
        guard let tile,let host=tile.owner,!dots.isEmpty else {return false}
        add(point)
        observation?.routed=true
        if let exact=tile.takeLine() {
            tile.addInk(exact,from:observation)
        } else if let hit=AnswerGesture.match(tile.anchors,points:dots,duration:time-start,size:tile.size,scale:factor),
           (host.canMark && !reading) || (reading && hit.choice==0) {
            if reading {
                DispatchQueue.main.async { [weak host] in host?.openReading(hit.n) }
            } else {
                host.answer(hit.n,hit.choice,blue:pen == .sky)
                #if SIM_CHECK
                tile.saveProbe?("number")
                #endif
            }
        }else{
            let points=dots.map { CGPoint(x:min(max(tile.region.minX,$0.x),tile.region.maxX),
                                          y:min(max(tile.region.minY,$0.y),tile.region.maxY)) }
            tile.addInk(InkCodec.stroke(points,pen:pen,width:width,ink:PKInk(pen.kind,color:tint)),from:observation)
        }
        return true
    }
    override func touchesCancelled(_ touches:Set<UITouch>,with event:UIEvent) {if tracking {tile?.abortLine()};state = .cancelled}
    override func reset() {
        endRoute()
        super.reset()
    }
    private func endRoute() {
        if tracking {
            tile?.finishNumber(observation)
            tracking=false
        }
        observation=nil
        trail.removeFromSuperlayer()
        trail.isHidden=false
        trace.removeAllPoints()
        dots.removeAll(keepingCapacity:true)
    }
    #if SIM_CHECK
    // Inject only the sample sequence. Product target, match and release
    // logic remain authoritative. This does not simulate UIKit arbitration.
    func probe(_ points:[CGPoint],time:TimeInterval,id:ObjectIdentifier,
               during:(InkMotion)->Void)->Bool {
        guard let first=points.first,let last=points.last,
              begin(first,time:time,tip:first,id:id),let observation else {return false}
        defer {endRoute()}
        for p in points.dropFirst() {observation.observe(p);add(p)}
        during(observation)
        return finish(last,time:time+0.09)
    }
    #endif
}

struct InkRecoverySnapshot {
    let session:UUID
    let scope:String
    let page,version:Int
    let tileID,canvasID:ObjectIdentifier
    let attachment:Int
    let generation:UInt64
    let region:CGRect
    let original:InkStack
    let committed,displayed,pad:PKDrawing
    let isolated:Bool
    let frozen,routed,observed,pivots:PKDrawing
    let pending,active:Bool
    let waiting:Int
    let conflicting,hasUnpublished:Bool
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
    private let corrections=UIView()
    private let marks=UIView()
    private var lowJob:DispatchWorkItem?
    private var highJob:DispatchWorkItem?
    private var lowInterest,highInterest:PaperRenderer.Interest?
    private var sharpenAfterBase=false
    private var serial=0, detailSerial=0
    private(set) var canvas:PKCanvasView?
    fileprivate var active=false {
        didSet {if active {releaseInkPreview()}}
    }
    private var lastScale:CGFloat=1
    private var highRegion=CGRect.null
    private var highScale:CGFloat=0
    private var requestedRegion=CGRect.null
    private var requestedScale:CGFloat=0
    private var inkPreview:UIImageView?
    private var previewBounds=CGRect.null
    private var firstInk=CGRect.null
    // PencilKit can still be presenting an earlier drawing after assignment.
    // Keep only its footprint in page coordinates, never its pixels or strokes.
    private var replacedInk=CGRect.null
    private var inkRevision=0
    private var resizeAfterInk=false, resizing=false
    private var committed=PKDrawing()
    // Only a real PencilKit reply confirms the current presentation.
    // Undo and changes to the displayed layer revoke that confirmation.
    private var renderedInk:ObjectIdentifier?
    private var displayed=PKDrawing() {didSet {renderedInk=nil;placement=nil}}
    private var frozen:UIImageView?
    private var isolated=false
    private var lastErase=false
    private var contact:InkContact?
    private var awaitingInk=[InkContact]()
    private var motion:InkMotion?
    private var starts=[UUID:CGPoint]()
    private var checkedEmpty=Set<UUID>()
    // Only an overlap needs to retain evidence of a transient, unassigned
    // append. Never synthesize a drawing from these samples.
    private var observed=[PKStroke]()
    private var provisional=[SourceKey:UUID]()
    // At most one recently straightened path. An untracked pad can echo
    // the initial segment when an undone pivot is replaced by new ink.
    private var lastPivot:(raw:PKStroke,line:PKStroke)?
    private var inputGeneration:UInt64=0
    private var evidenceOverflow=false
    // A key narrows the search. It does not authorize removing a stroke.
    private struct SourceKey:Hashable {
        let date:Date
        let seed:UInt32
        init(_ stroke:PKStroke) {date=stroke.path.creationDate;seed=stroke.randomSeed}
    }
    private final class Replacements {
        let session:UUID
        var removed=[SourceKey:[PKStroke]]()
        var available=65536
        // Only a hint to ask for proof. A collision must never remove ink.
        private var overflow=[UInt64]()
        init(_ session:UUID){self.session=session}
        func noteOverflow(_ key:SourceKey) {
            if overflow.isEmpty {overflow=Array(repeating:0,count:1024)}
            let bit=key.hashValue & 65535
            overflow[bit >> 6] |= UInt64(1) << (bit & 63)
        }
        func uncertain(_ key:SourceKey)->Bool {
            guard !overflow.isEmpty else {return false}
            let bit=key.hashValue & 65535
            return overflow[bit >> 6] & (UInt64(1) << (bit & 63)) != 0
        }
        var isEmpty:Bool {removed.isEmpty && overflow.isEmpty}
    }
    private var cleared:Replacements?
    private var conflictingEcho=false
    private var deferredEraser=false
    private var routedInk=[(stroke:PKStroke,source:InkMotion?)]()
    private var siblingChanged=false
    var pendingInk:Bool {contact != nil || !awaitingInk.isEmpty || conflictingEcho}
    // Only for an explicit recovery operation. Do not drain, advance a
    // contact, flatten marker-only layers, or serialize on the drawing path.
    func recoverySnapshot()->InkRecoverySnapshot? {
        guard let pad=canvas,let owner,let scope=owner.paper?.scope,
              owner.tiles.contains(where:{$0 === self}) else {return nil}
        let ink=pad.drawing
        let busy=active || contact != nil || routed?.tracking==true
        let held=awaitingInk.compactMap(\.pivot)
        let hidden=isolated ? committed.strokes.filter{$0.ink.inkType != .marker}:[]
        // Observations can be provisional. Counting their strokes is not
        // evidence that every awaited final stroke has actually arrived.
        let unknown=busy || !awaitingInk.isEmpty || evidenceOverflow || !observed.isEmpty
        return InkRecoverySnapshot(session:owner.inkSession,scope:scope,page:page,
            version:owner.versions[page] ?? 0,tileID:ObjectIdentifier(self),canvasID:ObjectIdentifier(pad),
            attachment:serial,generation:inputGeneration,region:region,original:owner.sheetInk(page),
            committed:committed,displayed:displayed,pad:ink,isolated:isolated,
            frozen:PKDrawing(strokes:hidden),routed:PKDrawing(strokes:routedInk.map{$0.stroke}),
            observed:PKDrawing(strokes:observed),pivots:PKDrawing(strokes:held),
            pending:pendingInk,active:busy,waiting:awaitingInk.count,
            conflicting:conflictingEcho,hasUnpublished:unknown)
    }
    func stillOwns(_ prior:InkRecoverySnapshot)->Bool {
        guard prior.tileID==ObjectIdentifier(self),prior.attachment==serial,
              prior.generation==inputGeneration,let now=recoverySnapshot(),
              now.canvasID==prior.canvasID,now.session==prior.session,now.scope==prior.scope,
              now.page==prior.page,now.region==prior.region,now.version==prior.version,
              now.original==prior.original,now.isolated==prior.isolated,
              now.pending==prior.pending,now.waiting==prior.waiting,now.active==prior.active,
              now.conflicting==prior.conflicting,now.hasUnpublished==prior.hasUnpublished else {return false}
        let a=[prior.committed,prior.displayed,prior.pad,prior.frozen,prior.routed,prior.observed,prior.pivots]
        let b=[now.committed,now.displayed,now.pad,now.frozen,now.routed,now.observed,now.pivots]
        return zip(a,b).allSatisfy {exactStrokes($0.0.strokes,$0.1.strokes[...])}
    }
    // Read only at a save boundary. A motion alone does not own a stroke.
    var pendingSaveReason:SaveStatus.Reason? {
        if contact != nil {return .contact}
        if conflictingEcho {return .stroke}
        guard let first=awaitingInk.first else {return nil}
        if first.sawAppend || first.pivot != nil {return .stroke}
        return first.motion?.moved==true ? .movement:.pendingInk
    }
    #if SIM_CHECK
    // Synthetic input monitors use event kinds only, never touch coordinates.
    var saveProbe:((String)->Void)?
    var contactProbe:((InkMotion?,InkMotion?)->Void)?
    func beginNumberProbe() {active=true;owner?.penDidBegin(page)}
    func endNumberProbe() {finishNumber()}
    func probeNumber(_ points:[CGPoint],time:TimeInterval,id:ObjectIdentifier,
                     during:(InkMotion)->Void)->Bool {
        routed?.probe(points,time:time,id:id,during:during) ?? false
    }
    #endif
    private weak var clock:StrokeClock?
    private weak var routed:NumberGesture?
    private var guide:RulerPreview?
    private var ending:RulerPreview?
    private var lastMark:[Int:Pick]=[:]
    private var renderedResults=false, hiddenMarks=false
    var page:Int { cut.page }
    var writing:Bool { active }
    var imageReady:Bool { base.image != nil }
    var imageFailed:Bool { live && !imageReady && lowJob==nil }
    var live:Bool { canvas != nil }
    #if SIM_CHECK
    private(set) var placementNumber=0,presentedPlacement=0
    private(set) var renderCalls=0, renderExpirations=0
    private(set) var coverNumber=0, completedCover=0
    var renderLog:((String)->Void)?
    private(set) var expiryProbe:(()->Void)?
    var replacementPending:Bool {!replacedInk.isNull}
    func protectsReplacement(_ patch:UIImageView)->Bool {
        guard let canvas,inkPreview === patch,replacementPending,
              let index=subviews.firstIndex(of:patch),index>0,subviews[index-1] === canvas,
              let cg=patch.image?.cgImage else {return false}
        let above=subviews.dropFirst(index+1)
        return above.contains(base) && above.contains(detail) && above.contains(marks) &&
            patch.backgroundColor==backgroundColor && patch.alpha==1 && !patch.isHidden &&
            !patch.isUserInteractionEnabled && max(cg.width,cg.height)<=2048 && cg.width*cg.height<=1_000_000
    }
    func hasDetailRequest(_ job:DispatchWorkItem,scale:CGFloat)->Bool {
        highJob === job && !job.isCancelled && abs(requestedScale-scale)<0.01
    }
    var renderProbe:(base:UIImage?,detail:UIImage?,masked:Bool,preview:UIImageView?,marked:Bool,graded:Bool) {
        (base.image,detail.image,base.layer.mask != nil,inkPreview,
         marks.layer.sublayers?.isEmpty==false,corrections.layer.sublayers?.isEmpty==false)
    }
    #endif
    init(_ cut:Cut, _ size:CGSize, _ anchors:[OptionAnchor]) {
        self.cut=cut;self.size=size;self.anchors=anchors
        self.region=cut.frame.rect(size);self.crop=cut.crop.rect(size)
        super.init(frame:CGRect(origin:.zero,size:region.size))
        overrideUserInterfaceStyle = .light
        backgroundColor = .white
        clipsToBounds=true
        layer.cornerRadius=0
        // Keep dark original type above pencil corrections just as for the
        // highlighter. Selected option disks must still cover printed digits.
        corrections.isUserInteractionEnabled=false
        marks.isUserInteractionEnabled=false
        for v in [corrections,base,detail,marks] { addSubview(v) }
        corrections.frame=bounds
        base.frame=bounds
        marks.frame=bounds
        base.layer.magnificationFilter = .linear
    }
    required init?(coder:NSCoder) {fatalError()}
    // Work in the same (unscaled, uncropped) page coordinates as stored ink.
    func tip(_ t:UITouch)->CGPoint {
        let p=t.preciseLocation(in:self)
        return CGPoint(x:region.minX+min(max(0,p.x),region.width),y:region.minY+min(max(0,p.y),region.height))
    }
    var lineLocked:Bool {guide != nil}
    var showingGuide:Bool { guide != nil || ending != nil }
    func restingInk(_ drawing:PKDrawing,area:CGRect,scale:CGFloat)->UIImage? {
        let ink=drawing.bounds.intersects(area) ? drawing.image(from:area,scale:scale):nil
        guard corrections.layer.sublayers?.isEmpty == false else {return ink}
        let format=UIGraphicsImageRendererFormat()
        format.scale=scale
        return UIGraphicsImageRenderer(size:area.size,format:format).image { c in
            let ctx=c.cgContext
            ctx.saveGState()
            ctx.translateBy(x:region.minX-area.minX,y:region.minY-area.minY)
            corrections.layer.render(in:ctx)
            ctx.restoreGState()
            ink?.draw(at:.zero)
        }
    }
    @discardableResult
    func lockLine(_ line:HeldLine,points:[CGPoint]=[])->Bool {
        guard guide==nil,active,let pad=canvas,let owner,!owner.busy,!owner.disconnected,
              owner.showInk,owner.pens.mode == .write,owner.pens.tool != .eraser,
              (owner.pens.isMarker ? owner.pens.markerLine:owner.pens.holdLine),window != nil else {return false}
        retireGuide()
        guide=RulerPreview(line:line,tile:self,pad:pad,prior:displayed,pens:owner.pens,scale:owner.effectiveScale,
                           points:points,hideTrail:routed?.tracking != true)
        routed?.setGuiding(true)
        #if SIM_CHECK
        if inkTouchKind == .direct {owner.paperArea.accessibilityLabel="ruler-locked"}
        #endif
        return true
    }
    func rotateLine(_ p:CGPoint){guide?.drag(p)}
    func abortLine() {
        guide?.hide()
        guide=nil
        routed?.setGuiding(false)
        retireGuide()
    }
    private func retireGuide(){
        ending?.hide();ending=nil
    }
    fileprivate func takeLine()->PKStroke? {
        guard let held=guide else {return nil}
        guide=nil
        ending=held
        // Keep the preview for the short hand-off to the re-rendered canvas.
        DispatchQueue.main.asyncAfter(deadline:.now()+0.09) { [weak self,weak held] in
            if self?.ending === held {self?.retireGuide()}
        }
        let stroke=held.handOff()
        #if SIM_CHECK
        if inkTouchKind == .direct {
            let a=held.line.start,b=held.line.tip
            owner?.paperArea.accessibilityLabel="line saved \(a) to \(b)"
            DispatchQueue.main.asyncAfter(deadline:.now()+0.25) { [weak self] in
                guard let self,let pad=self.canvas,let last=pad.drawing.strokes.last else {return}
                let tag="ink \(last.ink.color.inkComponents?.rgb ?? -1) points \(last.path.count) bounds \(last.renderBounds)"
                self.owner?.paperArea.accessibilityLabel="line saved \(a) to \(b) \(tag) mask \(pad.layer.mask != nil)"
            }
        }
        #endif
        return stroke
    }
    func canvasViewDidFinishRendering(_ canvasView:PKCanvasView) {
        #if SIM_CHECK
        renderCalls+=1
        renderLog?("delegate \(renderCalls) attachment=\(serial) current=\(canvasView === canvas) z=\(canvasView.zoomScale)/\(lastScale) resizing=\(resizing) active=\(active) strokes=\(canvasView.drawing.strokes.count) matching=\(canvasView.drawing==displayed) cover=\(inkPreview != nil) first=\(!firstInk.isNull) revision=\(inkRevision)")
        #endif
        guard canvasView === canvas,!active else {return}
        if inkPreview != nil || !firstInk.isNull {
            // A real reply can arrive inside drawing assignment, before the
            // viewport has installed the first cover. Finish the same handoff
            // after layout, never a replacement even at the same zoom.
            guard abs(canvasView.zoomScale-lastScale)<0.01,
                  !displayed.strokes.isEmpty,canvasView.drawing==displayed else {return}
            let revision=inkRevision,scale=lastScale
            DispatchQueue.main.async { [weak self,weak canvasView] in
                guard let self,let canvasView,self.canvas === canvasView,
                      self.inkRevision==revision,self.lastScale==scale else {return}
                self.finishRendering(canvasView)
            }
            return
        }
        finishRendering(canvasView)
    }
    private func finishRendering(_ pad:PKCanvasView) {
        guard pad === canvas,!active,!resizing else {return}
        retireGuide()
        guard abs(pad.zoomScale-lastScale)<0.01 else {return}
        let matches = !displayed.strokes.isEmpty && pad.drawing==displayed
        if let edit=placement {
            guard matches else {return}
            edit.rendered=true
            guard edit.submitted,!edit.assigning,!pad.isHidden,pad.window != nil else {return}
            placement=nil
            #if SIM_CHECK
            presentedPlacement=placementNumber
            #endif
        }
        if inkPreview != nil || !firstInk.isNull {guard matches else {return}}
        if matches || (displayed.strokes.isEmpty && pad.drawing.strokes.isEmpty) {
            replacedInk = .null
        }
        if matches,!pad.isHidden,pad.window != nil {
            renderedInk=ObjectIdentifier(pad)
        }
        #if SIM_CHECK
        if inkPreview != nil {
            completedCover=coverNumber
            renderLog?("accepted cover=\(coverNumber)")
        }
        #endif
        releaseInkPreview()
    }
    func pagePoint(_ touch:UITouch) -> CGPoint {
        let p=touch.location(in:self)
        return CGPoint(x:p.x+region.minX,y:p.y+region.minY)
    }
    func attach(_ owner:BoardController, renderer:PaperRenderer, drawing:PKDrawing, scale:CGFloat) {
        guard owner.renderer === renderer,!live else {return}
        self.owner=owner
        if base.image==nil && lowJob==nil {
            let now=serial
            let initial=min(3.5,max(2.25,scale*2.15))
            lowInterest=PaperRenderer.Interest()
            lowJob=renderer.render(page:page,size:size,rect:region,crop:crop,scale:initial,foreground:true,interest:lowInterest) { [weak self,weak renderer] image in
                guard let self,self.serial==now,let renderer,self.owner?.renderer === renderer else { return }
                self.base.image=image
                self.lowJob=nil;self.lowInterest=nil
                self.owner?.firstImageChanged(self)
                if self.sharpenAfterBase {
                    self.sharpenAfterBase=false
                    if image != nil {self.owner?.sharpenSoon(resuming:true)}
                }
                if image==nil,self.owner?.entry == .visible {self.owner?.renderError(self.page)}
            }
        }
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
        let timer=StrokeClock(target:nil,action:nil)
        timer.allowedTouchTypes=[NSNumber(value:inkTouchKind.rawValue)]
        timer.cancelsTouchesInView=false
        timer.delaysTouchesBegan=false;timer.delaysTouchesEnded=false
        timer.tile=self
        pad.addGestureRecognizer(timer);clock=timer
        if !anchors.isEmpty {
            let route=NumberGesture(target:nil,action:nil)
            route.tile=self;routed=route
            route.allowedTouchTypes=[NSNumber(value:inkTouchKind.rawValue)]
            route.requiresExclusiveTouchType=true
            route.delaysTouchesBegan=false
            route.delaysTouchesEnded=false
            pad.addGestureRecognizer(route)
            pad.drawingGestureRecognizer.require(toFail:route)
        }
        canvas=pad
        // Keep live ink, the straightedge and restored ink on the same
        // side of the type. Answer disks stay above both layers.
        insertSubview(pad,belowSubview:base)
        pad.delegate=self
        updateResolution(scale)
        if !drawing.strokes.isEmpty {pad.layoutIfNeeded()}
        // Register before submitting the first nonempty drawing on a mounted,
        // sized canvas. Do not miss a synchronous completion during assignment.
        committed=drawing;displayed=drawing
        if owner.showInk,!drawing.strokes.isEmpty {
            firstInk=drawing.bounds.intersection(region).offsetBy(dx:-region.minX,dy:-region.minY)
        }
        pad.drawing=drawing
        tune()
        paint()
    }
    func tune() {
        guard let owner, let pad=canvas else {return}
        if owner.pens.mode != .lasso || !owner.showInk {placement=nil}
        pad.isHidden = !owner.showInk
        if pad.isHidden {renderedInk=nil;releaseInkPreview()}
        // An isolated eraser replaces the drawing. Keep the original pad
        // intact while PencilKit still owes a writing contact.
        deferredEraser=pendingInk && owner.pens.tool == .eraser
        if deferredEraser {
            if !active {pad.isUserInteractionEnabled=false}
            return
        }
        // The board's lasso spans tiles and filters handwriting and marker
        // strokes. Keep PencilKit rendering, with one gesture owner.
        pad.isUserInteractionEnabled=owner.showInk && owner.pens.mode == .write
        pad.tool=owner.pens.pencil
        if isolated != owner.pens.isolateMarker {
            capture()
            inputGeneration &+= 1
            isolated=owner.pens.isolateMarker
            display(committed)
        }
        frozen?.isHidden = !owner.showInk
    }
    // A single opaque patch above the live canvas prevents transparent markers
    // from doubling. Corrections are below the canvas, PDF type and marks above.
    private func keepInkVisible(_ visible:CGRect,scale:CGFloat) {
        guard let pad=canvas,!pad.isHidden,!active,!showingGuide,
              !visible.isEmpty,!displayed.strokes.isEmpty,pad.drawing==displayed else {return}
        let viewport=visible.offsetBy(dx:region.minX,dy:region.minY).intersection(region)
        let current=displayed.bounds.insetBy(dx:-2,dy:-2).intersection(region)
        guard !viewport.isEmpty,!current.isEmpty else {return}
        // A moved or removed stroke may lie outside the new ink. During a
        // replacement keep both footprints protected even if the page scrolls.
        // Render only current ink and corrections, still below both PDF layers.
        let area: CGRect
        if replacedInk.isEmpty {
            guard viewport.intersects(current) else {return}
            // A page can first enter by a single row of ink. Leave a small
            // margin for scrolling without rasterizing an entire long page.
            let margin=min(192,120/max(0.1,scale))
            area=viewport.insetBy(dx:-margin,dy:-margin).intersection(current)
        } else {
            guard viewport.intersects(current) || viewport.intersects(replacedInk) else {return}
            area=current.union(replacedInk)
        }
        guard !area.isEmpty else {return}
        let pixels=min(4,scale*max(1,traitCollection.displayScale),
                       sqrt(1_000_000/max(1,area.width*area.height)),2048/max(area.width,area.height))
        guard pixels>0 else {return}
        // A resize or pan can run in the palette's dark appearance. Render
        // the replacement in the same appearance as the white sheet and pad.
        var bitmap:UIImage?
        traitCollection.performAsCurrent {
            bitmap=restingInk(displayed,area:area,scale:pixels)?.withRenderingMode(.alwaysOriginal)
        }
        guard let image=bitmap else {return}
        let local=area.offsetBy(dx:-region.minX,dy:-region.minY)
        previewBounds=current.offsetBy(dx:-region.minX,dy:-region.minY)
        if let patch=inkPreview {
            // Keep the same expiry and completion owner, with no second
            // translucent copy or time extension during a long scroll.
            UIView.performWithoutAnimation {
                patch.frame=local
                patch.image=image
            }
            return
        }
        let patch=UIImageView(image:image)
        patch.frame=local
        patch.backgroundColor=backgroundColor
        patch.isUserInteractionEnabled=false
        insertSubview(patch,aboveSubview:pad)
        inkPreview=patch
        #if SIM_CHECK
        coverNumber+=1
        renderLog?("installed cover=\(coverNumber) attachment=\(serial) revision=\(inkRevision) rect=\(patch.frame)")
        #endif
        // Failure ceiling only. Never keep a stale opaque patch or block the
        // next resize indefinitely if no completion arrives. Retain no bitmap.
        let expire:()->Void={ [weak self,weak patch] in
            guard let self,let patch,self.inkPreview === patch else {return}
            #if SIM_CHECK
            self.renderExpirations+=1
            self.renderLog?("expired cover=\(self.coverNumber) deferred=\(self.resizeAfterInk)")
            #endif
            self.releaseInkPreview()
        }
        #if SIM_CHECK
        expiryProbe=expire
        #endif
        DispatchQueue.main.asyncAfter(deadline:.now()+2,execute:expire)
    }
    private func releaseInkPreview() {
        inkRevision &+= 1
        #if SIM_CHECK
        if inkPreview != nil {renderLog?("removed cover=\(coverNumber) deferred=\(resizeAfterInk)")}
        expiryProbe=nil
        #endif
        firstInk = .null
        previewBounds = .null
        inkPreview?.removeFromSuperview()
        inkPreview=nil
        if resizeAfterInk {
            resizeAfterInk=false
            owner?.sharpenSoon()
        }
    }
    func viewportChanged(_ visible:CGRect,zoom:CGFloat) {
        // A page often enters the viewport by a blank strip before the first
        // stroke. A completed canvas needs no placeholder at all.
        if let patch=inkPreview {
            let needed=previewBounds.intersection(visible)
            // A round-trip through CALayer can round the crop edges.
            let tolerance=0.25/max(1,zoom)
            if !needed.isEmpty && !patch.frame.insetBy(dx:-tolerance,dy:-tolerance).contains(needed) {
                keepInkVisible(visible,scale:zoom)
            }
        } else if !visible.isEmpty && firstInk.intersects(visible) {
            firstInk = .null
            keepInkVisible(visible,scale:zoom)
        }
        if visible.isEmpty {
            sharpenAfterBase=false
            if imageReady {dropDetail()} else {cancelDetail()}
            return
        }
        if highJob != nil && (
            !requestedRegion.contains(visible.offsetBy(dx:region.minX,dy:region.minY).intersection(region)) ||
            abs(requestedScale-min(9,zoom*traitCollection.displayScale*1.1))>=0.17) {
            cancelDetail()
        }
    }
    private func updateResolution(_ scale:CGFloat,visible:CGRect = .null) {
        guard let pad=canvas,!active else {return}
        // Maintain 1:1 view resolution without changing the drawing coordinates.
        // No resizing while fingers are pinching or a tip is touching the glass.
        let z=min(3,max(1,(scale*4).rounded()/4))
        if abs(z-lastScale)<0.01 {resizeAfterInk=false;return}
        // PencilKit's completion identifies a canvas, not a zoom request.
        // Serialize covered resizes and re-read the latest viewport on completion.
        if inkPreview != nil {resizeAfterInk=true;return}
        // A resolution change alone need not produce another drawing
        // callback. Keep confirmed ink exposed while resizing in either
        // direction. Still update native resolution and request PDF detail.
        let reuse=renderedInk==ObjectIdentifier(pad) && firstInk.isNull && !showingGuide &&
            pad.window != nil && !pad.isHidden && abs(pad.zoomScale-lastScale)<0.01 &&
            !displayed.strokes.isEmpty && pad.drawing==displayed
        if !reuse {keepInkVisible(visible,scale:scale)}
        #if SIM_CHECK
        if reuse {renderLog?("live resize \(lastScale) to \(z) attachment=\(serial) revision=\(inkRevision)")}
        #endif
        resizing=true
        defer {resizing=false}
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
            if reuse || inkPreview != nil {pad.layoutIfNeeded()}
        }
    }
    func sharpen(_ renderer:PaperRenderer, visible:CGRect, zoom:CGFloat, displayScale:CGFloat) {
        guard canvas != nil,!visible.isEmpty,!active,owner?.renderer === renderer else {return}
        updateResolution(zoom,visible:visible)
        // The serial queue cannot finish a detail patch before the base.
        // Decide with its actual pixel density and the latest viewport.
        if lowJob != nil {sharpenAfterBase=true;return}
        let scale=min(9,zoom*displayScale*1.1)
        let visible=visible.offsetBy(dx:region.minX,dy:region.minY).intersection(region)
        if let cg=base.image?.cgImage {
            let density=min(CGFloat(cg.width)/region.width,CGFloat(cg.height)/region.height)
            if scale<=density*1.03 {
                dropDetail()
                return
            }
        } else if scale<=2.25 {
            cancelDetail()
            return
        }
        if highRegion.contains(visible) && abs(highScale-scale)<0.17 {
            cancelDetail()
            return
        }
        if highJob != nil && requestedRegion.contains(visible) && abs(requestedScale-scale)<0.17 {return}
        let rect=visible.insetBy(dx:-86/zoom,dy:-86/zoom).intersection(region)
        guard !rect.isEmpty else {return}
        cancelDetail()
        requestedRegion=rect;requestedScale=scale
        detailSerial+=1
        let now=detailSerial
        highInterest=PaperRenderer.Interest()
        highJob=renderer.render(page:page,size:size,rect:rect,crop:crop,scale:scale,foreground:true,interest:highInterest) { [weak self,weak renderer] image in
            guard let self,self.detailSerial==now,let renderer,self.owner?.renderer === renderer else {return}
            self.highJob=nil;self.highInterest=nil
            guard let image else {return}
            self.highRegion=rect;self.highScale=scale
            // Two translucent copies of a glyph would darken its outline.
            // Swap the detail and its cutout together, without a crossfade.
            let local=rect.offsetBy(dx:-self.region.minX,dy:-self.region.minY)
            let cutout=CAShapeLayer()
            cutout.frame=self.base.bounds
            cutout.fillRule = .evenOdd
            cutout.fillColor=UIColor.black.cgColor
            let path=CGMutablePath()
            path.addRect(self.base.bounds)
            path.addRect(local.intersection(self.base.bounds))
            cutout.path=path
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            self.base.layer.mask=cutout
            self.detail.frame=local
            self.detail.image=image
            CATransaction.commit()
        }
    }
    private func cancelDetail() {
        guard let highJob else {return}
        detailSerial+=1
        highInterest=nil
        highJob.cancel()
        self.highJob=nil
    }
    private func dropDetail() {
        cancelDetail()
        guard detail.image != nil else {return}
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        base.layer.mask=nil
        detail.image=nil
        highRegion = .null;highScale=0
        CATransaction.commit()
    }
    func trimRendering(detaching:Bool=false) {
        placement=nil
        sharpenAfterBase=false
        renderedInk=nil
        resizeAfterInk=false
        releaseInkPreview()
        if detaching || imageReady {dropDetail()} else {cancelDetail()}
    }
    func detach() {
        #if SIM_CHECK
        if live {saveProbe?(active || pendingInk ? "detach-held":"detach")}
        #endif
        guard !active,!pendingInk else {return}
        serial+=1
        lowInterest=nil
        lowJob?.cancel();lowJob=nil
        trimRendering(detaching:true)
        base.image=nil
        abortLine()
        clock?.tile=nil;routed?.tile=nil
        canvas?.delegate=nil;canvas?.removeFromSuperview();canvas=nil
        owner=nil
        lastScale=1
        replacedInk = .null
        committed=PKDrawing();displayed=PKDrawing();isolated=false
        frozen?.removeFromSuperview();frozen=nil
        motion=nil;deferredEraser=false
        starts.removeAll();checkedEmpty.removeAll();observed.removeAll();cleared=nil
        provisional.removeAll();evidenceOverflow=false;lastPivot=nil
        corrections.layer.sublayers?.forEach { $0.removeFromSuperlayer() }
        marks.layer.sublayers?.forEach { $0.removeFromSuperlayer() }
        lastMark=[:]
    }
    func addInk(_ stroke:PKStroke) {
        addInk(stroke,from:nil)
    }
    fileprivate func addInk(_ stroke:PKStroke,from source:InkMotion?) {
        guard source?.published != true else {return}
        inputGeneration &+= 1
        // A non-answer trace on a number is already an exact stroke. Defer
        // appending it rather than overwriting PencilKit's unpublished tail.
        if pendingInk {routedInk.append((stroke,source));return}
        var drawing=committed
        drawing.strokes.append(stroke)
        apply(drawing)
        owner?.didDraw(page:page, value:drawing, origin:self)
    }
    func apply(_ drawing:PKDrawing) {
        guard canvas != nil,committed != drawing else {return}
        inputGeneration &+= 1
        // Two topic crops may share a PDF page. A sibling can commit while
        // this pad still owns an unpublished tail. Rebase that tail later.
        if pendingInk {siblingChanged=true;return}
        // Explicit restore owns the new set, including undo and sibling edits.
        trackReplacement(from:committed,to:drawing)
        committed=drawing
        display(drawing)
    }
    // In marker-only mode the eraser can never reach a pen or a selection
    // mark. Keep original pen strokes, masks, pressure and transforms intact.
    private func display(_ drawing:PKDrawing){
        guard let canvas else {return}
        let filteringFirst=isolated && !firstInk.isNull && inkPreview==nil
        if !filteringFirst {releaseInkPreview()}
        if isolated {
            let locked=PKDrawing(strokes:drawing.strokes.filter{$0.ink.inkType != .marker})
            let layer=frozen ?? UIImageView(frame:bounds)
            if layer.superview==nil {insertSubview(layer,aboveSubview:canvas)}
            frozen=layer
            let scale=min(2.4,max(1.5,lastScale*1.5),sqrt(4200000/max(1,region.width*region.height)))
            traitCollection.performAsCurrent {
                layer.image=locked.strokes.isEmpty ? nil:locked.image(from:region,scale:scale).withRenderingMode(.alwaysOriginal)
            }
            layer.isHidden=canvas.isHidden
            displayed=PKDrawing(strokes:drawing.strokes.filter{$0.ink.inkType == .marker})
            if filteringFirst {
                if displayed != canvas.drawing {inkRevision &+= 1}
                firstInk=displayed.strokes.isEmpty ? .null:displayed.bounds.intersection(region).offsetBy(dx:-region.minX,dy:-region.minY)
            }
        }else{
            frozen?.removeFromSuperview();frozen=nil
            displayed=drawing
        }
        let previous=canvas.drawing
        let moved=lassoDisplay(displayed,over:previous)
        if moved != nil || displayed != previous {
            // Apply undo/redo to the current PencilKit revision. Replaying a
            // historical revision can bring erased ink back with the next stroke.
            var current=previous
            current.strokes=moved ?? displayed.strokes
            displayed=current
            if moved != nil {installPlacement(current,over:previous,on:canvas)}
            else {replaceDrawing(current,on:canvas)}
        }
    }
    // The canvas can coalesce paste and move before the first render.
    // A transformed stroke can retain its old PencilKit identity. Rebuild
    // only the unmasked display copies, preserving their original path,
    // creation date, pressure and grain. The board still owns the originals.
    private func lassoDisplay(_ drawing:PKDrawing,over old:PKDrawing)->[PKStroke]? {
        guard owner?.pens.mode == .lasso,!isolated,!active,!pendingInk else {return nil}
        let target=drawing.strokes,prior=old.strokes
        guard !target.isEmpty,target.count==prior.count else {return nil}
        var next=target,changed=false
        for i in target.indices {
            let a=prior[i],b=target[i]
            guard a.transform != b.transform,a.path.creationDate==b.path.creationDate,
                  a.path.count==b.path.count,a.randomSeed==b.randomSeed,
                  a.ink.inkType==b.ink.inkType else {continue}
            guard a.mask==nil,b.mask==nil,b.ink.inkType == .monoline || b.ink.inkType == .pen else {continue}
            changed=true
            next[i]=PKStroke(ink:b.ink,path:b.path,transform:b.transform,mask:nil,randomSeed:b.randomSeed)
        }
        return changed ? next:nil
    }

    // A render callback carries no version. Require the same attached pad,
    // current drawing and completion of this installation's layer transaction.
    // Neither an arbitrary callback count nor a timer acknowledges this edit.
    private final class Placement {
        let prior:PKDrawing
        let reissued:Bool
        var submitted=false,rendered=false,assigning=false
        init(_ old:PKDrawing,_ retry:Bool) {prior=old;reissued=retry}
    }
    private var placement:Placement?
    private func installPlacement(_ value:PKDrawing,over old:PKDrawing,on pad:PKCanvasView,retry:Bool=false) {
        let edit=Placement(old,retry)
        #if SIM_CHECK
        placementNumber &+= 1
        #endif
        placement=edit
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        CATransaction.setCompletionBlock { [weak self,weak pad,weak edit] in
            DispatchQueue.main.async { [weak self,weak pad,weak edit] in
                guard let self,let pad,let edit,self.placement === edit,self.canvas === pad else {return}
                edit.submitted=true
                if edit.rendered {self.finishRendering(pad)}
            }
        }
        edit.assigning=true
        replaceDrawing(value,on:pad)
        pad.setNeedsLayout()
        pad.layoutIfNeeded()
        pad.setNeedsDisplay()
        edit.assigning=false
        CATransaction.commit()
    }

    private func replaceDrawing(_ value:PKDrawing,on pad:PKCanvasView) {
        // Several edits can precede one render. A cancelled preview, an
        // expiry or memory pressure does not confirm that earlier ink is gone.
        let old=pad.drawing
        if !old.strokes.isEmpty {
            let prior=old.bounds.insetBy(dx:-2,dy:-2).intersection(region)
            if !prior.isEmpty {replacedInk=replacedInk.union(prior)}
        }
        pad.drawing=value
    }
    func observeInk(at point:CGPoint,touchID:ObjectIdentifier?=nil,timestamp:TimeInterval=0)->InkMotion {
        if let touchID,let motion,motion.touchID==touchID,motion.timestamp==timestamp {return motion}
        inputGeneration &+= 1
        let observation=InkMotion(point,touchID:touchID,timestamp:timestamp)
        motion=observation
        if contact?.motion==nil {contact?.motion=observation}
        return observation
    }
    private func retireRoutedContact(_ observation:InkMotion) {
        guard observation.routed,let canvas,observed.isEmpty,!conflictingEcho,
              canvas.drawing==displayed || (canvas.drawing.strokes.isEmpty && displayed.strokes.isEmpty),
              let i=awaitingInk.firstIndex(where:{$0.motion === observation}),
              !awaitingInk[i].sawAppend,awaitingInk[i].pivot==nil else {return}
        retire(i)
    }
    fileprivate func finishNumber(_ observation:InkMotion?=nil){
        if let observation {
            inputGeneration &+= 1
            retireRoutedContact(observation)
            if motion === observation {motion=nil}
            if contact != nil || motion?.touchID != nil {return}
        }
        active=false
        if pendingInk || cleared != nil {capture()}
        finishWaiting()
        owner?.penDidEnd()
    }
    func cancelInk(_ observation:InkMotion) {
        inputGeneration &+= 1
        observation.cancelled=true
        #if SIM_CHECK
        saveProbe?("cancel")
        #endif
        if !active,awaitingInk.contains(where:{$0.motion === observation}) {capture()}
        finishWaiting()
    }
    private func finishWaiting(){
        guard !pendingInk else {return}
        if siblingChanged,let owner {
            siblingChanged=false
            apply(owner.sheetInk(page).drawing)
        }
        if !routedInk.isEmpty {
            let strokes=routedInk
            routedInk.removeAll()
            for item in strokes {addInk(item.stroke,from:item.source)}
        }
        if deferredEraser && !active {tune()}
    }
    private func checkEmptyContact(_ id:UUID,on pad:PKCanvasView) {
        // Let the corresponding touch-ended and drawing notifications finish.
        // A real move or a pivot can never expire on a clock. Only retire
        // this exact empty contact, never a later one or a new attachment.
        DispatchQueue.main.asyncAfter(deadline:.now()+0.05) { [weak self,weak pad] in
            guard let self,let pad,self.canvas === pad,
                  self.awaitingInk.contains(where:{$0.id==id}) else {return}
            self.checkedEmpty.insert(id)
            self.inputGeneration &+= 1
            #if SIM_CHECK
            self.saveProbe?("empty-check")
            #endif
            if !self.active {self.capture()}
        }
    }
    private func retire(_ index:Int) {
        inputGeneration &+= 1
        let id=awaitingInk.remove(at:index).id
        checkedEmpty.remove(id)
        starts[id]=nil
    }
    // The delayed check is a request to read the pad, not a deadline.
    // Do not retire a later dot behind a still unresolved earlier movement.
    private func settleEmpty(on pad:PKCanvasView) {
        guard !active,!awaitingInk.isEmpty,observed.isEmpty,
              pad.drawing==displayed || (pad.drawing.strokes.isEmpty && displayed.strokes.isEmpty) else {return}
        for i in awaitingInk.indices.reversed() {
            let item=awaitingInk[i]
            if item.motion?.cancelled==true && !item.sawAppend && item.pivot==nil {retire(i)}
        }
        while let first=awaitingInk.first,checkedEmpty.contains(first.id),!first.expectsStroke {
            retire(0)
            #if SIM_CHECK
            saveProbe?("empty-retired")
            #endif
        }
        finishWaiting()
    }
    private func sameSource(_ a:PKStroke,_ b:PKStroke)->Bool {
        a.randomSeed==b.randomSeed && a.path.creationDate==b.path.creationDate &&
        a.ink.inkType==b.ink.inkType && a.ink.color==b.ink.color &&
        a.path.first?.location.applying(a.transform)==b.path.first?.location.applying(b.transform)
    }
    // A date, count or shape alone cannot identify an echo.
    private func exactStrokes(_ original:[PKStroke],_ current:ArraySlice<PKStroke>)->Bool {
        guard original.count==current.count else {return false}
        return zip(original,current).allSatisfy {exactStroke($0.0,$0.1)}
    }
    private func exactStroke(_ a:PKStroke,_ b:PKStroke)->Bool {
        guard sameSource(a,b),a.transform==b.transform,a.path.count==b.path.count,
              a.mask?.usesEvenOddFillRule==b.mask?.usesEvenOddFillRule,
              a.mask?.cgPath==b.mask?.cgPath else {return false}
        return zip(a.path,b.path).allSatisfy { u,v in
            u.location==v.location && u.timeOffset==v.timeOffset && u.size==v.size &&
            u.opacity==v.opacity && u.force==v.force && u.azimuth==v.azimuth && u.altitude==v.altitude
        }
    }
    private func trackReplacement(from old:PKDrawing,to next:PKDrawing) {
        guard let owner else {return}
        if cleared?.session != owner.inkSession {cleared=nil}
        if cleared==nil {
            guard !old.strokes.isEmpty else {return}
            cleared=Replacements(owner.inkSession)
        }
        guard let cleared else {return}
        let live=Dictionary(grouping:next.strokes){SourceKey($0)}
        for (key,values) in live {
            guard var prior=cleared.removed[key] else {continue}
            prior.removeAll { retired in
                guard values.contains(where:{exactStroke(retired,$0)}) else {return false}
                cleared.available+=32+retired.path.count
                return true
            }
            cleared.removed[key]=prior.isEmpty ? nil:prior
        }
        for stroke in old.strokes {
            let key=SourceKey(stroke)
            if live[key]?.contains(where:{exactStroke(stroke,$0)})==true {continue}
            if cleared.removed[key]?.contains(where:{exactStroke(stroke,$0)})==true {continue}
            // Bound both witnesses and control points. On overflow unknown
            // additions still require the originating input, never eviction.
            let cost=32+stroke.path.count
            guard cost<=cleared.available else {cleared.noteOverflow(key);continue}
            cleared.available-=cost
            cleared.removed[key,default:[]].append(stroke)
        }
        if cleared.isEmpty {self.cleared=nil}
    }
    private func stripReplays(_ strokes:inout [PKStroke])->(removed:Bool,uncertain:Bool) {
        guard let cleared,cleared.session==owner?.inkSession else {return (false,false)}
        let before=strokes.count
        var uncertain=false,index=0
        strokes.removeAll { stroke in
            let key=SourceKey(stroke)
            if cleared.removed[key]?.contains(where:{exactStroke($0,stroke)})==true {return true}
            if !uncertain,cleared.uncertain(key) {
                let current=displayed.strokes
                uncertain=index>=current.count || !exactStroke(stroke,current[index])
            }
            index+=1
            return false
        }
        return (before != strokes.count,uncertain)
    }
    // An extension on a mixed revision has no implicit FIFO authority.
    // Require a distinct pending contact with the same start, tool and
    // creation interval for each added original. Do not consume a wait here.
    private func ownedAppend(_ tail:ArraySlice<PKStroke>,observing:Bool=false)->Bool {
        guard !tail.isEmpty,tail.count<=awaitingInk.count+(observing ? 1:0) else {return false}
        var used=Set<UUID>()
        for stroke in tail {
            guard let start=stroke.path.first?.location.applying(stroke.transform) else {return false}
            var matches=awaitingInk.filter { input in
                input.motion != nil && input.motion?.cancelled != true &&
                starts[input.id]==start && input.contains(stroke)
            }
        if observing,let contact,let motion=contact.motion,!motion.cancelled,motion.start==start,contact.contains(stroke) {
                matches.append(contact)
            }
            guard matches.count==1,used.insert(matches[0].id).inserted else {return false}
        }
        return true
    }
    // A moving contact may publish estimated points before its final path.
    // Retain an ownership witness only while that contact is still down.
    // Never build an archive of callback snapshots while the pen is moving.
    private func rememberOverlap(_ added:[PKStroke]) {
        let limit=awaitingInk.count+8
        for stroke in added {
            if observed.contains(where:{sameSource($0,stroke)}) {continue}
            let key=SourceKey(stroke)
            if let input=contact,provisional[key]==input.id,
               observed.contains(where:{SourceKey($0)==key && $0.mask==nil && stroke.mask==nil &&
                   $0.ink.inkType==stroke.ink.inkType && $0.ink.color==stroke.ink.color}) {continue}
            guard observed.count<limit else {evidenceOverflow=true;break}
            observed.append(stroke)
            if let input=contact,input.contains(stroke),input.motion != nil,
               !awaitingInk.contains(where:{$0.contains(stroke)}) {
                provisional[key]=input.id
            }
        }
    }
    private func resetOverlap() {
        observed.removeAll()
        provisional.removeAll()
        evidenceOverflow=false
    }
    // Only a provisional sample can be superseded. A missing final stroke,
    // a change of brush or mask, or evidence from a retired generation stays
    // unresolved. Never reconstruct pressure or a path from finger samples.
    private func represented(_ old:PKStroke,in tail:[PKStroke])->Bool {
        if tail.contains(where:{sameSource(old,$0)}) {return true}
        guard let id=provisional[SourceKey(old)],!conflictingEcho,old.mask==nil,
              let input=awaitingInk.first(where:{$0.id==id}),let sample=input.motion,
              !sample.cancelled,!sample.routed,let a=old.path.first?.location.applying(old.transform)
        else {return false}
        let candidates=tail.filter { current in
            guard current.mask==nil,old.ink.inkType==current.ink.inkType,old.ink.color==current.ink.color,
                  input.contains(current),let b=current.path.first?.location.applying(current.transform)
            else {return false}
            let radius=3.4/input.zoom
            guard hypot(a.x-sample.start.x,a.y-sample.start.y)<=radius,
                  hypot(b.x-sample.start.x,b.y-sample.start.y)<=radius else {return false}
            if SourceKey(old)==SourceKey(current) {return true}
            // For a regenerated seed require the same birth, a unique
            // owner and the same actual start, not just the ink colour.
            return cleared==nil && old.path.creationDate==current.path.creationDate &&
                a==sample.start && b==sample.start && awaitingInk.filter{$0.contains(current)}.count==1
        }
        return candidates.count==1
    }
    private func splitContact(_ tail:[PKStroke],input:InkContact)->Bool {
        guard let sample=input.motion,sample.moved,!sample.cancelled,
              !conflictingEcho,!siblingChanged,let first=tail.first else {return false}
        let room=3.4/input.zoom
        let extent=sample.extent.insetBy(dx:-room,dy:-room)
        var tip=sample.start
        var keys=Set<SourceKey>()
        let witnessed=cleared==nil && input.liveParts.count==tail.count &&
            (awaitingInk.count==1 ? zip(input.liveParts,tail).allSatisfy{sameSource($0.0,$0.1)} :
                awaitingInk.first?.id==input.id && exactStrokes(input.liveParts,tail[...]))
        for raw in tail {
            guard input.marker==(raw.ink.inkType == .marker),raw.ink.inkType==first.ink.inkType,
                  raw.ink.color==first.ink.color,keys.insert(SourceKey(raw)).inserted,
                  input.contains(raw) || witnessed,
                  let start=raw.path.first?.location.applying(raw.transform),
                  let end=raw.path.last?.location.applying(raw.transform),
                  hypot(start.x-tip.x,start.y-tip.y)<=room,
                  raw.path.allSatisfy({extent.contains($0.location.applying(raw.transform))})
            else {return false}
            tip=end
        }
        return hypot(tip.x-sample.last.x,tip.y-sample.last.y)<=room &&
            !displayed.strokes.contains(where:{keys.contains(SourceKey($0))})
    }
    private func prePivotEcho(_ tail:[PKStroke],input:InkContact)->[PKStroke]? {
        // A different colour or an earlier date alone proves nothing.
        // Require a proper control-point prefix of the retired gesture,
        // including its timing, and an intact replacement ledger.
        guard input.motion==nil,observed.isEmpty,!conflictingEcho,!siblingChanged,
              let witness=lastPivot,let cleared,cleared.session==owner?.inkSession,
              cleared.removed[SourceKey(witness.line)]?.contains(where:{exactStroke($0,witness.line)})==true,
              tail.allSatisfy({$0.path.creationDate<=input.began}) else {return nil}
        let raw=witness.raw
        let kept=tail.filter { s in
            guard s.mask==nil,s.ink.inkType==raw.ink.inkType,s.transform==raw.transform,
                  s.path.count>=3,s.path.count<raw.path.count else {return true}
            return !zip(s.path,raw.path).allSatisfy {
                $0.0.location==$0.1.location && $0.0.timeOffset==$0.1.timeOffset
            }
        }
        guard kept.count==1,let candidate=kept.first,
              tail.filter({$0.ink.color==candidate.ink.color}).count==1,
              tail.allSatisfy({$0.path.creationDate<=candidate.path.creationDate}) else {return nil}
        return kept
    }
    // Return a prefix of contacts and the corresponding strokes in contact
    // order. A clock can expose a conflict, but cannot by itself reverse ink.
    private func delivery(_ tail:[PKStroke])->[(InkContact,[PKStroke])]? {
        if awaitingInk.count==1 {
            let input=awaitingInk[0]
            guard observed.allSatisfy({represented($0,in:tail)}),!evidenceOverflow else {return nil}
            var group=tail
            if tail.count>1 && !splitContact(tail,input:input) {
                guard let kept=prePivotEcho(tail,input:input)
                else {rememberOverlap(tail);return nil}
                group=kept
            }
            retire(0)
            resetOverlap()
            return [(input,group)]
        }
        // liveParts is recorded only when there was no earlier wait. A
        // witnessed split must never supply one FIFO slot per component.
        let parts=awaitingInk[0].liveParts
        if tail.count>awaitingInk.count || !parts.isEmpty {
            guard !evidenceOverflow,observed.allSatisfy({represented($0,in:tail)})
            else {rememberOverlap(tail);return nil}
            var groups=Array(repeating:[PKStroke](),count:awaitingInk.count)
            if !parts.isEmpty {
                let prefix=tail.prefix(parts.count)
                guard prefix.count==parts.count,zip(parts,prefix).allSatisfy({sameSource($0.0,$0.1)}),
                      !prefix.contains(where:{ raw in awaitingInk.dropFirst().contains(where:{$0.contains(raw)}) })
                else {rememberOverlap(tail);return nil}
                groups[0]=Array(prefix)
            }
            for raw in tail.dropFirst(parts.count) {
                let owners=awaitingInk.indices.filter{awaitingInk[$0].contains(raw)}
                guard owners.count==1,let index=owners.first,parts.isEmpty || index != 0
                else {rememberOverlap(tail);return nil}
                groups[index].append(raw)
            }
            // The first split alone can arrive before the next real stroke.
            // Otherwise require the entire partition, as for timed splits.
            let count=parts.count==tail.count ? 1:awaitingInk.count
            guard (0..<count).allSatisfy({splitContact(groups[$0],input:awaitingInk[$0])})
            else {rememberOverlap(tail);return nil}
            let result=Array(zip(awaitingInk.prefix(count),groups))
            for i in (0..<count).reversed() {retire(i)}
            resetOverlap()
            return result
        }
        rememberOverlap(tail)
        guard !evidenceOverflow,tail.count<=awaitingInk.count,
              observed.allSatisfy({represented($0,in:tail)}) else {return nil}
        var matches=[Int:PKStroke]()
        let full=tail.count==awaitingInk.count
        for (i,stroke) in tail.enumerated() {
            let marker=stroke.ink.inkType == .marker
            let compatible=awaitingInk.indices.filter{awaitingInk[$0].marker==marker}
            let timed=compatible.filter{awaitingInk[$0].contains(stroke)}
            let origin=stroke.path.first?.location.applying(stroke.transform)
            let spatial=compatible.filter{starts[awaitingInk[$0].id] != nil && starts[awaitingInk[$0].id]==origin}
            let index:Int
            if compatible.count==1 {
                index=compatible[0]
            } else if spatial.count==1 && timed.contains(spatial[0]) {
                index=spatial[0]
            } else if timed.count==1 && timed[0]>=i && (spatial.isEmpty || spatial.contains(timed[0])) {
                index=timed[0]
            } else if full && compatible.contains(i) && timed.isEmpty &&
                      (spatial.isEmpty || spatial.contains(i)) &&
                      awaitingInk.allSatisfy({$0.motion==nil || $0.motion?.moved==true}) {
                // Legacy coalesced delivery: all contacts present, no dated
                // contradiction, and no stationary observation to retire.
                index=i
            } else {return nil}
            guard matches[index]==nil else {return nil}
            matches[index]=stroke
        }
        guard let last=matches.keys.max() else {return nil}
        var ordered=[(InkContact,[PKStroke])]()
        for i in 0...last {
            let input=awaitingInk[i]
            if let raw=matches[i] {
                ordered.append((input,[raw]))
            } else if input.sawAppend || input.pivot != nil ||
                      (input.motion?.cancelled != true && (input.expectsStroke ||
                          (input.motion != nil && !checkedEmpty.contains(input.id)))) {
                return nil
            }
        }
        for _ in 0...last {retire(0)}
        resetOverlap()
        return ordered
    }
    func canvasViewDidBeginUsingTool(_ canvasView:PKCanvasView) {
        guard canvasView === canvas else {return}
        inputGeneration &+= 1
        placement=nil
        abortLine()
        active=true
        lastErase=owner?.pens.mode == .write && owner?.pens.tool == .eraser
        if let owner,owner.pens.mode == .write,!lastErase {
            contact=InkContact(owner.pens,zoom:owner.effectiveScale)
            contact?.motion=motion
            #if SIM_CHECK
            if contactProbe != nil {contact?.observedStart=motion}
            #endif
        } else {
            contact=nil
        }
        owner?.penDidBegin(page)
        #if SIM_CHECK
        saveProbe?("begin")
        #endif
    }
    func canvasViewDrawingDidChange(_ canvasView:PKCanvasView) {
        guard canvasView === canvas else {return}
        inputGeneration &+= 1
        if !active {capture();return}
        // A stationary dot can have a real sample before lift. A callback
        // for an older contact alone is not evidence for the current one.
        guard !awaitingInk.isEmpty || contact?.sawAppend==false ||
              (contact != nil && canvasView.drawing.strokes.count>displayed.strokes.count+1) else {return}
        var value=canvasView.drawing.strokes
        let replay=stripReplays(&value)
        let count=value.count-displayed.strokes.count
        guard count>0 else {return}
        if replay.removed || replay.uncertain || conflictingEcho {
            guard exactStrokes(displayed.strokes,value.dropLast(count)),
                  ownedAppend(value.suffix(count),observing:true) else {return}
        }
        if let earlier=awaitingInk.first {
            let tail=Array(value.suffix(count))
            rememberOverlap(tail)
            // Components already seen together under the previous tool-down
            // are not evidence of a new append. Keep every observation and
            // any earlier veto. Only delivery can accept the complete group.
            if count>awaitingInk.count,count<=earlier.liveParts.count,
               exactStrokes(tail,earlier.liveParts.prefix(count)) {return}
        } else if count>1 && count<=8 && cleared==nil && !conflictingEcho {
            contact?.liveParts=Array(value.suffix(count))
        }
        if count>awaitingInk.count {contact?.sawAppend=true}
    }
    func canvasViewDidEndUsingTool(_ canvasView:PKCanvasView) {
        guard canvasView === canvas else {return}
        inputGeneration &+= 1
        active=false
        if var finished=contact {
            // Unidentified legacy observations can only signal that a
            // publication is missing. A routed touch has its own identity.
            if finished.motion==nil || (finished.motion?.touchID==nil && motion?.touchID==nil) {
                finished.motion=motion
            }
            #if SIM_CHECK
            contactProbe?(finished.observedStart,finished.motion)
            #endif
            finished.ended=Date()
            finished.held=clock?.stopped==true
            finished.pivot=takeLine()
            // The final drawing can precede its delegate. Never shrink the
            // queue on cancellation before inspecting that publication.
            if finished.motion?.cancelled != true || finished.sawAppend || finished.pivot != nil ||
               !observed.isEmpty || canvasView.drawing.strokes.count>displayed.strokes.count {
                if !finished.liveParts.isEmpty {rememberOverlap(finished.liveParts)}
                awaitingInk.append(finished)
                starts[finished.id]=finished.motion?.start
                if let sample=finished.motion {retireRoutedContact(sample)}
            }
            if motion === finished.motion {motion=nil}
            contact=nil
        } else if routed?.tracking != true {motion=nil}
        #if SIM_CHECK
        saveProbe?("end")
        #endif
        capture()
        if let last=awaitingInk.last,!last.expectsStroke {checkEmptyContact(last.id,on:canvasView)}
        finishWaiting()
        owner?.penDidEnd()
        if lastErase,let owner,owner.pens.returnAfterErasing {
            DispatchQueue.main.async { [weak owner,weak self,weak canvasView] in
                guard let owner,let self,let canvasView,self.canvas === canvasView,
                      !self.active,!owner.penActive,owner.pens.tool == .eraser,owner.pens.mode == .write else {return}
                self.capture()
                owner.select(owner.pens.previous)
            }
        }
    }
    func capture() {
        guard let canvas,let owner,contact==nil else {return}
        guard displayed != canvas.drawing else {
            if conflictingEcho && !active {conflictingEcho=false;finishWaiting()}
            settleEmpty(on:canvas)
            return
        }
        // A callback during programmatic replacement can still expose the
        // exact previous revision. Never turn that echo into an undo or save.
        // Different drawings (even of the same length) and real input pass.
        if let edit=placement,!active,!pendingInk,!isolated,!canvas.isUserInteractionEnabled,
           owner.pens.mode == .lasso,canvas.drawing==edit.prior,owner.sheetInk(page).drawing==committed {
            if !edit.assigning && !edit.reissued {installPlacement(displayed,over:edit.prior,on:canvas,retry:true)}
            return
        }
        if active && (!awaitingInk.isEmpty || cleared != nil) {return}
        var result=canvas.drawing
        var snapped=false,unindexed=false
        if !active,cleared != nil {
            var strokes=result.strokes
            let replay=stripReplays(&strokes)
            if replay.removed {result.strokes=strokes;snapped=true}
            unindexed=replay.uncertain
        }
        if snapped || conflictingEcho || unindexed {
            // A replay of XY or YX after clearing X and writing YZ cannot
            // authorize erasing Z. Compare the complete surviving prefix.
            let current=displayed.strokes,incoming=result.strokes
            if ((snapped && !conflictingEcho) || incoming.count==current.count) &&
               exactStrokes(incoming,current.prefix(incoming.count)) {
                conflictingEcho=false
                replaceDrawing(displayed,on:canvas)
                settleEmpty(on:canvas)
                finishWaiting()
                return
            }
            // Keep an unowned mixed revision on the pad. Only a coherent
            // readback of the committed drawing or an append can resolve it.
            guard exactStrokes(current,incoming.prefix(current.count)),
                  ownedAppend(incoming.dropFirst(current.count)) else {
                conflictingEcho=true
                return
            }
            conflictingEcho=false
        }
        let added=result.strokes.count-displayed.strokes.count
        // A writing contact cannot remove any committed ink. Wait for the
        // append if PencilKit first reports an older, equal or shorter revision.
        if !awaitingInk.isEmpty && added<=0 {settleEmpty(on:canvas);return}
        releaseInkPreview()
        let delivering = !awaitingInk.isEmpty && !active && added>0
        if delivering {
            #if SIM_CHECK
            if inkTouchKind == .direct,let stroke=result.strokes.last,!stroke.path.isEmpty {
                let sample=stroke.path[stroke.path.count/2]
                owner.paperArea.accessibilityLabel="Input \(owner.pens.width) stamp \(sample.size) transform \(stroke.transform.a) az \(sample.azimuth) altitude \(sample.altitude) force \(sample.force) size \(stroke.renderBounds.size)"
                if stroke.ink.inkType == .marker {
                    // The routing test draws a horizontal line through y=199.
                    // Save the native, pre-straightening width for a visual
                    // comparison to the corrected line on this very page.
                    let crop=CGRect(x:100,y:135,width:158,height:128)
                    let docs=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
                    let raw=PKDrawing(strokes:[stroke])
                    let url=docs.appendingPathComponent("pad-marker-raw.png")
                    try? raw.image(from:crop,scale:4).pngData()?.write(to:url)
                }
            }
            #endif
            let overlap=awaitingInk.count>1 || !observed.isEmpty
            if added>awaitingInk.count || !observed.isEmpty {
                guard exactStrokes(displayed.strokes,result.strokes.dropLast(added)) else {return}
            }
            guard let ordered=delivery(Array(result.strokes.suffix(added))) else {return}
            #if SIM_CHECK
            saveProbe?("append")
            #endif
            let rebase=siblingChanged
            siblingChanged=false
            var strokes=(rebase ? owner.sheetInk(page).drawing:displayed).strokes
            for (index,delivery) in ordered.enumerated() {
                let (input,group)=delivery
                input.motion?.published=true
                let straight=group.count==1 ? input.finish(group[0]):nil
                if let pivot=input.pivot,straight != nil,let raw=group.first,raw.path.count<=4096 {
                    lastPivot=(raw,pivot)
                } else {lastPivot=nil}
                if added==1 && straight==nil && !rebase && !overlap && !snapped {break}
                if let straight {strokes.append(straight)}
                else {strokes.append(contentsOf:group)}
                snapped=true
                if index+1<ordered.count {
                    // One undo entry per contact, even for a shared callback.
                    var partial=result
                    partial.strokes=strokes
                    committed=includingFrozenInk(partial)
                    owner.didDraw(page:page,value:committed,origin:self)
                }
            }
            if snapped {result.strokes=strokes}
        }
        let updated=includingFrozenInk(result)
        if result.strokes.count<displayed.strokes.count || lastErase {
            trackReplacement(from:committed,to:updated)
        }
        displayed=result
        committed=updated
        if snapped {replaceDrawing(result,on:canvas);canvas.setNeedsDisplay()}
        owner.didDraw(page:page,value:committed,origin:self)
        // An older publication can block both number reset and PK end.
        // Recheck only the routed prefix, now against the committed pad.
        if delivering {
            while let sample=awaitingInk.first?.motion,sample.routed,!sample.published {
                let count=awaitingInk.count
                retireRoutedContact(sample)
                if awaitingInk.count==count {break}
            }
        }
        settleEmpty(on:canvas)
        finishWaiting()
    }
    private func includingFrozenInk(_ result:PKDrawing)->PKDrawing {
        guard isolated else {return result}
        let original=committed.strokes.filter{$0.ink.inkType != .marker}
        return PKDrawing(strokes:result.strokes+original)
    }
    func paint(animated changed:Int?=nil) {
        guard live,let owner,let paper=owner.paper else {return}
        var selected=[Int:Pick]()
        for a in anchors {
            if let mark=paper.marks[String(a.n)] { selected[a.n]=mark }
        }
        let results=paper.graded&&owner.showResults
        let hide=paper.graded && !owner.showResults
        if lastMark==selected && renderedResults==results && hiddenMarks==hide {return}
        // A pending first cover has not sampled the corrections yet.
        if inkPreview != nil {releaseInkPreview()}
        lastMark=selected;renderedResults=results;hiddenMarks=hide
        CATransaction.begin();CATransaction.setDisableActions(true)
        defer { CATransaction.commit() }
        corrections.layer.sublayers?.forEach{$0.removeFromSuperlayer()}
        marks.layer.sublayers?.forEach{$0.removeFromSuperlayer()}
        for symbol in symbols(paper,show:owner.showResults) {
            switch symbol {
            case let .pencil(stamp):
                let layer=CALayer()
                layer.frame=stamp.rect
                layer.contents=stamp.pigment.cgImage
                layer.minificationFilter = .trilinear
                corrections.layer.addSublayer(layer)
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
                if let n=changed, PaperStyle.speed>0, anchors.contains(where:{a in
                    guard a.n==n && a.choice==choice else {return false}
                    let t=a.center(size)
                    return abs(p.x+region.minX-t.x)<0.01 && abs(p.y+region.minY-t.y)<0.01
                }) {
                    let anim=CABasicAnimation(keyPath:"transform.scale")
                    anim.fromValue=0.76;anim.toValue=1;anim.duration=0.14
                    anim.timingFunction=CAMediaTimingFunction(name:.easeOut)
                    disk.add(anim,forKey:"entry")
                }
            }
        }
    }

    // A PDF copy and a live board share exactly the same masks and geometry.
    func symbols(_ paper:Paper,show:Bool)->[PaperSymbol] {
        let results=paper.graded && show
        if paper.graded && !show {return []}
        var out=[PaperSymbol]()
        // Inspect all pages before falling back to a single margin mark.
        let headings=Set(paper.targets.lazy.filter{$0.choice==0}.map(\.n))
        var firstChoices=[Int:CGRect]()
        if results {
            for a in anchors where a.choice==1 {
                let v=a.center(size),w=a.w*size.width,h=a.h*size.height
                firstChoices[a.n]=CGRect(x:v.x-region.minX-w/2,y:v.y-region.minY-h/2,width:w,height:h)
            }
        }
        for a in anchors {
            guard let mark=paper.marks[String(a.n)] else { continue }
            let v=a.center(size)
            let p=CGPoint(x:v.x-region.minX,y:v.y-region.minY)
            guard bounds.contains(p),crop.contains(v) else {continue}
            let w=a.w*size.width,h=a.h*size.height
            let margin=a.choice==1 && !headings.contains(a.n)
            var edge=p.x-w/2,top=p.y-h/2
            if results && (a.choice==0 || margin),
               let stamp=GradePencil(a.n,mark,p,width:w,height:h,bounds:bounds,margin:margin,firstChoice:firstChoices[a.n]) {
                out.append(.pencil(stamp))
                edge=min(edge,stamp.leftEdge)
                top=stamp.rect.minY
            }
            if a.choice>0 {
                let key=results && mark.wrong && mark.keys.contains(a.choice)
                if !key && mark.choice != a.choice {continue}
                let color:UIColor = key ? Pen.red.color : mark.blue ? Pen.sky.color : Pen.black.color
                let r=max(w,h)*0.56+0.35
                out.append(.number(p,r,a.choice,color))
            }else{
                if mark.doubt {
                    let s=min(7,h*0.52,max(3.4,(edge-2.6)/2)),l=edge-s-2
                    let x=l<s ? p.x:l, y=l<s ? top-s-2:p.y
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

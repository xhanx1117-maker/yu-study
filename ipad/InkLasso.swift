import UIKit
import PencilKit

// A single recognizer in the zoomed column can follow a loop across the
// gutter. It receives only pencil input on device. A finger is still free
// to pan the paper and two fingers can pinch.
private final class LassoTrace:UIGestureRecognizer {
    weak var editor:InkLasso?
    private var tracing=false
    override func touchesBegan(_ touches:Set<UITouch>,with event:UIEvent){
        guard let tip=touches.first,let view,let editor,
              editor.start(tip.preciseLocation(in:view)) else {state = .failed;return}
        tracing=true;state = .began
    }
    override func touchesMoved(_ touches:Set<UITouch>,with event:UIEvent){
        guard tracing,let t=touches.first,let view else {return}
        let samples=event.coalescedTouches(for:t) ?? [t]
        for (i,touch) in samples.enumerated() {
            editor?.track(touch.preciseLocation(in:view),refresh:i==samples.count-1)
        }
        state = .changed
    }
    override func touchesEnded(_ touches:Set<UITouch>,with event:UIEvent){
        guard tracing,let t=touches.first,let view else {state = .failed;return}
        tracing=false;editor?.end(t.preciseLocation(in:view));state = .ended
    }
    override func touchesCancelled(_ touches:Set<UITouch>,with event:UIEvent){state = .cancelled}
    override func reset(){
        if tracing {editor?.clear()}
        tracing=false
        super.reset()
    }
}

@MainActor final class InkLasso:NSObject,UIGestureRecognizerDelegate {
    weak var owner:BoardController?
    var options=LassoOptions.read() {didSet {if oldValue != options {options.save();clear()}}}
    private let trace=LassoTrace(target:nil,action:nil)
    private let finger=UIPanGestureRecognizer(target:nil,action:nil)
    private let canvas=UIView()
    private let edge=CAShapeLayer(),corners=CAShapeLayer()
    private var lifts=[LassoPreview]()
    private var constraints:LassoMotion?
    private var landingZoom:CGFloat?
    // Unlike live, this remains meaningful while the board is preparing a drop.
    var moveAttached:Bool {
        dragging && startPoint==nil && !lifts.isEmpty && lifts.allSatisfy(\.attached)
    }
    #if SIM_CHECK
    var invalidateNextMoveForCheck=false
    var moveReadyForCheck:(@MainActor ()->Void)?
    var movingPages:[Int] {lifts.filter{$0.attached && !$0.landed}.map(\.page).sorted()}
    var landedPages:[Int] {lifts.filter{$0.attached && $0.landed}.map(\.page).sorted()}
    // Only the isolated cut fixture installs a sink. Never touch the system
    // pasteboard or the app's shared fragment cache in that fixture.
    var cutSink:((InkFragment,Data)->Void)?
    private(set) var cutRejections=0
    func replaceCutSelectionForCheck(with page:Int) {
        guard owner?.batchPreparation != nil,let slice=pages[page],let scope else {return}
        clear()
        self.scope=scope
        pages[page]=slice
        updateSelection(handles:true)
    }
    #endif
    private let menu=LassoStrip(frame:.zero)
    private var detail:LassoPanel?
    private var outline=CGMutablePath()
    private var startPoint:CGPoint?
    private var lastPoint=CGPoint.zero
    private var drawing=false
    private var dragging=false
    private var resizing=false
    private var pivot:CGPoint?
    private var preview=CGAffineTransform.identity
    private var pastePoint:CGPoint?
    private var scope:String?
    private(set) var pages=[Int:LassoPage]()
    private(set) var fragment:InkFragment?
    private(set) var revision=0
    var hasSelection:Bool {fragment != nil || pastePoint != nil}
    var zoom:CGFloat {owner?.effectiveScale ?? 1}
    var live:Bool {
        guard let owner else {return false}
        return owner.showInk && owner.pens.mode == .lasso && owner.paper != nil &&
            !owner.busy && owner.connection.failure==nil && !owner.disconnected && !owner.pinching
    }
    private var valid:Bool {
        guard let owner,live,!owner.penActive,scope==owner.paper?.scope else {return false}
        return pages.allSatisfy{owner.sheetInk($0.key)==$0.value.base}
    }
    func attach(_ board:BoardController) {
        owner=board
        trace.editor=self
        trace.requiresExclusiveTouchType=true
        trace.allowedTouchTypes=[NSNumber(value:inkTouchKind.rawValue)]
        trace.delaysTouchesBegan=false;trace.delaysTouchesEnded=false
        trace.isEnabled=false
        board.column.addGestureRecognizer(trace)
        finger.maximumNumberOfTouches=1
        finger.allowedTouchTypes=[NSNumber(value:UITouch.TouchType.direct.rawValue),NSNumber(value:UITouch.TouchType.indirectPointer.rawValue)]
        finger.addTarget(self,action:#selector(pan(_:)))
        finger.delegate=self
        finger.isEnabled=false
        board.column.addGestureRecognizer(finger)
        board.paperArea.panGestureRecognizer.require(toFail:finger)
        canvas.isUserInteractionEnabled=false
        canvas.clipsToBounds=true
        canvas.isHidden=true
        let blue=UIColor(rgb:0x347ff4)
        edge.lineWidth=1.2
        edge.lineDashPattern=[4,4]
        edge.lineJoin = .round
        edge.lineCap = .round
        edge.strokeColor=blue.withAlphaComponent(0.9).cgColor
        edge.fillColor=nil
        corners.lineWidth=1.35
        corners.strokeColor=blue.cgColor
        corners.fillColor=UIColor.white.cgColor
        canvas.layer.addSublayer(edge)
        canvas.layer.addSublayer(corners)
        board.stage.addSubview(canvas)
        menu.isHidden=true
        board.stage.addSubview(menu)
    }
    func activate(_ on:Bool) {
        if !on && (trace.isEnabled || startPoint != nil || hasSelection) {clear()}
        if trace.isEnabled != on {trace.isEnabled=on}
    }
    func clear(){
        detail?.removeFromSuperview()
        detail=nil
        revision &+= 1
        restorePreview()
        if startPoint != nil {owner?.penDidEnd()}
        startPoint=nil
        scope=nil;fragment=nil;pastePoint=nil
        drawing=false;resizing=false;pivot=nil
        pages.removeAll()
        outline=CGMutablePath()
        finger.isEnabled=false
        canvas.isHidden=true
        menu.isHidden=true
    }
    private var box:CGRect {
        (fragment?.bounds ?? .null).insetBy(dx:-6/zoom,dy:-6/zoom)
    }
    private func handle(_ point:CGPoint)->CGPoint? {
        guard resizing,fragment != nil else {return nil}
        let b=box
        let x=point.x<b.midX ? b.minX:b.maxX,y=point.y<b.midY ? b.minY:b.maxY
        guard hypot(point.x-x,point.y-y)*zoom<=19 else {return nil}
        return CGPoint(x:x==b.minX ? b.maxX:b.minX,y:y==b.minY ? b.maxY:b.minY)
    }
    private func onSelection(_ pt:CGPoint)->Bool {
        guard fragment != nil else {return false}
        if resizing {return box.contains(pt) || handle(pt) != nil}
        return outline.contains(pt,using:.evenOdd)
    }
    func gestureRecognizerShouldBegin(_ recognizer:UIGestureRecognizer)->Bool {
        guard recognizer===finger,let owner,live,!owner.penActive else {return false}
        let p=finger.location(in:owner.column),delta=finger.translation(in:owner.column)
        return onSelection(CGPoint(x:p.x-delta.x,y:p.y-delta.y))
    }
    @objc private func pan(_ move:UIPanGestureRecognizer){
        guard let owner else {return}
        let pt=move.location(in:owner.column)
        switch move.state {
        case .began:
            let d=move.translation(in:owner.column)
            let origin=CGPoint(x:pt.x-d.x,y:pt.y-d.y)
            if onSelection(origin),start(origin){track(pt)}
        case .changed:track(pt)
        case .ended:end(pt)
        case .failed,.cancelled:if startPoint != nil {clear()}
        default:break
        }
    }
    func tapped(_ point:CGPoint) {
        guard inkTouchKind != .direct,live,startPoint==nil else {return}
        if onSelection(point) {reposition();return}
        if hasSelection {clear();return}
        pick(at:point)
    }
    @discardableResult func start(_ p:CGPoint)->Bool {
        guard let owner,live,!owner.penActive,owner.presentedViewController==nil,
              p.x.isFinite,p.y.isFinite else {return false}
        let held=onSelection(p)
        if !held {clear()}
        drawing = !held
        pivot=held ? handle(p):nil
        scope=owner.paper?.scope
        let tile=owner.tiles.first{$0.frame.contains(p)}
        owner.penDidBegin(tile?.page ?? owner.activePage)
        startPoint=p;lastPoint=p
        menu.isHidden=true
        if drawing {outline.move(to:p);reposition()}
        return true
    }
    func track(_ p:CGPoint,refresh:Bool=true) {
        guard let start=startPoint,live,p.x.isFinite,p.y.isFinite else {return}
        if drawing {
            if options.rectangle {
                outline=CGMutablePath()
                outline.addRect(CGRect(x:start.x,y:start.y,width:p.x-start.x,height:p.y-start.y).standardized)
            }else if hypot(p.x-lastPoint.x,p.y-lastPoint.y)*zoom>=1.1 {
                outline.addLine(to:p)
                lastPoint=p
            }
        }else {
            guard refresh,hypot(p.x-start.x,p.y-start.y)*zoom>2 || dragging else {return}
            if !dragging && !beginPreview() {clear();return}
            guard lifts.allSatisfy(\.attached) else {clear();return}
            preview=transform(from:start,to:p)
        }
        if refresh {reposition()}
    }
    func end(_ p:CGPoint) {
        guard let owner,startPoint != nil else {return}
        guard live,scope==owner.paper?.scope else {clear();return}
        track(p)
        guard startPoint != nil else {return}
        owner.penDidEnd()
        startPoint=nil
        if drawing {
            drawing=false
            outline.closeSubpath()
            let region=outline.boundingBoxOfPath
            if min(region.width,region.height)*zoom<4 {pick(at:p)}
            else {pick(outline,tap:false)}
        }else if dragging {
            let t=preview
            // Leave the ink at the release point while the drop is checked.
            // A rejected move restores the old coordinates, never the PDF.
            if !t.isIdentity {edit(.move(t))}
            if dragging && owner.batchPreparation==nil {restorePreview();reposition()}
        }else {reposition()}
    }
    private func pick(at pt:CGPoint){
        let radius=7/zoom
        let path=CGMutablePath()
        path.addEllipse(in:CGRect(x:pt.x-radius,y:pt.y-radius,width:2*radius,height:2*radius))
        pick(path,tap:true)
        if fragment==nil,Self.clip != nil,let owner,owner.tiles.contains(where:{$0.frame.contains(pt)}) {
            scope=owner.paper?.scope
            pastePoint=pt
            menu.configure(self,pasting:true)
            reposition()
        }
    }
    func pick(_ path:CGMutablePath,tap:Bool=false) {
        guard let owner,live else {clear();return}
        clear()
        scope=owner.paper?.scope
        outline=path
        let area=path.boundingBoxOfPath
        for tile in owner.tiles where tile.frame.intersects(area) {
            let key=tile.page
            guard let original=owner.drawings[key],!original.strokes.isEmpty else {continue}
            var slice=pages[key] ?? LassoPage(owner.sheetInk(key))
            // openPage already verified the binding on entry. Never treat
            // a protected fallback or an unbound old page as a mixed page.
            // After local edits use the current rows, not stale part counts.
            var mixedSize:CGSize?
            if original.strokes.count>1,!owner.protectedInkPages.contains(key),let paper=owner.paper {
                let source=paper.pages.first{$0.page==key}
                let edited=owner.versions[key] != nil
                if let brush=source?.inkBrush,brush.v==1 || brush.v==2,edited || brush.rows.contains(where:{$0.last==0}) {
                    mixedSize=tile.size
                } else if source==nil && edited {
                    mixedSize=tile.size
                }
            }
            slice.select(path,window:InkWindow(tile),options:options,tap:tap,mixedSize:mixedSize)
            if slice.hasSelection {pages[key]=slice}
        }
        updateSelection(handles:tap)
    }
    private func updateSelection(handles:Bool){
        guard let part=InkFragment(pages) else {clear();return}
        fragment=part
        revision &+= 1
        resizing=handles
        finger.isEnabled=inkTouchKind != .direct
        menu.configure(self,pasting:false)
        reposition()
    }
    func showDetails(style:Bool){
        guard valid,let owner,fragment != nil,owner.presentedViewController==nil,detail==nil else {return}
        // Keep the board as first responder. A system editing menu can
        // otherwise focus a hidden text interaction over the document.
        owner.view.endEditing(true)
        owner.becomeFirstResponder()
        let sheet=LassoPanel(self,style:style)
        detail=sheet
        owner.view.addSubview(sheet)
        showHandles()
    }
    @discardableResult func dismissDetails()->Bool {
        guard let detail else {return false}
        self.detail=nil
        detail.removeFromSuperview()
        reposition()
        return true
    }
    func showHandles(){
        guard fragment != nil else {return}
        resizing=true
        reposition()
    }
    func reposition(){
        guard let owner,drawing || hasSelection else {return}
        // The accepted preview belongs to one selection, zoom and canvas.
        // Never rescale a retired raster on zoom or leave it on a recycled tile.
        if let landingZoom,landingZoom != zoom || !lifts.allSatisfy(\.attached) {
            restorePreview()
        }
        let stage=owner.stage
        func screen(_ rect:CGRect)->CGRect {owner.column.convert(rect,to:stage)}
        let frame=stage.bounds
        guard frame.width>1,frame.height>1 else {return}
        CATransaction.begin();CATransaction.setDisableActions(true)
        defer {CATransaction.commit()}
        canvas.frame=frame
        canvas.isHidden=false
        edge.frame=frame;corners.frame=frame
        var area:CGRect
        if let pastePoint {
            edge.path=nil;corners.path=nil
            area=screen(CGRect(origin:pastePoint,size:CGSize(width:1,height:1)))
        }else if resizing || dragging {
            area=screen((fragment?.bounds ?? .null).applying(preview)).insetBy(dx:-6,dy:-6)
            let path=CGMutablePath()
            path.addRect(area)
            edge.path=path
            let dots=CGMutablePath()
            for x in [area.minX,area.maxX] {for y in [area.minY,area.maxY] {
                dots.addEllipse(in:CGRect(x:x-4,y:y-4,width:8,height:8))
            }}
            corners.path=dots
            if dragging {for lift in lifts {lift.move(preview)}}
        }else{
            let o=owner.column.convert(CGPoint.zero,to:stage)
            var transform=CGAffineTransform(a:zoom,b:0,c:0,d:zoom,tx:o.x,ty:o.y)
            edge.path=outline.copy(using:&transform)
            corners.path=nil
            area=screen(outline.boundingBoxOfPath)
        }
        let room=frame.intersection(stage.safeAreaLayoutGuide.layoutFrame)
        let visible=area.intersection(room)
        if visible.isNull || startPoint != nil || dragging || owner.pinching || owner.paperArea.isDragging {
            menu.isHidden=true;return
        }
        if let detail {
            menu.isHidden=true
            detail.place(in:owner.view,room:stage.convert(room,to:owner.view),selection:stage.convert(visible,to:owner.view))
            return
        }
        menu.place(over:visible,in:room)
    }
    private func beginPreview()->Bool {
        guard let owner,fragment != nil else {return false}
        let tiles=owner.tiles.filter{tile in
            guard tile.live,let page=pages[tile.page] else {return false}
            let w=InkWindow(tile)
            return page.rows.contains{$0.placement?.offset==w.offset && $0.placement?.region==w.region}
        }
        guard !tiles.isEmpty else {return false}
        let budget:CGFloat=2_000_000/CGFloat(tiles.count)
        // Small selections can grow quickly under a corner drag. Sample at
        // higher density once, within the same cap, not on every move.
        let density=zoom*(pivot == nil ? 1:2)
        var prepared=[LassoPreview]()
        for tile in tiles {
            guard let page=pages[tile.page],
                  let lift=LassoPreview(tile:tile,page:page,scale:density,budget:budget) else {return false}
            prepared.append(lift)
        }
        restorePreview()
        lifts=prepared
        constraints=LassoMotion(pages,pivot:pivot)
        dragging=true
        for lift in lifts {lift.mount()}
        return true
    }
    private func restorePreview(){
        for lift in lifts {lift.remove()}
        lifts.removeAll()
        landingZoom=nil
        constraints=nil
        dragging=false
        preview = .identity
    }
    // Called after all live tiles have painted the new grading visibility.
    // Keep the selection, in-flight transform and undo stack untouched.
    func refreshCorrections(){
        guard !lifts.isEmpty else {return}
        UIView.performWithoutAnimation {
            for lift in lifts {
                if let page=pages[lift.page] {lift.refreshCorrections(page)}else{lift.remove()}
            }
        }
    }
    private func landPreview(_ next:[Int:LassoPage]){
        guard dragging else {restorePreview();return}
        UIView.performWithoutAnimation {
            for lift in lifts {
                if let page=next[lift.page] {lift.land(page)}else{lift.remove()}
            }
        }
        landingZoom=zoom
        constraints=nil
        dragging=false
        preview = .identity
    }
    private func transform(from start:CGPoint,to end:CGPoint)->CGAffineTransform {
        (constraints ?? LassoMotion(pages,pivot:pivot)).transform(from:start,to:end)
    }
    func edit(_ command:LassoPage.Edit) {
        edit(command,cut:nil)
    }
    private func edit(_ command:LassoPage.Edit,cut:InkFragment?) {
        guard valid,fragment != nil,let owner else {clear();return}
        var next=pages
        for page in pages.keys {
            guard next[page]?.apply(command)==true else {
                if dragging {restorePreview();reposition()}
                owner.notify("원래 펜 종류를 확인할 수 없어 색상을 바꾸지 않았어요.")
                return
            }
        }
        guard next.values.allSatisfy({$0.rows.count<=30000}) else {owner.notify("한 페이지에 담을 수 있는 필기 수를 넘었어요.");return}
        guard let geometry=owner.geometry else {return}
        guard LassoPage.canProject(next,sizes:geometry.pages) else {
            if dragging {restorePreview();reposition()}
            owner.notify("남은 필기 조각까지 감싸 다시 선택해 주세요.")
            return
        }
        let png:Data?
        if let cut {
            guard let data=cut.image(scale:3).pngData() else {owner.notify("필기를 복사하지 못했어요.");return}
            png=data
        } else {png=nil}
        // A split made by this selection may introduce the first mask on
        // the page. Inspect the picked rows, not the original page or tool.
        let maskedMove:Bool
        if case .move=command,pages.count==1,let slice=pages.values.first {
            maskedMove=slice.rows.contains{$0.picked && $0.stroke.mask != nil}
        } else {maskedMove=false}
        #if SIM_CHECK
        if maskedMove,invalidateNextMoveForCheck,let page=next.keys.first,
           let i=next[page]?.rows.firstIndex(where:{$0.picked && $0.stroke.ink.inkType == .marker}) {
            // The real binder must reject a legacy pressure width on a marker.
            invalidateNextMoveForCheck=false
            next[page]?.base.tags[i,default:InkTag()].legacyWidth=2
        }
        #endif
        let stamp=revision
        owner.commitInk(next.mapValues(\.base),maskedMove:maskedMove,rejected:{ [weak self] in
            #if SIM_CHECK
            if cut != nil,self?.cutSink != nil {self?.cutRejections += 1}
            #endif
            guard let self,self.revision==stamp,self.dragging else {return}
            self.restorePreview()
            self.reposition()
        },accepted:{ [weak self] in
            guard let self,self.revision==stamp else {return}
            #if SIM_CHECK
            if let cut,let png,let sink=self.cutSink {sink(cut,png)}
            else if let cut,let png {Self.publish(cut,png:png)}
            #else
            if let cut,let png {Self.publish(cut,png:png)}
            #endif
            self.landPreview(next)
            self.pages=next
            self.updateSelection(handles:true)
            #if SIM_CHECK
            if maskedMove {self.moveReadyForCheck?()}
            #endif
        })
    }
    func duplicate(){
        pivot=nil
        let d=18/zoom
        var t=transform(from:.zero,to:CGPoint(x:d,y:d))
        if hypot(t.tx,t.ty)<d/2 {t=transform(from:.zero,to:CGPoint(x:-d,y:-d))}
        edit(.duplicate(t))
    }
    private static var stored:(Int,InkFragment)?
    private static var clip:InkFragment? {
        guard let stored,stored.0==UIPasteboard.general.changeCount else {stored=nil;return nil}
        return stored.1
    }
    func copy(cutting:Bool) {
        guard valid,let fragment,let owner else {clear();return}
        guard owner.protectedInkPages.isDisjoint(with:pages.keys) else {
            owner.notify("원본을 확인할 수 없는 쪽이 있어 복사하거나 잘라내지 않았어요.")
            return
        }
        if cutting {edit(.remove,cut:fragment);return}
        guard let png=fragment.image(scale:3).pngData() else {owner.notify("필기를 복사하지 못했어요.");return}
        Self.publish(fragment,png:png)
        clear()
    }
    private static func publish(_ fragment:InkFragment,png:Data) {
        let pasteboard=UIPasteboard.general
        pasteboard.setItems([["public.png":png]],options:[.localOnly:true])
        Self.stored=(pasteboard.changeCount,fragment)
    }
    func paste() {
        guard valid,let owner,let point=pastePoint,let clip=Self.clip,
              let tile=owner.tiles.first(where:{$0.frame.contains(point)}) else {clear();return}
        var slice=LassoPage(owner.sheetInk(tile.page))
        let added=clip.placed(at:point,within:InkWindow(tile))
        guard !added.isEmpty,slice.rows.count+added.count<=30000 else {clear();return}
        slice.rows.append(contentsOf:added)
        slice.base=InkStack.assembled(slice.rows)
        // A copied native-only strip can be valid beside a normal line,
        // yet impossible to save on an otherwise blank destination.
        guard let geometry=owner.geometry,LassoPage.canProject([tile.page:slice],sizes:geometry.pages) else {
            owner.notify("이 조각만 붙여 넣을 수 없어요. 다른 필기와 함께 선택해 주세요.")
            return
        }
        guard owner.commitInk([tile.page:slice.base]) else {clear();return}
        pastePoint=nil
        pages=[tile.page:slice]
        updateSelection(handles:true)
    }
    func save(){
        guard valid,let owner,let fragment,owner.presentedViewController==nil else {return}
        do {
            guard let png=fragment.image(scale:4).pngData() else {throw StudyError("필기 이미지")}
            let url=try OutgoingFile.destination("필기-"+UUID().uuidString.prefix(6)+".png")
            try png.write(to:url,options:[.atomic,.completeFileProtection])
            let picker=UIDocumentPickerViewController(forExporting:[url],asCopy:true)
            owner.present(picker,animated:true)
        } catch {owner.notify("선택한 필기를 저장하지 못했어요.")}
    }
}

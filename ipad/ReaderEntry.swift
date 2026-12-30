import UIKit
import PencilKit

extension StudyController {
    func openBoard(_ ticket:String) {
        view.endEditing(true)
        let board=BoardController(connection:BoardConnection(ticket,self))
        board.mountReader={ [weak self] space in self?.moveReader(to:space) }
        board.onExit={ [weak self] action,discardScope in self?.leaveBoard(ticket, action:action,discardScope:discardScope) }
        board.modalPresentationStyle = .overFullScreen
        board.modalTransitionStyle = .crossDissolve
        // Keep the live reader in place until the restored page can be seen.
        present(board,animated:false)
    }
}

// A floating page number must not consume the start of a pencil stroke.
final class PaperStage:UIView {
    weak var badge:UIView?
    override func hitTest(_ point:CGPoint,with event:UIEvent?)->UIView? {
        if event?.allTouches?.contains(where:{$0.type == .pencil})==true,
           let badge,badge.frame.contains(point),let sheet=subviews.first as? UIScrollView {
            return sheet.hitTest(convert(point,to:sheet),with:event)
        }
        return super.hitTest(point,with:event)
    }
}

enum BoardEdit {
    case pen([InkChange])
    case pick(Int,Pick,Pick)
}

final class BoardController:UIViewController,UIScrollViewDelegate,UIPencilInteractionDelegate,UIPopoverPresentationControllerDelegate {
    let connection:BoardConnection
    let pens=PenSettings()
    let lasso=InkLasso()
    let bar=BoardBar()
    let panel=AnswerPanel()
    let dock=ReadingDock()
    var mountReader:((UIView?)->Void)?
    let shade=UIControl()
    let paperArea=UIScrollView()
    let pageTurn=PaperTurn(target:nil,action:nil)
    let fingerZoom=UIPinchGestureRecognizer(target:nil,action:nil)
    var pinchOrigin:CGPoint?
    var pinchBase:CGFloat=1
    var pinching:Bool {pinchOrigin != nil}
    let column=UIView()
    let stage=PaperStage()
    let pageBadge=uiButton("",nil,label:"페이지와 확대 비율")
    let block=BoardProgress()
    var entry=BoardEntry.loading
    private var positioningPaper=false
    let toast=uiLabel(14,.medium,.white)
    let marker=UIPencilInteraction()
    var wheel:SqueezePalette?
    var lastWriter=Pen.black
    var lastTip:CGPoint?
    var onExit:((String,String?)->Void)?
    var printingURL:URL?
    var questionClock=QuestionClock()
    var exam:ExamWindow?
    var examTick:DispatchWorkItem?
    var paper:Paper?
    var geometry:PaperGeometry?
    var renderer:PaperRenderer?
    var tiles=[PaperTile]()
    private var mounted=[PaperTile]()
    private var sharpenAfterPen=false
    var drawings=[Int:PKDrawing]()
    var inkTags=[Int:[Int:InkTag]]()
    var protectedInkPages=Set<Int>()
    var renderReported=false
    var busy=false
    // Only the command that acquired busy may release it on a stale reply.
    weak var checkingSave:SaveIssue?
    var hasAppeared=false
    var layoutBusy=false
    var lastBounds=CGRect.zero
    var lastBadge=""
    private var menuPage:Int?
    var activePage=1
    var activeN=1
    var panelVisible=false
    var toolsHidden=false
    var showInk=true
    var showResults=true
    var penActive=false
    var readyToSave=false
    var disconnected=false
    var issueVisible=false
    var isUnmapped=false
    var currentScale:CGFloat=1
    var recentEdits=[BoardEdit]()
    var futureEdits=[BoardEdit]()
    var fitScale:CGFloat=1
    var zoomStage:CGSize = .zero
    var acting:Task<Void,Never>?
    var lateInkCheck:Task<Void,Never>?
    var batchPreparation:Task<Void,Never>?
    var sharpWork:DispatchWorkItem?
    var toastWork:DispatchWorkItem?
    var safeSave:(owner:UUID,token:UIBackgroundTaskIdentifier)?
    var inkSession=UUID() {
        didSet {if oldValue != inkSession {
            lateInkCheck?.cancel()
            lateInkCheck=nil
            menuPage=nil
            connection.clearIssue()
        }}
    }
    var encoding=[Int:Task<Void,Never>]()
    var versions=[Int:Int]()
    var canMark:Bool { !busy && !disconnected && connection.failure==nil && paper?.locked==false }
    var canUndo:Bool { !recentEdits.isEmpty && !busy && connection.failure==nil }
    var canRedo:Bool { !futureEdits.isEmpty && !busy && connection.failure==nil }
    var effectiveScale:CGFloat { max(0.05,paperArea.zoomScale) }
    var floating:Bool { view.bounds.width < 1040 }
    var top:CGFloat { view.safeAreaInsets.top }
    var automaticPanel:Bool { UserDefaults.standard.object(forKey:"yu.pen.panel110") as? Bool ?? false }
    var positionKey:String { "yu.pen.position."+(paper?.scope ?? "") }
    var currentBrush:BrushPopover? { presentedViewController as? BrushPopover }

    init(connection:BoardConnection) {
        self.connection=connection
        super.init(nibName:nil,bundle:nil)
        modalPresentationCapturesStatusBarAppearance=true
    }
    required init?(coder:NSCoder){fatalError()}
    override var preferredStatusBarStyle:UIStatusBarStyle {
        entry == .visible || presentingViewController?.traitCollection.userInterfaceStyle == .dark ? .lightContent:.darkContent
    }
    override var prefersHomeIndicatorAutoHidden:Bool { true }
    override var canBecomeFirstResponder:Bool {true}
    override func viewDidLoad(){
        super.viewDidLoad()
        overrideUserInterfaceStyle = .light
        view.isOpaque=false
        view.backgroundColor = .clear
        view.tintColor=PaperStyle.ink
        bar.owner=self;panel.owner=self;dock.owner=self
        stage.backgroundColor=PaperStyle.area
        stage.clipsToBounds=true
        view.addSubview(stage)
        stage.addSubview(paperArea)
        paperArea.addSubview(column)
        stage.addSubview(pageBadge)
        stage.badge=pageBadge
        lasso.attach(self)
        paperArea.contentInsetAdjustmentBehavior = .never
        paperArea.delegate=self
        paperArea.bounces=true
        paperArea.bouncesZoom=true
        paperArea.alwaysBounceVertical=false
        paperArea.decelerationRate = .normal
        paperArea.delaysContentTouches=false
        paperArea.canCancelContentTouches=true
        paperArea.panGestureRecognizer.allowedTouchTypes=[NSNumber(value:UITouch.TouchType.direct.rawValue),NSNumber(value:UITouch.TouchType.indirectPointer.rawValue)]
        if #available(iOS 13.4,*) {paperArea.panGestureRecognizer.allowedScrollTypesMask = .all}
        // Own the entire sheet, including its page button. One finger
        // pans. Distances between two fingers determine a single zoom,
        // even when one contact starts on a different nested view.
        stage.isMultipleTouchEnabled=true
        paperArea.isMultipleTouchEnabled=true
        pageTurn.scroll=paperArea
        paperArea.pinchGestureRecognizer?.isEnabled=false
        fingerZoom.addTarget(self,action:#selector(resizePaper(_:)))
        fingerZoom.allowedTouchTypes=[NSNumber(value:UITouch.TouchType.direct.rawValue)]
        fingerZoom.delegate=self
        stage.addGestureRecognizer(fingerZoom)
        pageTurn.addTarget(self,action:#selector(turnPaper(_:)))
        pageTurn.allowedTouchTypes=fingerZoom.allowedTouchTypes
        pageTurn.delaysTouchesBegan=false;pageTurn.delaysTouchesEnded=false
        pageTurn.cancelsTouchesInView=false
        stage.addGestureRecognizer(pageTurn)
        fingerZoom.require(toFail:pageTurn)
        let tap=UITapGestureRecognizer(target:self,action:#selector(doubleTap(_:)))
        tap.numberOfTapsRequired=2
        tap.allowedTouchTypes=[NSNumber(value:UITouch.TouchType.direct.rawValue)]
        tap.cancelsTouchesInView=false
        paperArea.addGestureRecognizer(tap)
        let reading=UITapGestureRecognizer(target:self,action:#selector(tapQuestion(_:)))
        reading.allowedTouchTypes=tap.allowedTouchTypes
        reading.cancelsTouchesInView=false
        reading.require(toFail:tap)
        paperArea.addGestureRecognizer(reading)
        lastWriter=pens.lastColor
        let hover=UIHoverGestureRecognizer(target:self,action:#selector(trackHover(_:)))
        hover.allowedTouchTypes=[NSNumber(value:UITouch.TouchType.pencil.rawValue)]
        view.addGestureRecognizer(hover)
        marker.delegate=self
        view.addInteraction(marker)
        pageBadge.titleLabel?.font = .monospacedDigitSystemFont(ofSize:12,weight:.medium)
        pageBadge.setTitleColor(PaperStyle.dim,for:.normal)
        pageBadge.backgroundColor=UIColor.white.withAlphaComponent(0.94)
        pageBadge.layer.borderColor=PaperStyle.line.cgColor
        pageBadge.layer.borderWidth=0.6
        pageBadge.layer.cornerRadius=16
        pageBadge.showsMenuAsPrimaryAction=true
        shade.backgroundColor=UIColor.black.withAlphaComponent(0.11)
        shade.addAction(UIAction { [weak self] _ in self?.togglePanel() },for:.touchUpInside)
        for v in [bar.strip,shade,panel,bar,dock,block,toast] as [UIView]{ view.addSubview(v) }
        panel.isHidden=true;shade.isHidden=true
        toast.isHidden=true
        toast.textAlignment = .center
        toast.layer.cornerRadius=15
        toast.layer.masksToBounds=true
        toast.backgroundColor=PaperStyle.ink.withAlphaComponent(0.94)
        toast.numberOfLines=3
        toast.lineBreakMode = .byWordWrapping
        block.cancel.addAction(UIAction { [weak self] _ in self?.cancelEntry() },for:.touchUpInside)
        block.isHidden=true
        bar.isHidden=true
        setPaperVisible(false)
        connection.changed={ [weak self] in self?.saveState() }
        let nc=NotificationCenter.default
        nc.addObserver(self,selector:#selector(suspended),name:UIApplication.willResignActiveNotification,object:nil)
        nc.addObserver(self,selector:#selector(activated),name:UIApplication.didBecomeActiveNotification,object:nil)
        nc.addObserver(self,selector:#selector(memoryPressure),name:UIApplication.didReceiveMemoryWarningNotification,object:nil)
        nc.addObserver(self,selector:#selector(hostLost),name:.studyHostLost,object:nil)
    }
    @objc private func trackHover(_ gesture:UIHoverGestureRecognizer) {
        let hover=gesture.state == .began || gesture.state == .changed
        if hover {lastTip=gesture.location(in:view)}
        let near=hover && pageBadge.frame.insetBy(dx:-26,dy:-21).contains(gesture.location(in:stage))
        let opacity:CGFloat=near ? 0.02:1
        if pageBadge.alpha != opacity {
            UIView.animate(withDuration:PaperStyle.speed*0.52,delay:0,options:[.allowUserInteraction,.beginFromCurrentState]){
                self.pageBadge.alpha=opacity
            }
        }
    }
    override func viewDidAppear(_ animated:Bool){
        super.viewDidAppear(animated)
        becomeFirstResponder()
        guard !hasAppeared else {resumeClock();return}
        hasAppeared=true
        load("open")
    }
    func setBusy(_ value:Bool, _ message:String="",keepSelection:Bool=false){
        checkingSave=nil
        if value {
            if !keepSelection {lasso.clear()}
            questionClock.pause()
            wheel?.hide(animated:false)
        }
        if keepSelection || !value {paperArea.isUserInteractionEnabled = !value && connection.failure==nil}
        busy=value
        if !value && entry == .visible {resumeClock()}
        block.update(value ? message:nil,canCancel:entry == .loading)
        if paper != nil { bar.strip.update() }
    }
    func load(_ method:String,index:Int=0,readAfter:Bool=false,filterAfter:Bool=false) {
        guard !busy,!penActive,!disconnected,entry != .leaving else {return}
        guard connection.inkHandoff==nil else {saveState(requested:true);return}
        let session=inkSession,scope=paper?.scope
        let initialOpen = method=="open" && entry == .loading && paper==nil
        if entry == .failed {entry = .loading}
        if method=="fresh" || method=="ungrade" {hideReading(animated:false)}
        setBusy(true,method=="fresh" ? "새 회차 준비 중":"시험지 여는 중")
        acting=Task { [weak self] in
            guard let self else {return}
            var startedMove=false
            var saved=versions
            do {
                if let scope {try await flush(scope); remember()}
                try Task.checkCancellation()
                try requireSettledInk(session,scope:scope)
                if method=="fresh" {
                    paperArea.isUserInteractionEnabled=false
                    if let paper,let source=renderer?.source,source.count==paper.bytes {
                        connection.memo=(paper.hash,source)
                    }
                }
                saved=versions
                startedMove=true
                let page=try await connection.load(method,index:index,scope:scope)
                try Task.checkCancellation()
                guard inkSession==session,paper?.scope==scope,!disconnected else {
                    throw StudyError("시험지 연결이 달라졌어요.")
                }
                // A scope change may have started in the bridge. Never tear
                // down the old canvas on a stale or superseded response.
                // Keep a live board on its save error path, not the failed
                // opening dialog whose return action exits without a flush.
                startedMove=false
                if let scope,connection.inkHandoff != nil {
                    try await flush(scope)
                    try installRetake(session,scope:scope)
                }else{
                    try requireSettledInk(session,scope:scope)
                    guard versions==saved else {throw StudyError("시험지를 여는 동안 필기가 바뀌었어요.")}
                    try install(page,first:method=="open",initialOpen:initialOpen)
                }
                if entry == .loading {
                    entry = .rendering
                    firstImageChanged()
                    return
                }
                setBusy(false)
                tickExam()
                refresh(full:true,focus:activeN)
                if method=="ungrade" {
                    if let n=page.info.firstMissing {jump(n,fold:true)}
                    notify("채점을 취소했어요. 답과 필기는 그대로예요.")
                }
                if dock.shown {
                    dock.configure(activeN)
                    dock.render()
                }else if readAfter {openReading(filterAfter ? nil:activeN)}
                if method=="open" {offerInitialRound()}
            } catch {
                guard !disconnected,entry != .leaving else {return}
                if session==inkSession,scope != nil,(connection.inkHandoff != nil ||
                   (startedMove && (hasPendingInk || saved != versions))) {
                    connection.retainRetryFailure(error)
                    setBusy(false)
                    saveState()
                    return
                }
                if entry == .cancelling {exit("close");return}
                if entry == .loading {entry = .failed}
                setBusy(false)
                if connection.failure != nil {saveState();return}
                if !startedMove && entry != .failed {showError(error);return}
                // If a topic failed part-way through switching, never let
                // stale on-screen ink be saved into the new scope.
                if method=="page" || method=="fresh" || method=="ungrade" || paper==nil || entry == .failed {
                    openingError(reason(error),method:method,index:index)
                } else {showError(error)}
            }
        }
    }
    #if SIM_CHECK
    var skipChoice=false
    #endif
    func installRetake(_ session:UUID,scope:String) throws {
        try requireSettledInk(session,scope:scope)
        guard let h=connection.inkHandoff,h.scope==scope,h.page.info.hash==paper?.hash else {
            throw StudyError("새 회차와 원래 시험지가 일치하지 않아요.")
        }
        // No actor suspension between the last old-scope check, detaching
        // the old canvases and retiring the one-page write capability.
        try install(h.page,first:false)
        connection.releaseHandoff()
    }
    func install(_ page:BoardPage, first:Bool,initialOpen:Bool=false) throws {
        guard !penActive,!hasPendingInk else {throw StudyError("마지막 필기를 확인해 주세요.")}
        let info=page.info
        // Layout sets fit scale first. Do not mount the top page, overwrite
        // the saved anchor or queue a detail patch before restoring position.
        positioningPaper=true
        sharpWork?.cancel()
        sharpenAfterPen=false
        mounted.removeAll()
        layoutBusy=true
        for tile in tiles {tile.detach();tile.removeFromSuperview()}
        lasso.clear()
        inkSession=UUID()
        tiles.removeAll();drawings.removeAll();inkTags.removeAll();protectedInkPages.removeAll();versions.removeAll()
        renderer=PaperRenderer(page.source)
        geometry=page.geometry
        paper=info;renderReported=false
        restoreExam()
        questionClock.reset(info.pace,count:info.count,only:info.topic ? info.position+1:nil,enabled:!info.locked)
        if info.topic || info.count==1 {questionClock.select(info.position+1,exact:true)}
        recentEdits.removeAll();futureEdits.removeAll()
        if first {showResults=true}
        activeN=info.position+1
        activePage=info.startPage
        let width=page.geometry.cuts.map{ $0.frame.w*1000 }.max() ?? 1000
        let anchorGroups=Dictionary(grouping:info.targets,by:\.page)
        isUnmapped=Set(info.targets.filter{$0.choice>0}.map(\.n)).count < (info.topic ? 1:info.count)
        if first { panelVisible = (!floating && automaticPanel) || (isUnmapped && !floating) }
        if info.topic && floating {panelVisible=false}
        let stored=Dictionary(grouping:info.pages,by:\.page)
        var y:CGFloat=0
        for cut in page.geometry.cuts {
            let size=page.geometry.pages[cut.page]
            let tile=PaperTile(cut,size,anchorGroups[cut.page] ?? [])
            tile.frame.origin=CGPoint(x:(width-tile.bounds.width)/2,y:y)
            column.addSubview(tile);tiles.append(tile)
            y+=tile.bounds.height+(info.topic ? 8:13)
            if drawings[cut.page]==nil,let row=stored[cut.page]?.first {
                let placement=page.geometry.legacyPlacement[cut.page]
                if stored[cut.page]?.count==1,
                   let state=try? InkCodec.openPage(row,size:size,legacy:placement) {
                    drawings[cut.page]=state.drawing
                    if !state.tags.isEmpty {inkTags[cut.page]=state.tags}
                } else {
                    protectedInkPages.insert(cut.page)
                    drawings[cut.page]=InkCodec.displayOnly(row,size:size,legacy:placement)
                }
            }
        }
        paperArea.maximumZoomScale=20;paperArea.minimumZoomScale=0.02
        paperArea.zoomScale=1
        column.frame=CGRect(x:0,y:0,width:width,height:max(1,y-(info.topic ? 8:13)))
        paperArea.contentSize=column.bounds.size
        bar.isHidden=false
        lastBounds = .zero
        layoutBusy=false
        view.setNeedsLayout();view.layoutIfNeeded()
        if info.focus>0 && info.focus<=info.count && !info.topic { revealNumber(info.focus,animated:false) }
        else if !restorePosition(){scrollToPage(info.startPage,animated:false)}
        positioningPaper=false
        showVisible();sharpenSoon()
        // Attached tiles have painted. Keep tool layout ready for the full refresh in firstImageChanged.
        if initialOpen,entry == .loading,busy,stage.alpha==0,!panelVisible,panel.isHidden,
           !info.topic,!info.single,info.workbook != true,!info.graded,!info.locked,info.focus==0,
           protectedInkPages.isEmpty,connection.failure==nil,connection.saveIssue==nil {
            bar.strip.update()
        }else{
            refresh(full:true,focus:activeN)
        }
        if entry == .visible && isUnmapped && !info.locked {notify("일부 번호는 답안판에서 직접 표시해 주세요.")}
    }

    override func viewDidLayoutSubviews(){
        super.viewDidLayoutSubviews()
        guard !layoutBusy else {return}
        if let wheel,wheel.bounds.size != view.bounds.size {wheel.hide(animated:false);lastTip=nil}
        let safe=view.safeAreaLayoutGuide.layoutFrame
        defer {lasso.reposition()}
        let w=safe.width,h=bar.height(w)
        bar.frame=CGRect(x:safe.minX,y:safe.minY,width:w,height:h)
        let y=bar.frame.maxY, space=max(1,safe.maxY-y)
        let panelWidth:CGFloat=min(292,max(238,w-30))
        let panelOpen=panelVisible && paper != nil
        let isOverlay=floating
        let omrWidth:CGFloat=panelOpen && !isOverlay ? panelWidth:0
        let left:CGFloat=toolsHidden || paper==nil ? 0:(w<490 ? 46:54)
        bar.strip.isHidden=left==0
        bar.strip.frame=CGRect(x:safe.minX,y:y,width:max(46,left),height:space)
        let room=CGRect(x:safe.minX+left,y:y,width:max(1,w-omrWidth-left),height:space)
        var newStage=room
        if dock.shown {
            let frame=dock.frameFor(room)
            if dock.guide {
                dock.frame=room
                if lastBounds.width>1 && view.bounds.contains(lastBounds) {newStage=lastBounds}
            }else{
                if frame.minX>room.minX+1 {newStage.size.width-=frame.width}
                else {newStage.size.height-=frame.height}
                dock.frame=frame
            }
        }
        panel.isHidden = !panelOpen;shade.isHidden = !panelOpen || !isOverlay
        shade.frame=CGRect(x:safe.minX,y:y,width:w,height:space)
        panel.frame=CGRect(x:safe.maxX-panelWidth,y:y,width:panelWidth,height:space)
        stage.frame=newStage
        block.frame=view.bounds
        if !toast.isHidden {positionToast()}
        guard paper != nil,newStage.width>1,newStage.height>1 else {return}
        if lastBounds != newStage {
            let saved=lastBounds == .zero ? nil : anchor()
            layoutBusy=true
            paperArea.frame=stage.bounds
            let x=stage.bounds.width
            pageBadge.frame=CGRect(x:x-125,y:stage.bounds.height-40,width:113,height:32)
            lastBounds=newStage
            fitScale=min((x-4)/max(1,column.bounds.width),paper?.topic==true ? 2.65:1.8)
            fitScale=max(0.12,fitScale)
            paperArea.minimumZoomScale=max(0.10,min(fitScale*0.76,(stage.bounds.height-6)/max(1,tiles.first?.bounds.height ?? 1414)))
            paperArea.maximumZoomScale=max(4.5,fitScale*4)
            paperArea.pinchGestureRecognizer?.isEnabled=false
            paperArea.zoomScale=min(paperArea.maximumZoomScale,max(paperArea.minimumZoomScale,fitScale*(saved?.2 ?? 1)))
            updatePadding()
            if let saved {place(saved.0,saved.1)}
            else {paperArea.contentOffset=CGPoint(x:-paperArea.contentInset.left,y:-paperArea.contentInset.top)}
            layoutBusy=false
            showVisible();sharpenSoon()
            firstImageChanged()
        }
    }
    private func updatePadding(){
        let b=paperArea.bounds
        let h=max(2,(b.width-column.bounds.width*paperArea.zoomScale)/2)
        let top:CGFloat = paper?.topic==true && column.bounds.height*paperArea.zoomScale < b.height-55 ? 12:2
        let bottom:CGFloat=48
        let new=UIEdgeInsets(top:top,left:h,bottom:bottom,right:h)
        if paperArea.contentInset != new {paperArea.contentInset=new}
    }
    func anchor()->(CGFloat,CGFloat,CGFloat){
        let box=paperArea.bounds
        let o=CGPoint(x:box.midX,y:box.midY)
        let p=column.convert(o,from:paperArea)
        // At the top, keep the heading in view when the OMR closes,
        // the device rotates or the paper reopens at a different width.
        let atStart=paperArea.contentOffset.y+paperArea.contentInset.top<=1.5
        return (p.x,atStart ? 0:p.y,max(0.06,effectiveScale/max(0.01,fitScale)))
    }
    private func place(_ x:CGFloat,_ y:CGFloat) {
        let s=effectiveScale
        let b=paperArea.bounds
        offset(CGPoint(x:x*s-b.width/2,y:y*s-b.height/2),animated:false)
    }
    func offset(_ p:CGPoint,animated:Bool){
        let i=paperArea.contentInset,b=paperArea.bounds,s=effectiveScale
        let x=max(-i.left,min(p.x,column.bounds.width*s-b.width+i.right))
        let y=max(-i.top,min(p.y,column.bounds.height*s-b.height+i.bottom))
        paperArea.setContentOffset(CGPoint(x:x,y:y),animated:animated && PaperStyle.speed>0)
    }
    func remember(){
        guard paper != nil,!positioningPaper,!layoutBusy,!pinching,!paperArea.isZooming else {return}
        let (x,y,z)=anchor()
        if !x.isFinite || !y.isFinite || !z.isFinite {return}
        UserDefaults.standard.set([Double(x),Double(y),Double(z)],forKey:positionKey)
    }
    func restorePosition()->Bool {
        guard let pos=UserDefaults.standard.array(forKey:positionKey) as? [Double] else {return false}
        return restoreAnchor(pos)
    }
    func restoreAnchor(_ pos:[Double])->Bool {
        // Stored zoom is relative to fit. A narrow window can legitimately
        // reach 4.5 / 0.12, even though its absolute zoom stays at 4.5.
        guard pos.count==3,pos.allSatisfy(\.isFinite),pos[2]>=0.06,pos[2]<=4.5/0.12 else {return false}
        paperArea.zoomScale=min(paperArea.maximumZoomScale,max(paperArea.minimumZoomScale,CGFloat(pos[2])*fitScale))
        updatePadding();place(CGFloat(pos[0]),CGFloat(pos[1]))
        return true
    }
    @objc func turnPaper(_ gesture:PaperTurn) {
        guard gesture.state == .ended else {return}
        turnPage(gesture.direction)
    }
    func turnPage(_ direction:Int,animated:Bool=true) {
        guard abs(direction)==1,!busy,!penActive,!pinching,!disconnected,
              !dock.guide,let s=paper,presentedViewController==nil else {return}
        if s.topic {adjacent(direction);return}
        guard let at=tiles.firstIndex(where:{$0.page==activePage}),tiles.indices.contains(at+direction) else {return}
        let target=tiles[at+direction].page
        lasso.clear()
        questionClock.select(nil)
        paperArea.setContentOffset(paperArea.contentOffset,animated:false)
        scrollToPage(target,animated:animated)
        if !animated {remember()}
    }
    @objc func resizePaper(_ gesture:UIPinchGestureRecognizer) {
        switch gesture.state {
        case .began:
            guard !busy,!penActive,paper != nil else {return}
            // Stop momentum before measuring the document-space anchor.
            paperArea.setContentOffset(paperArea.contentOffset,animated:false)
            pinchOrigin=gesture.location(in:column)
            pinchBase=effectiveScale/max(0.01,gesture.scale)
            sharpWork?.cancel()
        case .changed:
            guard let origin=pinchOrigin,gesture.numberOfTouches==2,!layoutBusy,
                  !busy,!penActive,gesture.scale.isFinite else {return}
            let center=gesture.location(in:stage)
            let raw=pinchBase*gesture.scale
            let scale=max(paperArea.minimumZoomScale,min(paperArea.maximumZoomScale,raw))
            // Stick to the fingers when reversing from either limit.
            if raw != scale {pinchBase=scale/max(0.01,gesture.scale)}
            layoutBusy=true
            UIView.performWithoutAnimation {
                paperArea.setZoomScale(scale,animated:false)
                updatePadding()
                let z=effectiveScale
                offset(CGPoint(x:origin.x*z-center.x,y:origin.y*z-center.y),animated:false)
            }
            layoutBusy=false
            showVisible()
        case .ended,.cancelled,.failed:
            guard pinching else {return}
            pinchOrigin=nil
            updatePadding();showVisible();sharpenSoon();remember()
        default:break
        }
    }
    func viewForZooming(in scrollView:UIScrollView)->UIView? {column}
    func scrollViewDidZoom(_ scrollView:UIScrollView) {
        if layoutBusy || positioningPaper {return}
        updatePadding()
        // The custom pinch updates its viewport in resizePaper. UIKit's
        // own animated double-tap zoom also needs newly exposed tiles.
        if !pinching {showVisible()}
    }
    func scrollViewDidScroll(_ scrollView:UIScrollView) {
        if !layoutBusy && !pinching && !scrollView.isZooming {showVisible()}
        else if !layoutBusy {lasso.reposition()}
    }
    func scrollViewDidEndZooming(_ scrollView:UIScrollView,with view:UIView?,atScale scale:CGFloat){
        guard !layoutBusy,!pinching else {return}
        updatePadding();showVisible();sharpenSoon();remember()
    }
    func scrollViewWillBeginDragging(_ scrollView:UIScrollView){
        sharpWork?.cancel()
        if paper?.topic==false && (paper?.count ?? 0)>1 {questionClock.select(nil)}
    }
    func scrollViewDidEndDecelerating(_ scrollView:UIScrollView){sharpenSoon();remember()}
    func scrollViewDidEndDragging(_ scrollView:UIScrollView,willDecelerate decelerate:Bool) { if !decelerate { sharpenSoon();remember()} }
    func scrollViewDidEndScrollingAnimation(_ scrollView:UIScrollView){showVisible();sharpenSoon();remember()}
    @objc private func tapQuestion(_ gesture:UITapGestureRecognizer){
        if pens.mode == .lasso {lasso.tapped(gesture.location(in:column));return}
        guard paper?.graded==true,!penActive,!busy,!pinching,gesture.state == .ended else {return}
        for tile in tiles where tile.live {
            let p=gesture.location(in:tile)
            guard tile.bounds.contains(p) else {continue}
            let pt=CGPoint(x:p.x+tile.region.minX,y:p.y+tile.region.minY)
            if let a=AnswerGesture.target(tile.anchors,pt,size:tile.size,scale:effectiveScale),a.choice==0 {openReading(a.n)}
            return
        }
    }
    @objc func doubleTap(_ gesture:UITapGestureRecognizer){
        guard !busy, !penActive, !paperArea.isZooming,let s=paper else {return}
        let pt=gesture.location(in:column)
        let restore=effectiveScale>fitScale*1.08
        let zoom=restore ? fitScale:min(paperArea.maximumZoomScale,fitScale*(s.topic ? 1.55:1.94))
        let width=paperArea.bounds.width/zoom,height=paperArea.bounds.height/zoom
        let x = s.topic || restore ? pt.x : (pt.x>column.bounds.width/2 ? column.bounds.width*0.75:column.bounds.width*0.25)
        let target=CGRect(x:x-width/2,y:pt.y-height/2,width:width,height:height)
        let animate=PaperStyle.speed>0
        paperArea.zoom(to:target,animated:animate)
        if !animate {updatePadding();showVisible();sharpenSoon();remember()}
    }
    func fit(){
        let y=anchor().1
        UIView.animate(withDuration:PaperStyle.speed,delay:0,options:[.beginFromCurrentState,.curveEaseOut],animations:{
            self.paperArea.zoomScale=self.fitScale
            self.updatePadding();self.place(self.column.bounds.midX,y)
        },completion:{_ in self.showVisible();self.sharpenSoon();self.remember()})
    }
    // install stacks even split question crops in strictly increasing y order.
    // Long jumps should visit the old live tiles and the new window only.
    func tileRange(_ rect:CGRect)->Range<Int> {
        var lo=0,hi=tiles.count
        while lo<hi {
            let mid=lo+(hi-lo)/2
            if tiles[mid].frame.maxY<rect.minY {lo=mid+1} else {hi=mid}
        }
        var end=lo
        while end<tiles.count && tiles[end].frame.minY<=rect.maxY {end+=1}
        return lo..<end
    }
    func showVisible() {
        guard !positioningPaper,!layoutBusy,let renderer,let info=paper, paperArea.bounds.width>1 else {return}
        let rect=column.convert(paperArea.bounds,from:paperArea)
        let extra=rect.insetBy(dx:-35,dy:-min(340,rect.height*0.42))
        let far=rect.insetBy(dx:-100,dy:-max(610,rect.height*0.76))
        mounted.removeAll { tile in
            if !tile.frame.intersects(far) {tile.detach()}
            return !tile.live
        }
        var best=CGFloat.infinity, number=activePage
        var nearest:Int?
        var neighbours=[PaperTile]()
        func mount(_ tile:PaperTile) {
            tile.attach(self,renderer:renderer,drawing:drawings[tile.page] ?? PKDrawing(),scale:effectiveScale)
            mounted.append(tile)
        }
        for i in tileRange(extra) {
            let tile=tiles[i]
            let frame=tile.frame
            if frame.intersects(extra){
                if !tile.live {
                    if frame.intersects(rect) {mount(tile)}
                    else {neighbours.append(tile)}
                }
                let d=abs(frame.midY-rect.midY)
                if d<best {number=tile.page;best=d;nearest=i}
            }
        }
        for tile in neighbours {mount(tile)}
        for tile in mounted {
            let visible=tile.convert(paperArea.bounds,from:paperArea).intersection(tile.bounds)
            tile.viewportChanged(visible,zoom:effectiveScale)
            if entry == .visible && !visible.isEmpty && tile.imageFailed && !renderReported {
                renderError(tile.page)
            }
        }
        if number != activePage && !info.topic { activePage=number }
        updateBadge(pageIndex:nearest)
        lasso.reposition()
    }
    func resumeRenderingAfterPen(){
        if sharpenAfterPen {sharpenSoon(resuming:true)}
    }
    func sharpenSoon(resuming:Bool=false){
        guard !positioningPaper,entry != .leaving else {return}
        sharpWork?.cancel()
        sharpenAfterPen=false
        let item=DispatchWorkItem { [weak self] in self?.sharpenVisible() }
        sharpWork=item
        if resuming {DispatchQueue.main.async(execute:item)}
        else {DispatchQueue.main.asyncAfter(deadline:.now()+0.08,execute:item)}
    }
    func sharpenVisible(){
        guard let renderer,!pinching,!paperArea.isZooming,!paperArea.isDragging,
              !paperArea.isDecelerating,!disconnected,entry != .leaving else {return}
        if penActive {sharpenAfterPen=true;return}
        for tile in mounted {
            let visible=tile.convert(paperArea.bounds,from:paperArea).intersection(tile.bounds)
            if !visible.isEmpty {
                tile.sharpen(renderer,visible:visible,zoom:effectiveScale,displayScale:traitCollection.displayScale)
            }
        }
    }
    func updateBadge(pageIndex:Int?=nil){
        guard let s=paper else {return}
        let size=Int((100*effectiveScale/max(0.01,fitScale)).rounded())
        let current=(pageIndex ?? tiles.firstIndex(where:{$0.page==activePage}) ?? 0)+1
        let badge=s.topic ? "\(size)%" : "\(current) / \(tiles.count)   ·   \(size)%"
        if badge != lastBadge {
            pageBadge.setTitle(badge,for:.normal)
            pageBadge.accessibilityValue=badge
            lastBadge=badge
        }
        // Zoom percentages change every frame, the page list does not.
        // Check again at pinch end even if the rounded label stayed the same.
        if pageBadge.menu==nil || (menuPage != activePage && !pinching && !paperArea.isZooming) {
            pageBadge.menu=pageMenu()
            menuPage=activePage
        }
    }
    func scrollToPage(_ n:Int,animated:Bool=true) {
        guard let tile=tiles.first(where:{$0.page==n}) ?? tiles.first else {return}
        offset(CGPoint(x:-paperArea.contentInset.left,y:tile.frame.minY*effectiveScale-12),animated:animated)
        showVisible();sharpenSoon()
    }
    func jump(_ n:Int,fold:Bool=false,animated:Bool=true) {
        guard let s=paper, (1...s.count).contains(n),!busy,!penActive else {return}
        if fold && floating && panelVisible {togglePanel()}
        if s.topic {
            if n != s.position+1 {load("page",index:n-1)}
            return
        }
        revealNumber(n,animated:animated)
    }
    private func revealNumber(_ n:Int,animated:Bool) {
        guard let s=paper else {return}
        if !dock.shown {resumeClock();questionClock.select(n,exact:true)}
        activeN=n
        panel.refresh(focus:n)
        guard let target=s.targets.first(where:{$0.n==n}),
              let tile=tiles.first(where:{$0.page==target.page}) else {return}
        let pos=target.center(tile.size)
        let x=(tile.frame.minX+pos.x-tile.region.minX)*effectiveScale
        let y=(tile.frame.minY+pos.y-tile.region.minY)*effectiveScale
        offset(CGPoint(x:x-45,y:y-62),animated:animated)
        if !animated {showVisible(); sharpenSoon()}
    }
    func adjacent(_ delta:Int) {
        guard let info=paper else {return}
        if dock.shown {if !dock.guide {dock.advance(delta)};return}
        if info.topic {jump(info.position+1+delta)}
        else {turnPage(delta)}
    }
    @objc func memoryPressure(){
        sharpWork?.cancel()
        sharpenAfterPen=false
        let rect=column.convert(paperArea.bounds,from:paperArea)
        mounted.removeAll { tile in
            if !rect.intersects(tile.frame) && !tile.writing {tile.detach()}
            else {tile.trimRendering()}
            return !tile.live
        }
        connection.memo=nil
    }
}

extension BoardController:UIGestureRecognizerDelegate {
    func gestureRecognizerShouldBegin(_ gestureRecognizer:UIGestureRecognizer)->Bool {
        gestureRecognizer !== fingerZoom || (!busy && !penActive && paper != nil)
    }
    func gestureRecognizer(_ gestureRecognizer:UIGestureRecognizer,shouldRecognizeSimultaneouslyWith other:UIGestureRecognizer)->Bool {
        gestureRecognizer === fingerZoom && other === paperArea.panGestureRecognizer
    }
}

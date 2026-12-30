import UIKit

enum BoardEntry {case loading,rendering,cancelling,failed,visible,leaving}

// The shield receives touches immediately. Only its small status label fades,
// never an opaque sheet between the library and the first rendered page.
final class BoardProgress:UIView {
    private let label=uiLabel(14,.medium,InkChrome.label)
    private let spinner=UIActivityIndicatorView(style:.medium)
    private let strip=UIView()
    private var reveal:DispatchWorkItem?
    let cancel=uiButton("취소",label:"시험지 열기 취소")

    override init(frame:CGRect) {
        super.init(frame:frame)
        backgroundColor = .clear
        strip.backgroundColor=InkChrome.shell
        strip.layer.cornerRadius=16
        strip.layer.cornerCurve = .continuous
        label.adjustsFontSizeToFitWidth=true
        label.minimumScaleFactor=0.8
        spinner.color=InkChrome.label
        cancel.setTitleColor(InkChrome.label,for:.normal)
        addSubview(strip)
        for item in [spinner,label,cancel] as [UIView] {strip.addSubview(item)}
    }
    required init?(coder:NSCoder){fatalError()}

    func update(_ message:String?,canCancel:Bool) {
        guard let message else {
            reveal?.cancel();reveal=nil
            strip.layer.removeAllAnimations()
            isHidden=true;spinner.stopAnimating()
            return
        }
        let wasHidden=isHidden
        isHidden=false
        cancel.isHidden = !canCancel
        label.text=message
        setNeedsLayout()
        // Block repeat taps synchronously, but avoid a flash for short
        // save / grade operations. Subsequent stages keep the same deadline.
        if canCancel {
            reveal?.cancel();reveal=nil
            showStrip()
        }else if wasHidden {
            strip.alpha=0
            let item=DispatchWorkItem { [weak self] in
                guard let self,!self.isHidden else {return}
                self.reveal=nil
                self.showStrip()
            }
            reveal=item
            DispatchQueue.main.asyncAfter(deadline:.now()+0.18,execute:item)
        }else if reveal==nil && !spinner.isAnimating {showStrip()}
    }
    private func showStrip(){
        spinner.startAnimating()
        if PaperStyle.speed==0 {strip.alpha=1;return}
        UIView.animate(withDuration:0.12,delay:0,options:[.allowUserInteraction,.beginFromCurrentState]){
            self.strip.alpha=1
        }
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        let action:CGFloat=cancel.isHidden ? 0:54
        let w=min(max(0,bounds.width-24),ceil(label.intrinsicContentSize.width)+62+action)
        strip.frame=CGRect(x:bounds.midX-w/2,y:bounds.midY-24,width:w,height:48)
        spinner.center=CGPoint(x:24,y:24)
        label.frame=CGRect(x:44,y:0,width:max(0,w-54-action),height:48)
        cancel.frame=CGRect(x:w-action-4,y:0,width:action,height:48)
    }
}

extension BoardController {
    func setPaperVisible(_ visible:Bool) {
        // Reveal the chrome and paper in the same transaction. Fading the
        // opaque rail and a translucent page separately darkens the reader.
        UIView.performWithoutAnimation {
            let dark=presentingViewController?.traitCollection.userInterfaceStyle == .dark
            stage.backgroundColor=dark ? InkChrome.raised:PaperStyle.area
            view.backgroundColor=visible ? InkChrome.rail:.clear
            for item in [bar,bar.strip,stage,shade,panel] as [UIView] {item.alpha=visible ? 1:0}
        }
    }

    func cancelEntry() {
        guard !disconnected,onExit != nil else {return}
        switch entry {
        case .loading:
            // Let the current bridge call unwind before asking JS to leave.
            // A leave sent while the session is moving would be rejected.
            entry = .cancelling
            block.update("열기 취소 중",canCancel:false)
            acting?.cancel()
        case .rendering:
            exit("close")
        default:break
        }
    }

    func openingError(_ message:String,method:String="open",index:Int=0) {
        let dialog=UIAlertController(title:"시험지를 열 수 없어요",message:message,preferredStyle:.alert)
        dialog.addAction(UIAlertAction(title:"돌아가기",style:.default){ [weak self] _ in self?.exit("close") })
        dialog.addAction(UIAlertAction(title:"다시 열기",style:.cancel){ [weak self] _ in self?.load(method=="page" ? "page":"open",index:index) })
        present(dialog,animated:PaperStyle.speed>0)
    }

    func firstImageChanged(_ completed:PaperTile?=nil) {
        guard entry == .rendering,!disconnected,!layoutBusy,paper != nil,onExit != nil else {return}
        if let completed,completed.superview !== column {return}
        var box=column.convert(paperArea.bounds,from:paperArea)
        guard !box.isEmpty else {return}
        // Only the restored viewport counts. A prefetch may fail, finish
        // first or get detached and re-requested during a size change.
        var visible=tiles[tileRange(box)].filter{!$0.frame.intersection(box).isEmpty}
        if visible.isEmpty,!tiles.isEmpty {
            // A very narrow restored window can land entirely in a gutter
            // between crops. Centre the nearest crop, never await an empty set.
            let near=tiles[min(tileRange(box).lowerBound,tiles.count-1)].frame
            let size=paperArea.bounds.size
            let y=min(near.maxY,max(near.minY,box.midY))
            offset(CGPoint(x:near.midX*effectiveScale-size.width/2,y:y*effectiveScale-size.height/2),animated:false)
            showVisible()
            box=column.convert(paperArea.bounds,from:paperArea)
            visible=tiles[tileRange(box)].filter{!$0.frame.intersection(box).isEmpty}
        }
        if let target=visible.first(where:{$0.imageFailed}) {
            entry = .failed
            setBusy(false)
            openingError("\(target.page)쪽을 표시할 수 없어요. 원본을 확인해 주세요.")
            return
        }
        guard !visible.isEmpty,visible.allSatisfy({$0.live && $0.imageReady}) else {return}
        entry = .visible
        setPaperVisible(true)
        setBusy(false)
        tickExam()
        refresh(full:true,focus:activeN)
        setNeedsStatusBarAppearanceUpdate()
        if isUnmapped && paper?.locked==false {notify("일부 번호는 답안판에서 직접 표시해 주세요.")}
        offerInitialRound()
    }

    var needsRoundChoice:Bool {
        guard let paper,paper.locked,!paper.topic,paper.workbook != true else {return false}
        // An explicit question points into the existing attempt. Other
        // locked papers can have the same metadata on first open and review.
        return !(paper.focus>0 && paper.focus<=paper.count)
    }
    func offerInitialRound() {
        guard needsRoundChoice else {return}
        #if SIM_CHECK
        if skipChoice {return}
        #endif
        offerRound()
    }
}

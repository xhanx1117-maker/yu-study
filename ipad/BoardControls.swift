import UIKit

enum PaperStyle {
    static let ink=UIColor(rgb:0x19191b)
    static let dim=UIColor(rgb:0x696a6e)
    static let muted=UIColor(rgb:0xededf0)
    static let paper=UIColor.white
    static let area=UIColor(rgb:0xf1f1f3)
    static let line=UIColor(rgb:0xdedee1)
    static let soft=UIColor(rgb:0xf6f6f7)
    static let green=UIColor(rgb:0x126f60)
    static let gold=UIColor(rgb:0x97600c)
    static var speed:TimeInterval { UIAccessibility.isReduceMotionEnabled ? 0 : 0.23 }
}
@MainActor func uiButton(_ title:String="", _ symbol:String?=nil, label:String?=nil, size:CGFloat=14, perform:(() -> Void)?=nil) -> UIButton {
    let b=UIButton(type:.system)
    b.tintColor=PaperStyle.ink
    b.setTitleColor(PaperStyle.ink,for:.normal)
    b.setTitleColor(PaperStyle.dim.withAlphaComponent(0.45),for:.disabled)
    b.titleLabel?.font = .systemFont(ofSize:size,weight:.medium)
    b.titleLabel?.adjustsFontSizeToFitWidth=true
    b.titleLabel?.minimumScaleFactor=0.8
    b.setTitle(title,for:.normal)
    if let symbol { b.symbol(symbol) }
    b.layer.cornerRadius=10
    b.layer.cornerCurve = .continuous
    b.accessibilityLabel=label ?? title
    if let perform { b.addAction(UIAction { _ in perform() },for:.touchUpInside) }
    return b
}
extension UIButton {
    func symbol(_ name:String, size:CGFloat=17, weight:UIImage.SymbolWeight = .regular) {
        setImage(UIImage(systemName:name,withConfiguration:UIImage.SymbolConfiguration(pointSize:size,weight:weight)),for:.normal)
    }
    func framed(_ selected:Bool) {
        backgroundColor=selected ? PaperStyle.muted:.clear
        accessibilityTraits = selected ? [.button,.selected] : [.button]
    }
    func primary(_ enabled:Bool=true) {
        backgroundColor=enabled ? PaperStyle.ink:PaperStyle.muted
        setTitleColor(enabled ? .white:PaperStyle.ink,for:.normal)
        tintColor=enabled ? .white:PaperStyle.ink
        titleLabel?.font = .systemFont(ofSize:14,weight:.semibold)
    }
}
@MainActor func uiLabel(_ size:CGFloat,_ weight:UIFont.Weight = .regular,_ color:UIColor=PaperStyle.ink)->UILabel {
    let l=UILabel()
    l.font = .systemFont(ofSize:size,weight:weight)
    l.textColor=color
    l.lineBreakMode = .byTruncatingTail
    return l
}
enum InkChrome {
    static let rail=UIColor(rgb:0x202023)
    static let shell=UIColor(rgb:0x1e1e21)
    static let raised=UIColor(rgb:0x303033)
    static let label=UIColor(rgb:0xf5f5f7)
    static let subtle=UIColor(rgb:0xb6b6be)
    static let accent=UIColor(rgb:0x509bff)
    static let hairline=UIColor.white.withAlphaComponent(0.105)
    @MainActor static func style(_ b:UIButton,_ active:Bool=false) {
        b.tintColor=active ? accent:label
        b.setTitleColor(active ? accent:label,for:.normal)
        b.setTitleColor(subtle.withAlphaComponent(0.3),for:.disabled)
        b.accessibilityTraits=active ? [.button,.selected]:[.button]
        b.isPointerInteractionEnabled=true
    }
}

final class InkSwatch:UIButton {
    private(set) var rgb=0
    private let disk=UIView(),halo=UIView()
    var diameter:CGFloat=25 {didSet{setNeedsLayout()}}
    override init(frame:CGRect){
        super.init(frame:frame)
        isAccessibilityElement=true
        disk.isUserInteractionEnabled=false;halo.isUserInteractionEnabled=false
        addSubview(halo);addSubview(disk)
        disk.layer.borderWidth=1
        halo.layer.borderColor=InkChrome.accent.cgColor
        halo.layer.borderWidth=2.3
        isPointerInteractionEnabled=true
    }
    required init?(coder:NSCoder){fatalError()}
    override var isHighlighted:Bool { didSet { alpha=isHighlighted ? 0.62:1 } }
    func display(_ value:Int,selected:Bool) {
        if rgb != value || disk.backgroundColor==nil {
            rgb=value
            accessibilityLabel=InkPalette.name(value)
            disk.backgroundColor=UIColor(rgb:value)
            disk.layer.borderColor=UIColor.white.withAlphaComponent(value==0 ? 0.42:0.16).cgColor
        }
        let traits:UIAccessibilityTraits=selected ? [.button,.selected]:[.button]
        if accessibilityTraits != traits {accessibilityTraits=traits}
        halo.isHidden = !selected
    }
    override func layoutSubviews(){
        super.layoutSubviews()
        let d=max(0,min(diameter,min(bounds.width,bounds.height)-10))
        for (v,r) in [(disk,d),(halo,d+7)] {
            v.frame=CGRect(x:bounds.midX-r/2,y:bounds.midY-r/2,width:r,height:r)
            v.layer.cornerRadius=r/2
        }
    }
}

// Two different silhouettes remain recognisable even without the active tint.
@MainActor private func nibSymbol(marker:Bool)->UIImage {
    let canvas=UIGraphicsImageRenderer(size:CGSize(width:26,height:26))
    return canvas.image { context in
        let g=context.cgContext
        g.translateBy(x:13,y:13);g.rotate(by:.pi/4)
        g.setFillColor(UIColor.white.cgColor)
        let w:CGFloat=marker ? 11.6:9.2
        let handle=UIBezierPath(roundedRect:CGRect(x:-w/2,y:-13,width:w,height:marker ? 13.4:11),
                                byRoundingCorners:[.topLeft,.topRight],cornerRadii:CGSize(width:w*0.35,height:w*0.35))
        g.addPath(handle.cgPath);g.fillPath()
        if marker {
            g.addLines(between:[CGPoint(x:-5.65,y:1.9),CGPoint(x:5.65,y:1.9),CGPoint(x:3.3,y:6.1),CGPoint(x:3.3,y:7.5),CGPoint(x:-3.3,y:7.5),CGPoint(x:-3.3,y:6.1)])
            g.closePath();g.fillPath()
            g.addLines(between:[CGPoint(x:-2.4,y:8.9),CGPoint(x:2.4,y:8.9),CGPoint(x:2.4,y:12),CGPoint(x:-2.4,y:14)])
            g.closePath();g.fillPath()
        } else {
            g.addLines(between:[CGPoint(x:-3.6,y:-0.4),CGPoint(x:3.6,y:-0.4),CGPoint(x:5.3,y:4.7),CGPoint(x:0,y:14),CGPoint(x:-5.3,y:4.7)])
            g.closePath();g.fillPath()
            g.setBlendMode(.clear)
            g.fillEllipse(in:CGRect(x:-1.45,y:3.5,width:2.9,height:2.9))
            g.fill(CGRect(x:-0.52,y:5,width:1.04,height:9))
        }
    }.withRenderingMode(.alwaysTemplate)
}

final class ToolStrip:UIScrollView {
    weak var owner:BoardController?
    let pages=uiButton("","square.grid.2x2",label:"페이지 목록")
    let pen=uiButton("","pencil.tip",label:"펜")
    let highlighter=uiButton("","highlighter",label:"형광펜")
    let eraser=uiButton("","eraser.fill",label:"지우개")
    let lasso=uiButton("","lasso",label:"올가미")
    let hand=uiButton("","hand.raised.fill",label:"손 도구")
    let undo=uiButton("","arrow.uturn.backward",label:"실행 취소")
    let redo=uiButton("","arrow.uturn.forward",label:"다시 실행")
    let colors=(0...InkPalette.slots).map{_ in InkSwatch(frame:.zero)}
    private var countShown=4
    private var displayedMarker:Bool?
    let separators=[UIView(),UIView(),UIView()]
    let nib=UIView()
    var thickness:UIButton {
        switch owner?.pens.tool {
        case .yellow:return highlighter
        case .eraser:return eraser
        default:return pen
        }
    }
    override init(frame:CGRect){
        super.init(frame:frame)
        backgroundColor=InkChrome.rail
        showsVerticalScrollIndicator=false
        delaysContentTouches=false
        contentInsetAdjustmentBehavior = .never
        scrollsToTop=false
        for v in separators {v.backgroundColor=InkChrome.hairline;addSubview(v)}
        for b in [pages,pen,highlighter,eraser,lasso,hand,undo,redo] {
            addSubview(b);InkChrome.style(b)
            b.setPreferredSymbolConfiguration(UIImage.SymbolConfiguration(pointSize:20,weight:.medium),forImageIn:.normal)
            b.accessibilityHint=[pen,highlighter,eraser].contains(b) ? "선택한 도구를 다시 누르면 설정이 열려요.":nil
        }
        nib.isUserInteractionEnabled=false
        nib.layer.cornerRadius=1.5
        addSubview(nib)
        pen.setImage(nibSymbol(marker:false),for:.normal)
        highlighter.setImage(nibSymbol(marker:true),for:.normal)
        for (i,color) in colors.enumerated() {
            addSubview(color)
            color.isHidden=i>=countShown
            color.accessibilityHint="선택한 색을 다시 누르면 색상을 편집할 수 있어요."
            color.addAction(UIAction{[weak self,weak color] _ in
                guard let owner=self?.owner,let color else {return}
                let p=owner.pens
                if owner.showInk && p.mode == .write && p.tool != .eraser && p.bank.selected==color.rgb {
                    owner.openColors(at:color)
                } else {owner.selectTint(color.rgb,marker:p.isMarker)}
            },for:.touchUpInside)
        }
        pages.addAction(UIAction{[weak self] _ in self?.owner?.pageChooser()},for:.touchUpInside)
        for b in [pen,highlighter,eraser] {
            b.addAction(UIAction{[weak self,weak b] _ in
                guard let self,let b,let owner=self.owner else {return}
                if owner.showInk && owner.pens.mode == .write && self.thickness===b {
                    owner.palette(at:b,expanded:true)
                }else{
                    owner.select(b===self.eraser ? .eraser:b===self.highlighter ? .yellow:owner.lastWriter)
                }
            },for:.touchUpInside)
        }
        lasso.accessibilityHint="한 번 더 누르면 선택 모양과 대상을 바꿀 수 있어요."
        lasso.addAction(UIAction{[weak self] _ in
            guard let self,let owner=self.owner else {return}
            if owner.showInk && owner.pens.mode == .lasso {owner.lasso.settings(at:self.lasso)}
            else {owner.useMode(.lasso)}
        },for:.touchUpInside)
        hand.addAction(UIAction{[weak self] _ in self?.owner?.useMode(.pan)},for:.touchUpInside)
        undo.addAction(UIAction{[weak self] _ in self?.owner?.travel(redo:false)},for:.touchUpInside)
        redo.addAction(UIAction{[weak self] _ in self?.owner?.travel(redo:true)},for:.touchUpInside)
    }
    required init?(coder:NSCoder){fatalError()}
    override func layoutSubviews(){
        super.layoutSubviews()
        let w=bounds.width,h=bounds.height
        guard w>1,h>1 else {return}
        let row=max(44,min(52,floor((h-46)/CGFloat(8+max(countShown,4)))))
        var y:CGFloat=4
        func group(_ views:[UIButton],_ divider:Int) {
            for v in views {
                v.frame=CGRect(x:2,y:y,width:w-4,height:row)
                y+=row
            }
            if divider<3 {
                separators[divider].frame=CGRect(x:12,y:y+5,width:w-24,height:0.5)
                y+=11
            }
        }
        group([pages],0)
        group([pen,highlighter,eraser,lasso,hand],1)
        group([undo,redo],2)
        group(Array(colors.prefix(countShown)),3)
        let sz=CGSize(width:w,height:y+6)
        if contentSize != sz {contentSize=sz}
        positionNib()
    }
    private func positionNib(){
        guard let owner else {return}
        let mode:BoardMode=owner.showInk ? owner.pens.mode:.pan
        let active=mode == .pan ? hand:mode == .lasso ? lasso:thickness
        nib.backgroundColor=InkChrome.accent
        nib.frame=CGRect(x:0,y:active.frame.midY-10,width:3,height:20)
    }
    func update(){
        guard let owner else {return}
        let mode:BoardMode=owner.showInk ? owner.pens.mode:.pan
        InkChrome.style(pen,mode == .write && thickness===pen)
        InkChrome.style(highlighter,mode == .write && thickness===highlighter)
        InkChrome.style(eraser,mode == .write && thickness===eraser)
        InkChrome.style(lasso,mode == .lasso)
        InkChrome.style(hand,mode == .pan)
        let bank=owner.pens.bank
        let list=bank.visible
        let animate=displayedMarker != nil && displayedMarker != bank.marker && window != nil && PaperStyle.speed>0
        displayedMarker=bank.marker
        if countShown != list.count {countShown=list.count;setNeedsLayout()}
        for (i,b) in colors.enumerated() {
            b.isHidden=i>=list.count
            guard !b.isHidden else {continue}
            if animate {
                let transition=CATransition()
                transition.type = .fade
                transition.duration=0.14
                b.layer.add(transition,forKey:"color")
            }
            b.display(list[i],selected:mode == .write && owner.pens.tool != .eraser && list[i]==bank.selected)
        }
        updateHistoryButtons()
        thickness.accessibilityValue=owner.pens.widthLabel
        positionNib()
    }
    func updateHistoryButtons(){
        guard let owner else {return}
        undo.isEnabled=owner.canUndo;redo.isEnabled=owner.canRedo
        undo.alpha=owner.canUndo ? 1:0.32;redo.alpha=owner.canRedo ? 1:0.32
    }
}

final class BoardBar:UIView {
    let back=uiButton("","chevron.backward",label:"문제지로 돌아가기")
    let collapse=uiButton("","sidebar.left",label:"도구 모음 접기")
    let name=uiLabel(16,.semibold,InkChrome.label)
    let detail=uiLabel(11.5,.regular,InkChrome.subtle)
    let strip=ToolStrip()
    let answers=uiButton("","list.bullet.rectangle",label:"답안판")
    let finish=uiButton("채점")
    let countdown=ExamTimeButton(frame:.zero)
    let extra=uiButton("","ellipsis",label:"더 보기")
    weak var promptedSave:SaveIssue?
    private(set) var hasSaveMenu=false
    let dismissButton=uiButton("","xmark",label:"필기 풀이 닫기")
    let rule=UIView()
    let moveLeft=uiButton("","chevron.left",label:"이전 문항")
    let moveRight=uiButton("","chevron.right",label:"다음 문항")
    let position=uiButton("",nil,label:"문항 이동")
    var topic=false
    var owner:BoardController? {get{strip.owner} set{strip.owner=newValue}}
    override init(frame:CGRect){
        super.init(frame:frame)
        backgroundColor=InkChrome.rail
        overrideUserInterfaceStyle = .dark
        for v in [name,detail,rule]{addSubview(v)}
        for b in [back,collapse,answers,extra,dismissButton,moveLeft,position,moveRight] {
            addSubview(b);InkChrome.style(b)
        }
        addSubview(finish)
        addSubview(countdown)
        countdown.isHidden=true
        rule.backgroundColor=InkChrome.hairline
        finish.layer.cornerRadius=16
        finish.titleLabel?.font = .systemFont(ofSize:14,weight:.semibold)
        finish.accessibilityIdentifier="board-grade"
        dismissButton.accessibilityIdentifier="board-close"
        back.addAction(UIAction { [weak self] _ in self?.owner?.close() },for:.touchUpInside)
        dismissButton.addAction(UIAction { [weak self] _ in self?.owner?.close("paper") },for:.touchUpInside)
        collapse.addAction(UIAction{[weak self] _ in self?.owner?.toggleTools()},for:.touchUpInside)
        answers.addAction(UIAction { [weak self] _ in self?.owner?.togglePanel() },for:.touchUpInside)
        finish.addAction(UIAction { [weak self] _ in self?.owner?.finish() },for:.touchUpInside)
        countdown.addAction(UIAction { [weak self] _ in self?.owner?.showTimerControls() },for:.touchUpInside)
        extra.showsMenuAsPrimaryAction=true
        extra.addAction(UIAction { [weak self] _ in
            guard let self,let owner=self.owner else {return}
            // Keep the menu on the board, away from a hidden text responder.
            if !owner.busy,!owner.penActive,!owner.hasPendingInk,!owner.disconnected,
               owner.presentedViewController==nil,let view=owner.viewIfLoaded,view.window != nil {
                view.endEditing(true)
                owner.becomeFirstResponder()
            }
            guard owner.connection.saveIssue != nil || self.hasSaveMenu else {return}
            self.refresh()
        },for:.menuActionTriggered)
        moveLeft.addAction(UIAction { [weak self] _ in self?.owner?.adjacent(-1) },for:.touchUpInside)
        moveRight.addAction(UIAction { [weak self] _ in self?.owner?.adjacent(1) },for:.touchUpInside)
        position.addAction(UIAction { [weak self] _ in self?.owner?.togglePanel() },for:.touchUpInside)
        position.titleLabel?.font = .monospacedDigitSystemFont(ofSize:13,weight:.semibold)
        answers.titleLabel?.font = .monospacedDigitSystemFont(ofSize:13,weight:.medium)
    }
    required init?(coder:NSCoder){fatalError()}
    func height(_ width:CGFloat)->CGFloat {54}
    override func layoutSubviews(){
        super.layoutSubviews()
        let w=bounds.width,y:CGFloat=5
        back.frame=CGRect(x:4,y:y,width:42,height:44)
        collapse.frame=CGRect(x:46,y:y,width:42,height:44)
        dismissButton.frame=CGRect(x:w-48,y:y,width:44,height:44)
        extra.frame=dismissButton.frame.offsetBy(dx:-44,dy:0)
        finish.frame=CGRect(x:w-158,y:y+5,width:62,height:34)
        let aw:CGFloat=w<540 || (topic && !countdown.isHidden && w<610) ? 40:111
        answers.frame=CGRect(x:finish.frame.minX-aw-10,y:y+4,width:aw,height:36)
        let nav=topic && w>=505
        for b in [moveLeft,moveRight,position] {b.isHidden = !nav}
        let navWidth:CGFloat=nav ? 142:0
        // Anchor the clock to the OMR. Only its left edge moves when time appears.
        let end=answers.frame.minX-6
        let room=end-navWidth
        let idle=owner?.exam==nil
        collapse.isHidden = !countdown.isHidden && room < (idle ? 140:168)
        let start:CGFloat=collapse.isHidden ? 48:96
        let clockWidth:CGFloat=countdown.isHidden ? 0:idle ? 44:min(82,max(44,room-start))
        countdown.frame=CGRect(x:end-clockWidth,y:y,width:clockWidth,height:44)
        let left=room-clockWidth
        moveLeft.frame=CGRect(x:left,y:y,width:40,height:44)
        position.frame=CGRect(x:left+40,y:y,width:62,height:44)
        moveRight.frame=CGRect(x:left+102,y:y,width:40,height:44)
        let width=max(0,left-start-4)
        name.frame=CGRect(x:start,y:detail.isHidden ? y:y+1,width:width,height:detail.isHidden ? 44:23)
        detail.frame=CGRect(x:start,y:y+24,width:width,height:18)
        name.isHidden=width<50
        rule.frame=CGRect(x:0,y:bounds.height-0.5,width:w,height:0.5)
        applyCount()
    }
    func applyCount(){
        guard let owner,let paper=owner.paper else {return}
        let scored=paper.graded && owner.showResults
        let pct=Int((Double(paper.count-paper.recordedWrong)/Double(paper.count)*100).rounded())
        let value=scored ? "\(pct)점":"\(paper.picked) / \(paper.count)"
        let title=scored ? "  \(value)   답안":"  "+value
        answers.setTitle(answers.bounds.width<55 ? "":title,for:.normal)
        answers.accessibilityLabel="답안판 · "+value
        InkChrome.style(answers,owner.panelVisible)
        answers.backgroundColor=owner.panelVisible ? InkChrome.raised:.clear
        finish.backgroundColor=owner.dock.shown && paper.graded ? InkChrome.accent:InkChrome.label
        finish.setTitleColor(owner.dock.shown && paper.graded ? .white:InkChrome.shell,for:.normal)
    }
    func refresh(){
        guard let owner,let paper=owner.paper else {return}
        strip.update()
        if topic != paper.topic {topic=paper.topic;setNeedsLayout()}
        name.text=paper.title
        let scored=paper.graded && owner.showResults
        let displayed=owner.saveStatus
        let status=owner.connection.failure != nil || displayed?.persistent==true
        let blank=paper.marks.values.filter{$0.omitted==true && $0.wrong}.count
        let answer=scored ? "정답 \(paper.count-paper.recordedWrong)  ·  오답 \(paper.recordedWrong-blank)"+(blank>0 ? "  ·  미응답 \(blank)":""):paper.subtitle
        detail.text=status ? "저장 확인 필요":answer
        detail.textColor=status ? UIColor(rgb:0xff7973):InkChrome.subtle
        detail.isHidden=(detail.text ?? "").isEmpty || bounds.width<395
        collapse.accessibilityLabel=owner.toolsHidden ? "도구 모음 펼치기":"도구 모음 접기"
        InkChrome.style(collapse,owner.toolsHidden)
        position.setTitle("\(paper.position+1)/\(paper.count)",for:.normal)
        moveLeft.isEnabled=paper.position>0;moveRight.isEnabled=paper.position+1<paper.count
        finish.setTitle(paper.graded ? "해설" : paper.locked ? "새 회차":"채점",for:.normal)
        finish.accessibilityLabel=paper.graded ? "문항 해설":paper.locked ? "새 회차":"채점"
        countdown.isHidden=paper.locked
        showExam(owner.exam)
        if (extra.accessibilityValue != nil) != status {
            extra.symbol(status ? "exclamationmark.circle":"ellipsis")
        }
        extra.accessibilityValue=status ? "저장 확인 필요":nil
        hasSaveMenu=displayed != nil
        if !hasSaveMenu {promptedSave=nil}
        extra.menu=owner.actions(showing:displayed)
        setNeedsLayout()
        applyCount()
    }
}

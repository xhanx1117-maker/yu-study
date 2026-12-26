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
final class NibButton:UIButton {
    let pen:Pen
    let disk=UIView()
    let check=UIImageView()
    init(_ pen:Pen) {
        self.pen=pen
        super.init(frame:.zero)
        accessibilityLabel=pen.name
        disk.isUserInteractionEnabled=false
        check.isUserInteractionEnabled=false
        addSubview(disk);addSubview(check)
        disk.backgroundColor=pen == .eraser ? .clear:pen.color
        check.contentMode = .center
    }
    required init?(coder:NSCoder){fatalError()}
    override var isHighlighted:Bool { didSet { alpha=isHighlighted ? 0.58:1 } }
    func update(_ selected:Bool) {
        if accessibilityTraits.contains(.selected) != selected {accessibilityTraits=selected ? [.button,.selected]:[.button]}
        render(selected)
    }
    private func render(_ selected:Bool) {
        let s:CGFloat=selected ? 26:21
        disk.frame=CGRect(x:bounds.midX-s/2,y:bounds.midY-s/2,width:s,height:s)
        disk.layer.cornerRadius=s/2
        let icon = pen == .eraser ? (selected ? "eraser.fill" : "eraser") : "checkmark"
        check.image=UIImage(systemName:icon,withConfiguration:UIImage.SymbolConfiguration(pointSize:pen == .eraser ? 18:12,weight:pen == .eraser ? .regular:.bold))
        check.isHidden=pen != .eraser && !selected
        check.frame=bounds
        check.tintColor=pen == .yellow || pen == .eraser ? PaperStyle.ink:.white
        disk.backgroundColor=pen == .eraser ? (selected ? UIColor(rgb:0xdfe0e3):.clear):pen.color
    }
    override func layoutSubviews() { super.layoutSubviews();render(accessibilityTraits.contains(.selected)) }
}

final class ToolStrip: UIView {
    let nibs=Pen.allCases.map { NibButton($0) }
    let thickness=uiButton("","line.3.horizontal.decrease",label:"굵기와 지우개 설정")
    let separator=UIView()
    let undo=uiButton("","arrow.uturn.backward",label:"실행 취소")
    let redo=uiButton("","arrow.uturn.forward",label:"다시 실행")
    var history=true {didSet{setNeedsLayout()}}
    weak var owner:BoardController?
    override init(frame:CGRect){
        super.init(frame:frame)
        backgroundColor=PaperStyle.soft
        layer.cornerRadius=15;layer.cornerCurve = .continuous
        for b in nibs {
            addSubview(b)
            b.addAction(UIAction { [weak self,weak b] _ in
                guard let self, let b,let owner=self.owner else { return }
                if owner.pens.tool==b.pen {owner.palette(at:b,expanded:true)}
                else {owner.select(b.pen)}
            },for:.touchUpInside)
        }
        thickness.symbol("line.3.horizontal.decrease", size:16,weight:.medium)
        for v in [thickness,separator,undo,redo] {addSubview(v)}
        separator.backgroundColor=PaperStyle.line
        thickness.addAction(UIAction { [weak self] _ in
            guard let self else {return}
            self.owner?.palette(at:self.thickness,expanded:true)
        },for:.touchUpInside)
        undo.addAction(UIAction { [weak self] _ in self?.owner?.travel(redo:false) },for:.touchUpInside)
        redo.addAction(UIAction { [weak self] _ in self?.owner?.travel(redo:true) },for:.touchUpInside)
    }
    required init?(coder:NSCoder){fatalError()}
    override func layoutSubviews(){
        super.layoutSubviews()
        let w=(bounds.width-(history ? 14:6))/(history ? 8:6)
        for (i,b) in (nibs.map{$0 as UIButton}+[thickness]).enumerated() {
            b.frame=CGRect(x:3+CGFloat(i)*w,y:0,width:w,height:bounds.height)
        }
        for v in [undo,redo,separator] {v.isHidden = !history}
        separator.frame=CGRect(x:7+6*w,y:11,width:1,height:bounds.height-22)
        undo.frame=CGRect(x:11+6*w,y:0,width:w,height:bounds.height)
        redo.frame=undo.frame.offsetBy(dx:w,dy:0)
    }
    func update() {
        guard let owner else {return}
        for b in nibs { b.update(owner.pens.tool==b.pen) }
        undo.isEnabled=owner.canUndo
        redo.isEnabled=owner.canRedo
        thickness.accessibilityValue=String(format:"%.1f",owner.pens.width)
    }
}

final class BoardBar:UIView {
    let back=uiButton("","chevron.backward",label:"저장하고 닫기")
    let name=uiLabel(15,.semibold)
    let detail=uiLabel(12,.regular,PaperStyle.dim)
    let strip=ToolStrip()
    let answers=uiButton("","list.bullet.rectangle",label:"답안판")
    let finish=uiButton("채점")
    let extra=uiButton("","ellipsis.circle",label:"더 보기")
    let rule=UIView()
    let moveLeft=uiButton("","chevron.left",label:"이전 문항")
    let moveRight=uiButton("","chevron.right",label:"다음 문항")
    let position=uiButton("",nil,label:"문항 이동")
    var topic=false
    var owner:BoardController? {get{strip.owner} set{strip.owner=newValue}}
    override init(frame:CGRect){
        super.init(frame:frame)
        backgroundColor = .white
        for element in [back,name,detail,strip,answers,finish,extra,rule,moveLeft,position,moveRight] as [UIView] {addSubview(element)}
        rule.backgroundColor=PaperStyle.line
        finish.primary()
        back.addAction(UIAction { [weak self] _ in self?.owner?.close() },for:.touchUpInside)
        answers.addAction(UIAction { [weak self] _ in self?.owner?.togglePanel() },for:.touchUpInside)
        finish.addAction(UIAction { [weak self] _ in self?.owner?.finish() },for:.touchUpInside)
        extra.showsMenuAsPrimaryAction=true
        moveLeft.addAction(UIAction { [weak self] _ in self?.owner?.adjacent(-1) },for:.touchUpInside)
        moveRight.addAction(UIAction { [weak self] _ in self?.owner?.adjacent(1) },for:.touchUpInside)
        position.addAction(UIAction { [weak self] _ in self?.owner?.togglePanel() },for:.touchUpInside)
        position.titleLabel?.font = .monospacedDigitSystemFont(ofSize:13,weight:.semibold)
        answers.titleLabel?.font = .monospacedDigitSystemFont(ofSize:13,weight:.semibold)
    }
    required init?(coder:NSCoder){fatalError()}
    func height(_ width:CGFloat)->CGFloat { width<712 ? 104:60 }
    override func layoutSubviews(){
        super.layoutSubviews()
        let w=bounds.width,narrow=w<712
        let y:CGFloat=narrow ? 3:8
        back.frame=CGRect(x:5,y:y,width:42,height:44)
        extra.frame=CGRect(x:w-48,y:y,width:44,height:44)
        finish.frame=CGRect(x:w-113,y:y+3,width:64,height:38)
        let aw:CGFloat = narrow && w<510 || topic && w>=712 && w<932 ? 40:103
        answers.frame=CGRect(x:finish.frame.minX-aw-6,y:y+3,width:aw,height:38)
        let end=answers.frame.minX-7
        let sw=min(367,narrow ? w-16:max(304,w-444))
        let swX=narrow ? (w-sw)/2 : min((w-sw)/2 + (topic ? min(78,max(0,1030-w)):0),end-sw)
        strip.frame=CGRect(x:swX,y:narrow ? 52:y,width:sw,height:44)
        let lineEnd=(narrow ? end:swX)-5
        let navWidth:CGFloat=topic ? min(142,max(106,lineEnd-49)):0
        let start=47+navWidth
        let availableWidth=max(0,lineEnd-start)
        name.frame=CGRect(x:start,y:y+4,width:availableWidth,height:20)
        detail.frame=CGRect(x:start,y:y+24,width:availableWidth,height:17)
        name.isHidden=availableWidth<56
        detail.isHidden=name.isHidden
        for b in [moveLeft,moveRight,position] {b.isHidden = !topic}
        if topic {
            let side=min(40,navWidth*0.29)
            moveLeft.frame=CGRect(x:45,y:y,width:side,height:44)
            position.frame=CGRect(x:45+side,y:y,width:navWidth-side*2,height:44)
            moveRight.frame=CGRect(x:45+navWidth-side,y:y,width:side,height:44)
        }
        rule.frame=CGRect(x:0,y:bounds.height-0.5,width:w,height:0.5)
        applyCount()
    }
    func applyCount() {
        guard let paper=owner?.paper else {return}
        let value=paper.graded && owner?.showResults==true ? "\(paper.count-paper.recordedWrong) / \(paper.count)" : "\(paper.picked) / \(paper.count)"
        answers.setTitle(answers.bounds.width<55 ? "" : "  "+value,for:.normal)
        answers.accessibilityLabel="답안판 · "+value
        answers.framed(owner?.panelVisible==true)
    }
    func refresh() {
        guard let owner,let paper=owner.paper else {return}
        strip.update()
        if topic != paper.topic {topic=paper.topic;setNeedsLayout()}
        name.text=paper.title
        let scored=paper.graded && owner.showResults
        let score=Int((Double(paper.count-paper.recordedWrong)/Double(max(1,paper.count))*100).rounded())
        detail.text=owner.connection.failure != nil ? "저장 확인 필요" : (scored ? "\(score)점  ·  ":"")+paper.subtitle
        detail.textColor=owner.connection.failure != nil ? Pen.red.color : PaperStyle.dim
        position.setTitle("\(paper.position+1)/\(paper.count)",for:.normal)
        moveLeft.isEnabled=paper.position>0;moveRight.isEnabled=paper.position+1<paper.count
        finish.setTitle(paper.graded ? "해설" : paper.locked ? "새 회차":"채점",for:.normal)
        finish.accessibilityLabel=paper.graded ? "문항 해설":paper.locked ? "새 회차":"전체 채점 완료"
        extra.menu=owner.actions()
        applyCount()
    }
}

final class BrushPopover:UIViewController {
    weak var owner:BoardController?
    private let presets=UISegmentedControl(items:["얇게","보통","굵게"])
    private var widths:[CGFloat] {
        switch owner?.pens.tool {
        case .yellow:return [8,14,24]
        case .eraser:return [8,18,36]
        default:return [1,owner?.pens.tool.normal ?? 1.8,3.4]
        }
    }
    private let label=uiLabel(14,.semibold)
    private let sample=UIView()
    private let width=UISlider()
    private let erase=UISegmentedControl(items:["획 지우기","부분 지우기"])
    private let reset=uiButton("기본 굵기",nil,size:12)
    private var eraseMode:Bool {owner?.pens.tool == .eraser}
    override func viewDidLoad(){
        super.viewDidLoad()
        view.backgroundColor = .white
        overrideUserInterfaceStyle = .light
        label.font = .monospacedDigitSystemFont(ofSize:14,weight:.semibold)
        presets.addTarget(self,action:#selector(presetChanged),for:.valueChanged)
        for v in [presets,label,sample,width,erase,reset] as [UIView]{view.addSubview(v)}
        width.minimumTrackTintColor=PaperStyle.ink
        erase.addTarget(self,action:#selector(typeChanged),for:.valueChanged)
        width.addTarget(self,action:#selector(change),for:.valueChanged)
        reset.addTarget(self,action:#selector(resetSize),for:.touchUpInside)
        update()
    }
    override func viewDidLayoutSubviews(){
        super.viewDidLayoutSubviews()
        let w=view.bounds.width
        let top=view.safeAreaInsets.top
        erase.frame=CGRect(x:16,y:top+12,width:w-32,height:34)
        let y=top+(eraseMode ? 51:6)
        label.frame=CGRect(x:18,y:y,width:w*0.41,height:40)
        reset.frame=CGRect(x:w-93,y:y,width:82,height:40)
        width.frame=CGRect(x:18,y:y+39,width:w-36,height:40)
        sample.center=CGPoint(x:w*0.56,y:y+20)
        presets.frame=CGRect(x:16,y:y+86,width:w-32,height:34)
    }
    @objc private func presetChanged(){
        let index=presets.selectedSegmentIndex
        guard widths.indices.contains(index) else {return}
        owner?.pens.width=widths[index]
        owner?.applyPen()
    }
    @objc private func typeChanged(){owner?.pens.part=erase.selectedSegmentIndex==1;owner?.applyPen()}
    @objc private func change(){
        guard let pens=owner?.pens else {return}
        let f:CGFloat=pens.tool == .eraser ? 1 : pens.tool == .yellow ? 2:10
        pens.width=(CGFloat(width.value)*f).rounded()/f
        owner?.applyPen()
    }
    @objc private func resetSize(){
        guard let pens=owner?.pens else {return}
        if eraseMode {pens.part=true}
        pens.width=pens.tool.normal;owner?.applyPen()
    }
    func update(){
        guard let pens=owner?.pens else {return}
        let t=pens.tool, w=pens.width
        let partial = !eraseMode || pens.part
        let bounds=CGSize(width:334,height:eraseMode ? (partial ? 187:60):142)
        if preferredContentSize != bounds {preferredContentSize=bounds}
        presets.selectedSegmentIndex=widths.firstIndex(where:{abs($0-w)<0.01}) ?? UISegmentedControl.noSegment
        presets.setTitle(eraseMode ? "작게":"얇게",forSegmentAt:0)
        presets.setTitle(eraseMode ? "크게":"굵게",forSegmentAt:2)
        label.text=t.name+"   "+String(format:"%.1f",w)
        width.minimumValue=Float(t.limits.lowerBound);width.maximumValue=Float(t.limits.upperBound)
        if !width.isTracking {width.value=Float(w)}
        width.accessibilityValue=String(format:"%.1f",w)
        width.minimumTrackTintColor=t == .eraser ? PaperStyle.ink:t.color
        width.accessibilityLabel="굵기"
        sample.backgroundColor=eraseMode ? UIColor(white:0.8,alpha:1):t.pigment
        let penWidth=min(28,w)
        sample.bounds=CGRect(x:0,y:0,width:eraseMode ? penWidth:56,height:penWidth)
        sample.layer.cornerRadius=penWidth/2
        erase.isHidden = !eraseMode
        erase.selectedSegmentIndex=pens.part ? 1:0
        for element in [width,reset,sample,label,presets] as [UIView] {element.isHidden = !partial}
        view.setNeedsLayout()
    }
}

import UIKit

private final class SizeStop:UIButton {
    let dot=UIView()
    let caption=uiLabel(11.5,.medium,InkChrome.label)
    override init(frame:CGRect){
        super.init(frame:frame)
        dot.backgroundColor = .white
        dot.isUserInteractionEnabled=false
        caption.textAlignment = .center
        caption.adjustsFontSizeToFitWidth=true;caption.minimumScaleFactor=0.75
        addSubview(dot);addSubview(caption)
        layer.cornerRadius=12;layer.cornerCurve = .continuous
        layer.borderColor=InkChrome.accent.cgColor
        isPointerInteractionEnabled=true
    }
    required init?(coder:NSCoder){fatalError()}
    func display(_ value:String,diameter:CGFloat,selected:Bool){
        caption.text=value
        accessibilityLabel=value
        accessibilityTraits=selected ? [.button,.selected]:[.button]
        dot.bounds=CGRect(x:0,y:0,width:diameter,height:diameter)
        dot.layer.cornerRadius=diameter/2
        layer.borderWidth=selected ? 2:0
        backgroundColor=selected ? InkChrome.raised:.clear
        setNeedsLayout()
    }
    override func layoutSubviews(){
        super.layoutSubviews()
        dot.center=CGPoint(x:bounds.midX,y:21)
        caption.frame=CGRect(x:2,y:bounds.height-21,width:bounds.width-4,height:18)
    }
}
final class BrushSwitch:UIView {
    let control=UISwitch()
    let name=uiLabel(14.5,.medium,InkChrome.label)
    var change:((Bool)->Void)?
    override init(frame:CGRect){
        super.init(frame:frame)
        addSubview(name);addSubview(control)
        control.onTintColor=UIColor(rgb:0x30c65a)
        backgroundColor=InkChrome.raised
        layer.cornerRadius=13;layer.cornerCurve = .continuous
        control.addTarget(self,action:#selector(changed),for:.valueChanged)
        name.isUserInteractionEnabled=true
        name.addGestureRecognizer(UITapGestureRecognizer(target:self,action:#selector(toggle)))
    }
    required init?(coder:NSCoder){fatalError()}
    @objc private func toggle(){control.setOn(!control.isOn,animated:true);changed()}
    @objc private func changed(){change?(control.isOn)}
    func set(_ text:String,_ value:Bool,perform:@escaping(Bool)->Void){
        name.text=text;control.accessibilityLabel=text
        if control.isOn != value {control.setOn(value,animated:false)}
        change=perform
    }
    override func layoutSubviews(){
        super.layoutSubviews()
        control.sizeToFit()
        control.center=CGPoint(x:bounds.width-control.bounds.width/2-12,y:bounds.midY)
        name.frame=CGRect(x:14,y:0,width:max(1,control.frame.minX-19),height:bounds.height)
    }
}

final class StrokeSample:UIView {
    var color:UIColor = .black
    var nib:CGFloat=1
    var marker=false
    var varying=false
    override func draw(_ rect:CGRect){
        guard let c=UIGraphicsGetCurrentContext() else {return}
        c.setStrokeColor(color.cgColor)
        c.setLineCap(.round);c.setLineJoin(.round)
        let y=bounds.midY
        if marker {
            c.setLineWidth(min(29,nib))
            c.move(to:CGPoint(x:22,y:y));c.addLine(to:CGPoint(x:bounds.width-22,y:y));c.strokePath()
            let attrs:[NSAttributedString.Key:Any]=[.font:UIFont.systemFont(ofSize:13,weight:.medium),.foregroundColor:InkChrome.shell]
            let text="중요한 조건" as NSString
            let size=text.size(withAttributes:attrs)
            text.draw(at:CGPoint(x:bounds.midX-size.width/2,y:y-size.height/2),withAttributes:attrs)
        }else {
            let path=UIBezierPath()
            let maxX=bounds.width-32
            for i in 0...140 {
                let u=CGFloat(i)/140
                let pos=CGPoint(x:16+maxX*u,y:y+sin(3.7*CGFloat.pi*u)*6)
                if i==0 {path.move(to:pos)}
                else {path.addLine(to:pos)}
                if varying {
                    path.lineWidth=nib*(0.52+sin(.pi*u)*0.94);path.lineCapStyle = .round
                    path.stroke();path.removeAllPoints();path.move(to:pos)
                }
            }
            if !varying {path.lineWidth=nib;path.lineCapStyle = .round;path.stroke()}
        }
    }
}

final class BrushPopover:UIViewController {
    weak var owner:BoardController?
    private let scroll=UIScrollView()
    private let titleView=uiLabel(16,.semibold,InkChrome.label)
    private let reset=uiButton("초기화",size:13)
    private let divider=UIView()
    private let heading=uiLabel(13,.medium,InkChrome.subtle)
    private let stops=(0..<5).map{_ in SizeStop()}
    private let width=UISlider(),alphaSlider=UISlider()
    private let amount=uiLabel(13,.medium,InkChrome.label),alphaText=uiLabel(13,.medium,InkChrome.label)
    private let opacity=uiLabel(13,.medium,InkChrome.subtle)
    private let sample=StrokeSample()
    private let erase=UISegmentedControl(items:["부분 지우기","획 지우기"])
    private let options=(0..<3).map{_ in BrushSwitch()}
    private var erasing:Bool {owner?.pens.tool == .eraser}
    private var highlighting:Bool {owner?.pens.tool == .yellow}
    private var widths:[CGFloat] {
        if erasing {return [5,10,18,32,50]}
        return highlighting ? [1.9,2.7,3.3,5.4,6.2]:[0.2,0.3,0.4,0.5,0.7]
    }
    override func viewDidLoad(){
        super.viewDidLoad()
        overrideUserInterfaceStyle = .dark
        view.backgroundColor=InkChrome.shell;view.tintColor=InkChrome.accent
        popoverPresentationController?.backgroundColor=InkChrome.shell
        scroll.contentInsetAdjustmentBehavior = .never;scroll.showsVerticalScrollIndicator=false
        scroll.delaysContentTouches=false
        view.addSubview(scroll)
        for v in [titleView,reset,divider,heading,width,amount,sample,erase,opacity,alphaSlider,alphaText] as [UIView]{scroll.addSubview(v)}
        for (i,stop) in stops.enumerated(){
            stop.addAction(UIAction{[weak self] _ in self?.preset(i)},for:.touchUpInside)
            scroll.addSubview(stop)
        }
        for row in options {scroll.addSubview(row)}
        reset.setTitleColor(InkChrome.subtle,for:.normal)
        reset.addTarget(self,action:#selector(resetBrush),for:.touchUpInside)
        divider.backgroundColor=InkChrome.hairline
        titleView.textAlignment = .center
        heading.text="두께";opacity.text="농도"
        erase.selectedSegmentTintColor=UIColor(rgb:0x54545a)
        erase.addTarget(self,action:#selector(eraserType),for:.valueChanged)
        sample.backgroundColor = .white
        sample.layer.cornerRadius=10;sample.clipsToBounds=true
        sample.contentMode = .redraw
        for v in [amount,alphaText]{v.textAlignment = .right;v.font = .monospacedDigitSystemFont(ofSize:13,weight:.medium)}
        for slider in [width,alphaSlider]{
            slider.minimumTrackTintColor=InkChrome.accent;slider.maximumTrackTintColor=UIColor(rgb:0x424248)
            slider.addTarget(self,action:#selector(slide(_:)),for:.valueChanged)
        }
        width.accessibilityLabel="굵기";alphaSlider.accessibilityLabel="형광펜 농도"
        alphaSlider.minimumValue=0.15;alphaSlider.maximumValue=0.70
        update()
    }
    override func viewDidLayoutSubviews(){
        super.viewDidLayoutSubviews()
        scroll.frame=view.safeAreaLayoutGuide.layoutFrame
        let w=scroll.bounds.width
        guard w>44 else {return}
        titleView.frame=CGRect(x:60,y:0,width:w-120,height:51)
        reset.frame=CGRect(x:6,y:4,width:64,height:43)
        divider.frame=CGRect(x:0,y:50,width:w,height:0.5)
        heading.frame=CGRect(x:18,y:58,width:w-32,height:21)
        let step=(w-28)/5
        for (i,v) in stops.enumerated(){v.frame=CGRect(x:16+step*CGFloat(i),y:84,width:step-4,height:62)}
        width.frame=CGRect(x:18,y:150,width:w-111,height:42)
        amount.frame=CGRect(x:w-95,y:150,width:77,height:42)
        sample.frame=CGRect(x:16,y:196,width:w-32,height:37)
        erase.frame=CGRect(x:16,y:158,width:w-32,height:37)
        opacity.frame=CGRect(x:18,y:235,width:40,height:47)
        alphaSlider.frame=CGRect(x:60,y:235,width:w-147,height:47)
        alphaText.frame=CGRect(x:w-80,y:235,width:62,height:47)
        var y:CGFloat=erasing ? 207:highlighting ? 285:244
        for row in options where !row.isHidden{
            row.frame=CGRect(x:16,y:y,width:w-32,height:46);y+=52
        }
        scroll.contentSize=CGSize(width:w,height:y+11)
    }
    private func preset(_ i:Int){
        guard let settings=owner?.pens,widths.indices.contains(i) else {return}
        if erasing {settings.width=widths[i]}else{settings.millimetres=widths[i]}
        owner?.applyPen()
    }
    @objc private func slide(_ slider:UISlider){
        guard let pens=owner?.pens else {return}
        if slider===width {
            let f:CGFloat=highlighting ? 10:100
            pens.millimetres=(CGFloat(width.value)*f).rounded()/f
        }else{pens.opacity=(CGFloat(alphaSlider.value)*100).rounded()/100}
        owner?.applyPen()
    }
    @objc private func resetBrush(){
        guard let p=owner?.pens else {return}
        p.width=p.tool.normal
        if erasing {p.part=true;p.markerOnly=false;p.returnAfterErasing=false}
        else if highlighting {p.opacity=PenSettings.defaultMarkerOpacity;p.markerLine=true}
        else {p.holdLine=true;p.pressure=false}
        owner?.applyPen()
    }
    @objc private func eraserType(){
        owner?.pens.part=erase.selectedSegmentIndex==0
        owner?.applyPen()
    }
    func update(){
        guard let owner else {return}
        let p=owner.pens
        titleView.text=erasing ? "지우개 도구":highlighting ? "형광펜":"펜 도구"
        let dims=CGSize(width:346,height:erasing ? 322:highlighting ? 348:411)
        if preferredContentSize != dims {preferredContentSize=dims}
        for (i,b) in stops.enumerated(){
            let v=widths[i],value=erasing ? p.width:p.millimetres
            let display=erasing ? ["아주 작게","작게","보통","크게","아주 크게"][i] : PenSettings.measure(v)
            let diameter:CGFloat=erasing ? [6,11,17,23,30][i]:highlighting ? (v*4.55):v*21
            b.display(display,diameter:diameter,selected:abs(value-v)<0.005)
        }
        amount.text=p.widthLabel
        width.minimumValue=highlighting ? 1.1:0.13
        width.maximumValue=highlighting ? 6.7:1.25
        if !width.isTracking {width.value=Float(p.millimetres)}
        width.accessibilityValue=p.widthLabel
        alphaText.text=String(format:"%.0f%%",p.opacity*100)
        if !alphaSlider.isTracking {alphaSlider.value=Float(p.opacity)}
        sample.color=p.color;sample.nib=p.width*owner.effectiveScale
        sample.marker=highlighting;sample.varying=p.pressure;sample.setNeedsDisplay()
        for v in [width,amount,sample] as [UIView]{v.isHidden=erasing}
        erase.isHidden = !erasing
        erase.selectedSegmentIndex=p.part ? 0:1
        for v in [opacity,alphaSlider,alphaText] as [UIView]{v.isHidden = !highlighting}
        options[1].isHidden=highlighting;options[2].isHidden=highlighting || erasing
        if erasing {
            options[0].set("형광펜만 지우기",p.markerOnly){[weak owner] in owner?.pens.markerOnly=$0;owner?.applyPen()}
            options[1].set("지우면 직전 도구로 복귀",p.returnAfterErasing){[weak owner] in owner?.pens.returnAfterErasing=$0}
        } else if highlighting {
            options[0].set("직선 보정",p.markerLine){[weak owner] in owner?.pens.markerLine=$0}
        } else {
            options[0].set("필압 반영",p.pressure){[weak owner] in owner?.pens.pressure=$0;owner?.applyPen()}
            options[1].set("멈추면 직선으로",p.holdLine){[weak owner] in owner?.pens.holdLine=$0}
            options[2].set("선지 자동 인식",p.automatic){[weak owner] in owner?.setLink($0)}
        }
        view.setNeedsLayout()
    }
}

import UIKit

private final class LassoShape:UIButton {
    let rectangle:Bool
    let shape=CAShapeLayer()
    init(rectangle:Bool){
        self.rectangle=rectangle
        super.init(frame:.zero)
        accessibilityLabel=rectangle ? "사각형":"자유형"
        accessibilityIdentifier=rectangle ? "lasso.rectangle":"lasso.freeform"
        layer.cornerRadius=13;layer.cornerCurve = .continuous
        layer.borderColor=InkChrome.accent.cgColor
        shape.fillColor=nil
        shape.strokeColor=InkChrome.label.cgColor
        shape.lineWidth=1.6
        shape.lineDashPattern=[4,3]
        shape.lineCap = .round
        layer.addSublayer(shape)
        isPointerInteractionEnabled=true
    }
    required init?(coder:NSCoder){fatalError()}
    override func layoutSubviews(){
        super.layoutSubviews()
        let p=UIBezierPath()
        if rectangle {p.append(UIBezierPath(roundedRect:CGRect(x:3,y:3,width:36,height:24),cornerRadius:2))}
        else {
            p.move(to:CGPoint(x:39,y:8))
            p.addCurve(to:CGPoint(x:2,y:16),controlPoint1:CGPoint(x:30,y:-4),controlPoint2:CGPoint(x:2,y:5))
            p.addCurve(to:CGPoint(x:25,y:27),controlPoint1:CGPoint(x:2,y:24),controlPoint2:CGPoint(x:18,y:30))
            p.addCurve(to:CGPoint(x:39,y:8),controlPoint1:CGPoint(x:34,y:24),controlPoint2:CGPoint(x:13,y:16))
            p.close()
        }
        shape.frame=CGRect(x:bounds.midX-21,y:bounds.midY-15,width:42,height:30)
        shape.path=p.cgPath
    }
    func mark(_ enabled:Bool) {
        layer.borderWidth=enabled ? 2:0
        backgroundColor=enabled ? InkChrome.raised:.clear
        accessibilityTraits=enabled ? [.button,.selected]:[.button]
    }
}

final class LassoSettings:UIViewController {
    weak var editor:InkLasso?
    private let scroll=UIScrollView()
    private let titleView=uiLabel(16,.semibold,InkChrome.label)
    private let reset=uiButton("초기화",size:13)
    private let rule=UIView()
    private let shape=uiLabel(13,.medium,InkChrome.subtle)
    private let targets=uiLabel(13,.medium,InkChrome.subtle)
    private let free=LassoShape(rectangle:false),rect=LassoShape(rectangle:true)
    private let writing=BrushSwitch(),marker=BrushSwitch()
    override func viewDidLoad() {
        super.viewDidLoad()
        overrideUserInterfaceStyle = .dark
        view.backgroundColor=InkChrome.shell
        view.tintColor=InkChrome.accent
        preferredContentSize=CGSize(width:304,height:300)
        titleView.text="올가미 도구";titleView.textAlignment = .center
        rule.backgroundColor=InkChrome.hairline
        shape.text="도형";targets.text="대상 선택"
        reset.accessibilityIdentifier="lasso.reset"
        reset.setTitleColor(InkChrome.subtle,for:.normal)
        reset.addAction(UIAction{[weak self] _ in self?.change{$0=LassoOptions()}},for:.touchUpInside)
        free.addAction(UIAction{[weak self] _ in self?.change{$0.rectangle=false}},for:.touchUpInside)
        rect.addAction(UIAction{[weak self] _ in self?.change{$0.rectangle=true}},for:.touchUpInside)
        scroll.delaysContentTouches=false
        scroll.showsVerticalScrollIndicator=false
        scroll.contentInsetAdjustmentBehavior = .never
        view.addSubview(scroll)
        for v in [titleView,rule,reset,shape,targets,free,rect,writing,marker] as [UIView]{scroll.addSubview(v)}
        update()
    }
    private func change(_ action:(inout LassoOptions)->Void){
        guard let editor else {return}
        var options=editor.options
        action(&options)
        if options.writing || options.marker {editor.options=options}
        update()
    }
    private func update(){
        guard let options=editor?.options else {return}
        free.mark(!options.rectangle);rect.mark(options.rectangle)
        writing.set("손글씨",options.writing){[weak self] value in self?.change{$0.writing=value}}
        marker.set("형광펜",options.marker){[weak self] value in self?.change{$0.marker=value}}
        // At least one ink type stays selectable. Re-enabling the other
        // switch immediately unlocks this one.
        writing.control.isEnabled=options.marker
        marker.control.isEnabled=options.writing
    }
    override func viewDidLayoutSubviews(){
        super.viewDidLayoutSubviews()
        scroll.frame=view.safeAreaLayoutGuide.layoutFrame
        let w=scroll.bounds.width
        guard w>=64 else {return}
        scroll.contentSize=CGSize(width:w,height:300)
        titleView.frame=CGRect(x:61,y:0,width:max(0,w-122),height:50)
        reset.frame=CGRect(x:6,y:3,width:62,height:44)
        rule.frame=CGRect(x:0,y:50,width:w,height:0.5)
        shape.frame=CGRect(x:16,y:60,width:w-32,height:19)
        let side=min(85,(w-40)/2)
        free.frame=CGRect(x:16,y:86,width:side,height:54)
        rect.frame=CGRect(x:24+side,y:86,width:side,height:54)
        targets.frame=CGRect(x:16,y:153,width:w-32,height:20)
        writing.frame=CGRect(x:15,y:182,width:w-30,height:47)
        marker.frame=CGRect(x:15,y:237,width:w-30,height:47)
    }
}

extension InkLasso {
    func settings(at sender:UIView) {
        guard let owner,!owner.busy,!owner.penActive,!owner.disconnected,owner.pens.mode == .lasso else {return}
        if owner.finishToolDismissal(then:{ [weak sender] b in
            if let sender,sender.window != nil {b.lasso.settings(at:sender)}
        }) {return}
        guard owner.presentedViewController==nil else {return}
        clear()
        let sheet=LassoSettings()
        sheet.editor=self
        sheet.modalPresentationStyle = .popover
        if let popup=sheet.popoverPresentationController {
            popup.sourceView=owner.view
            popup.sourceRect=sender.convert(sender.bounds,to:owner.view)
            popup.backgroundColor=InkChrome.shell
            popup.permittedArrowDirections=owner.view.bounds.width>=445 ? .left:.any
            popup.delegate=owner
        }
        sheet.loadViewIfNeeded()
        owner.present(sheet,animated:PaperStyle.speed>0)
    }
}

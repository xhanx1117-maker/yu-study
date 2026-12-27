import UIKit

// Place the two arcs around, never directly under, the Pencil tip. Angles are
// in screen coordinates. Prefer the upper-left so the hand doesn't cover them.
struct PaletteLayout {
    let pole:CGPoint
    let angle:CGFloat
    static let inner:CGFloat=150
    static let outer:CGFloat=211
    static let toolStep:CGFloat=0.346
    static let colorStep:CGFloat=0.247
    static let half:CGFloat=28
    func point(_ offset:CGFloat,r:CGFloat)->CGPoint {
        CGPoint(x:pole.x+r*cos(angle+offset),y:pole.y+r*sin(angle+offset))
    }
    func slot(_ index:Int,color:Bool)->CGPoint {
        if color { return point((CGFloat(index)-1.5)*Self.colorStep,r:Self.outer) }
        return point((CGFloat(index)-2.5)*Self.toolStep,r:Self.inner)
    }
    static func fit(near tip:CGPoint,in rect:CGRect)->PaletteLayout? {
        guard rect.width>284,rect.height>276,tip.x.isFinite,tip.y.isFinite else {return nil}
        var cost=CGFloat.greatestFiniteMagnitude
        var best:PaletteLayout?
        for step in 0..<48 {
            let delta=(step%2==0 ? 1 : -1)*((step+1)/2)
            let a=CGFloat(-16+delta)*CGFloat.pi/24
            let test=PaletteLayout(pole:tip,angle:a)
            var union=CGRect.null
            for i in 0...20 {
                let t=CGFloat(i)/10-1
                for pt in [test.point(t*2.5*toolStep,r:inner),test.point(t*1.5*colorStep,r:outer)]{
                    union=union.union(CGRect(x:pt.x-31,y:pt.y-31,width:62,height:62))
                }
            }
            guard union.width<=rect.width,union.height<=rect.height else {continue}
            let dx=min(max(0,rect.minX-union.minX),rect.maxX-union.maxX)
            let dy=min(max(0,rect.minY-union.minY),rect.maxY-union.maxY)
            let c=hypot(dx,dy)+abs(CGFloat(delta))*1.3
            if c<cost {
                cost=c
                best=PaletteLayout(pole:CGPoint(x:tip.x+dx,y:tip.y+dy),angle:a)
                if c==0 {break}
            }
        }
        return best
    }
}

@MainActor final class SqueezePalette:UIView {
    weak var owner:BoardController?
    let tip:CGPoint
    let shape:PaletteLayout
    private let arc=UIView()
    private let tools:[UIButton]
    private let colors=[Pen.black,.sky,.red,.yellow]
    private var swatches=[UIButton]()
    private var dots=[UIView]()
    private let backdrop=UIControl()
    private var closed=false
    private let accent=UIColor(rgb:0x73b3ff)
    private let background=UIColor(rgb:0x202022)
    private var lastPen:Pen
    init(_ board:BoardController, tip:CGPoint,layout:PaletteLayout) {
        self.owner=board;self.tip=tip;self.shape=layout
        lastPen=board.lastWriter
        let items=[("arrow.uturn.backward","실행 취소"),("arrow.uturn.forward","다시 실행"),
                   ("pencil.tip","펜"),("highlighter","형광펜"),("eraser.fill","지우개"),
                   ("slider.horizontal.3","굵기와 지우개 설정")]
        tools=items.map {uiButton("",$0.0,label:$0.1)}
        super.init(frame:board.view.bounds)
        accessibilityViewIsModal=true
        backdrop.frame=bounds
        backdrop.addAction(UIAction{[weak self] _ in self?.hide()},for:.touchUpInside)
        addSubview(backdrop)
        arc.frame=bounds
        arc.isUserInteractionEnabled=false
        addSubview(arc)
        addRing(radius:PaletteLayout.inner,span:2.5*PaletteLayout.toolStep,width:56)
        addRing(radius:PaletteLayout.outer,span:1.5*PaletteLayout.colorStep,width:51)
        for index in [-1,2] {
            let delta=CGFloat(index)*PaletteLayout.toolStep
            let path=UIBezierPath()
            path.move(to:layout.point(delta,r:PaletteLayout.inner-23))
            path.addLine(to:layout.point(delta,r:PaletteLayout.inner+23))
            let line=CAShapeLayer()
            line.strokeColor=UIColor.white.withAlphaComponent(0.15).cgColor
            line.path=path.cgPath;line.lineWidth=0.8
            arc.layer.addSublayer(line)
        }
        for (i,b) in tools.enumerated(){
            b.frame=CGRect(x:0,y:0,width:46,height:46)
            b.center=layout.slot(i,color:false)
            b.tintColor = .white
            b.layer.cornerRadius=23
            b.accessibilityIdentifier="squeeze.tool.\(i)"
            b.setPreferredSymbolConfiguration(UIImage.SymbolConfiguration(pointSize:20,weight:.medium),forImageIn:.normal)
            b.addAction(UIAction{[weak self] _ in self?.use(i)},for:.touchUpInside)
            addSubview(b)
        }
        for (i,pen) in colors.enumerated() {
            let button=UIButton(type:.custom)
            button.accessibilityLabel=pen.name
            button.accessibilityIdentifier="squeeze.color."+pen.rawValue
            button.frame=CGRect(x:0,y:0,width:46,height:46)
            button.center=layout.slot(i,color:true)
            let dot=UIView(frame:CGRect(x:9,y:9,width:28,height:28))
            dot.backgroundColor=pen.color
            dot.isUserInteractionEnabled=false
            dot.layer.cornerRadius=14
            dot.layer.borderWidth=1
            dot.layer.borderColor=UIColor.white.withAlphaComponent(0.28).cgColor
            button.addSubview(dot)
            button.layer.cornerRadius=23
            button.addAction(UIAction{[weak self] _ in
                guard let self else {return}
                if pen == .yellow {
                    self.owner?.selectTint(InkPalette.yellow,marker:true)
                    self.hide()
                }else{self.choose(pen)}
            },for:.touchUpInside)
            addSubview(button);swatches.append(button);dots.append(dot)
        }
        update()
    }
    required init?(coder:NSCoder){fatalError()}
    private func addRing(radius:CGFloat,span:CGFloat,width:CGFloat) {
        let path=UIBezierPath(arcCenter:shape.pole,radius:radius,startAngle:shape.angle-span,endAngle:shape.angle+span,clockwise:true)
        let body=CAShapeLayer()
        body.fillColor=nil
        body.strokeColor=background.cgColor
        body.lineWidth=width;body.lineCap = .round
        body.path=path.cgPath
        body.shadowColor=UIColor.black.cgColor
        body.shadowRadius=7
        body.shadowOpacity=0.24
        body.shadowOffset=CGSize(width:0,height:3)
        body.shadowPath=path.cgPath.copy(strokingWithWidth:width,lineCap:.round,lineJoin:.round,miterLimit:1)
        arc.layer.addSublayer(body)
    }
    func update(){
        guard let owner else {return}
        let pen=owner.pens.tool
        if pen != .eraser && pen != .yellow {lastPen=pen}
        tools[0].isEnabled=owner.canUndo
        tools[1].isEnabled=owner.canRedo
        for (i,button) in tools.enumerated(){
            let chosen = i == (pen == .eraser ? 4:pen == .yellow ? 3:2)
            button.tintColor=chosen ? accent:.white
            button.accessibilityTraits=chosen ? [.button,.selected]:[.button]
        }
        for (i,dot) in dots.enumerated(){
            let chosen=pen==colors[i] && (pen != .yellow || owner.pens.markers.selected==InkPalette.yellow)
            dot.layer.borderWidth=chosen ? 2:1
            dot.layer.borderColor=UIColor.white.withAlphaComponent(chosen ? 1:0.3).cgColor
            dot.transform=chosen ? CGAffineTransform(scaleX:1.14,y:1.14):.identity
            swatches[i].accessibilityTraits=chosen ? [.button,.selected]:[.button]
        }
    }
    private func choose(_ pen:Pen){
        owner?.select(pen)
        hide()
    }
    private func use(_ index:Int){
        switch index {
        case 0,1:owner?.travel(redo:index==1);update()
        case 2:choose(lastPen)
        case 3:choose(.yellow)
        case 4:choose(.eraser)
        default:
            let whereToShow=tools[5].center
            hide(animated:false)
            owner?.palette(expanded:true,point:whereToShow)
        }
    }
    func appear() {
        guard let owner else {return}
        owner.view.addSubview(self)
        if PaperStyle.speed>0 {
            alpha=0
            transform=smallTransform
            UIView.animate(withDuration:0.18,delay:0,options:[.beginFromCurrentState,.curveEaseOut,.allowUserInteraction]){
                self.alpha=1;self.transform = .identity
            }
        }
        UIAccessibility.post(notification:.screenChanged,argument:tools[2])
    }
    private var smallTransform:CGAffineTransform {
        let dx=shape.pole.x-bounds.midX, dy=shape.pole.y-bounds.midY
        return CGAffineTransform(translationX:dx*0.13,y:dy*0.13).scaledBy(x:0.87,y:0.87)
    }
    func hide(animated:Bool=true) {
        guard !closed else {return}
        closed=true;owner?.wheel=nil
        isUserInteractionEnabled=false
        layer.removeAllAnimations()
        if !animated || PaperStyle.speed==0 { removeFromSuperview();return }
        UIView.animate(withDuration:0.12,delay:0,options:[.beginFromCurrentState,.curveEaseIn],animations:{
            self.alpha=0;self.transform=self.smallTransform
        },completion:{_ in self.removeFromSuperview()})
    }
    override func accessibilityPerformEscape()->Bool {hide();return true}
}

extension BoardController {
    func squeeze(at point:CGPoint?) {
        guard !busy,!penActive,!disconnected else {return}
        if let wheel { wheel.hide();return }
        if let currentBrush {currentBrush.dismiss(animated:true);return}
        guard presentedViewController==nil else {return}
        let safe=view.safeAreaLayoutGuide.layoutFrame.insetBy(dx:9,dy:9)
        let hint=point ?? lastTip
        let tip=hint.flatMap {view.bounds.contains($0) ? $0:nil} ?? CGPoint(x:stage.frame.midX,y:stage.frame.midY)
        guard let layout=PaletteLayout.fit(near:tip,in:safe) else { palette(point:tip);return }
        let menu=SqueezePalette(self,tip:tip,layout:layout)
        wheel=menu
        menu.appear()
    }
    func eraserShortcut(){
        guard !busy,!penActive else {return}
        wheel?.hide()
        pens.toggleEraser()
        applyPen()
    }
}

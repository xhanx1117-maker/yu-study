import UIKit

// Grid and wheel deliver the same sRGB values. The selector and handles move
// independently from the cached backgrounds, including during Pencil drags.
final class ColorField:UIControl {
    private static let hues:[CGFloat]=[194,218,259,291,331,357,18,37,45,56,69,96]
    private static let levels:[(CGFloat,CGFloat)]=[(1,0.29),(1,0.44),(1,0.61),(1,0.78),(1,0.90),(0.98,1),(0.75,1),(0.5,1),(0.22,1)]
    static let pixels:[Int] = {
        var value=(0..<12).map{(11-$0)*255/11*0x010101}
        for (s,v) in levels {
            for h in hues {
                value.append(UIColor(hue:h/360,saturation:s,brightness:v,alpha:1).inkComponents?.rgb ?? 0)
            }
        }
        return value
    }()
    private let swatches=UIImageView(),ring=UIImageView()
    private let sv=UIView()
    private let soften=CAGradientLayer(),shade=CAGradientLayer()
    private let cursor=UIView(),tone=UIView(),tint=UIView()
    private var hue:CGFloat=0, saturation:CGFloat=0, value:CGFloat=0
    private var settingHue=false
    private var before=0
    private var previousHue:CGFloat=0
    private(set) var rgb=0
    var wheel=false {didSet{if oldValue != wheel {configure()}}}
    private func configure(){
        accessibilityLabel=wheel ? "컬러휠":"색상 격자"
        accessibilityIdentifier=wheel ? "field.wheel":"field.grid"
        swatches.isHidden=wheel
        for v in [ring,sv,tone,tint] {v.isHidden = !wheel}
        setNeedsLayout()
    }
    override init(frame:CGRect) {
        super.init(frame:frame)
        isAccessibilityElement=true
        accessibilityTraits=[.adjustable]
        for v in [swatches,ring,sv,cursor,tone,tint] {
            addSubview(v)
            v.isUserInteractionEnabled=false
        }
        swatches.layer.cornerRadius=11;swatches.clipsToBounds=true
        swatches.layer.magnificationFilter = .nearest
        swatches.layer.minificationFilter = .nearest
        let f=UIGraphicsImageRendererFormat();f.scale=1;f.opaque=true
        swatches.image=UIGraphicsImageRenderer(size:CGSize(width:12,height:10),format:f).image { c in
            for (i,rgb) in Self.pixels.enumerated(){
                UIColor(rgb:rgb).setFill()
                c.fill(CGRect(x:i%12,y:i/12,width:1,height:1))
            }
        }
        for v in [cursor,tone,tint] {
            v.layer.borderColor=UIColor.white.cgColor;v.layer.borderWidth=2.2
            v.layer.shadowColor=UIColor.black.cgColor;v.layer.shadowRadius=2
            v.layer.shadowOpacity=0.58;v.layer.shadowOffset=CGSize(width:0,height:0.5)
        }
        sv.layer.cornerRadius=5;sv.clipsToBounds=true
        soften.colors=[UIColor.white.cgColor,UIColor.white.withAlphaComponent(0).cgColor]
        soften.startPoint=CGPoint(x:0,y:0.5);soften.endPoint=CGPoint(x:1,y:0.5)
        shade.colors=[UIColor.black.withAlphaComponent(0).cgColor,UIColor.black.cgColor]
        sv.layer.addSublayer(soften);sv.layer.addSublayer(shade)
        configure()
    }
    required init?(coder:NSCoder){fatalError()}
    func display(_ rgb:Int) {
        if isTracking {return}
        self.rgb=rgb
        var h:CGFloat=0,s:CGFloat=0,v:CGFloat=0,a:CGFloat=0
        UIColor(rgb:rgb).getHue(&h,saturation:&s,brightness:&v,alpha:&a)
        if s>0 {hue=h}
        saturation=s;value=v
        setNeedsLayout()
    }
    private func paintRing(_ diameter:CGFloat) {
        if ring.image?.size.width==diameter {return}
        ring.image=UIGraphicsImageRenderer(size:CGSize(width:diameter,height:diameter)).image{ context in
            let c=context.cgContext,center=CGPoint(x:diameter/2,y:diameter/2)
            let n=720
            c.setLineWidth(diameter*0.101)
            for i in 0..<n {
                let h=CGFloat(i)/CGFloat(n)
                c.setStrokeColor(UIColor(hue:h,saturation:1,brightness:1,alpha:1).cgColor)
                let theta = -2*CGFloat.pi*h
                c.addArc(center:center,radius:diameter*0.44,startAngle:theta,endAngle:theta-0.019,clockwise:true)
                c.strokePath()
            }
        }
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        guard bounds.width>20,bounds.height>20 else {return}
        let d=floor(min(bounds.width,bounds.height))
        let mid=CGPoint(x:bounds.midX,y:bounds.midY)
        swatches.frame=bounds
        ring.frame=CGRect(x:mid.x-d/2,y:mid.y-d/2,width:d,height:d)
        if wheel {paintRing(d)}
        let side=(0.435*d).rounded()
        sv.frame=CGRect(x:mid.x-side/2,y:mid.y-side/2,width:side,height:side)
        CATransaction.begin();CATransaction.setDisableActions(true)
        soften.frame=sv.bounds;shade.frame=sv.bounds
        CATransaction.commit()
        for v in [tone,tint] {
            v.bounds=CGRect(x:0,y:0,width:23,height:23)
            v.layer.cornerRadius=11.5
        }
        updateHandles()
    }
    private func updateHandles() {
        accessibilityValue=InkPalette.name(rgb)
        cursor.isHidden=true
        if wheel {
            let a=2*CGFloat.pi*hue,r=ring.bounds.width*0.44
            tone.center=CGPoint(x:bounds.midX+r*cos(a),y:bounds.midY-r*sin(a))
            sv.backgroundColor=UIColor(hue:hue,saturation:1,brightness:1,alpha:1)
            tone.backgroundColor=sv.backgroundColor
            tint.center=CGPoint(x:sv.frame.minX+sv.frame.width*saturation,y:sv.frame.maxY-sv.frame.height*value)
            tint.backgroundColor=UIColor(rgb:rgb)
        }else if let i=Self.pixels.firstIndex(of:rgb) {
            let w=bounds.width/12,h=bounds.height/10
            cursor.frame=CGRect(x:CGFloat(i%12)*w,y:CGFloat(i/12)*h,width:w,height:h)
            cursor.layer.cornerRadius=3
            cursor.backgroundColor=UIColor(rgb:rgb)
            cursor.isHidden=false
        }
    }
    private func trackPoint(_ p:CGPoint) {
        guard bounds.width>0,bounds.height>0 else {return}
        if wheel {
            if settingHue {
                let x=p.x-bounds.midX,y=bounds.midY-p.y
                if hypot(x,y)<1 {return}
                let h=atan2(y,x)/(2*CGFloat.pi)
                hue=h<0 ? h+1:h
            }else{
                saturation=max(0,min(1,(p.x-sv.frame.minX)/sv.frame.width))
                value=max(0,min(1,(sv.frame.maxY-p.y)/sv.frame.height))
            }
            rgb=UIColor(hue:hue,saturation:saturation,brightness:value,alpha:1).inkComponents?.rgb ?? 0
        }else {
            let x=max(0,min(11,Int(floor(12*p.x/bounds.width))))
            let y=max(0,min(9,Int(floor(10*p.y/bounds.height))))
            rgb=Self.pixels[y*12+x]
        }
        updateHandles()
        sendActions(for:.valueChanged)
    }
    override func beginTracking(_ touch:UITouch,with event:UIEvent?)->Bool {
        let p=touch.location(in:self)
        if wheel {
            let distance=hypot(p.x-bounds.midX,p.y-bounds.midY)
            settingHue=distance>=0.34*ring.bounds.width && distance<=0.55*ring.bounds.width
            if !settingHue && !sv.frame.insetBy(dx:-12,dy:-12).contains(p){return false}
        }
        before=rgb;previousHue=hue
        trackPoint(p)
        return true
    }
    override func continueTracking(_ touch:UITouch,with event:UIEvent?)->Bool {
        trackPoint(touch.location(in:self))
        return true
    }
    override func endTracking(_ touch:UITouch?,with event:UIEvent?) {
        if let touch {trackPoint(touch.location(in:self))}
        sendActions(for:.primaryActionTriggered)
    }
    override func cancelTracking(with event:UIEvent?){
        super.cancelTracking(with:event)
        hue=previousHue;rgb=before
        sendActions(for:.valueChanged)
        DispatchQueue.main.async { [weak self] in
            guard let self else {return}
            self.display(self.rgb)
        }
    }
    private func accessibleMove(_ delta:Int){
        var i=Self.pixels.firstIndex(of:rgb) ?? 0
        i=(i+Self.pixels.count+delta)%Self.pixels.count
        display(Self.pixels[i]);sendActions(for:.primaryActionTriggered)
    }
    override func accessibilityIncrement(){accessibleMove(1)}
    override func accessibilityDecrement(){accessibleMove(-1)}
}

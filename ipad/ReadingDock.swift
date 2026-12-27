import UIKit

/// The paper and its PencilKit views never leave the board. A single instance
/// of the library web view renders the same guide and exercise components.
final class ReadingDock:UIView {
    weak var owner:BoardController?
    let container=UIView()
    let host=UIView()
    private let handle=UIView()
    private let edge=UIView()
    private let scope=UISegmentedControl(items:["전체","오답","헷갈림"])
    private let previous=uiButton("","chevron.left",label:"이전 해설")
    private let forward=uiButton("","chevron.right",label:"다음 해설")
    private let cancel=uiButton("","xmark",label:"해설 닫기")
    private let number=uiButton("1번",nil,label:"해설 문항 선택",size:16)
    private let mine=uiLabel(13,.medium,PaperStyle.dim)
    private let status=uiLabel(13,.regular,PaperStyle.dim)
    private let retry=uiButton("다시 열기")
    private let divider=UIView()
    private let loading=UIActivityIndicatorView(style:.medium)
    private var serial=0
    private var beginFraction:CGFloat=0
    private var horizontal=true
    private var heightShare:CGFloat=0.41
    private var widthShare:CGFloat=0.405
    private var avail:CGFloat=1
    private(set) var group=0
    private(set) var current=0
    private var choices=[Int]()
    private var closedFilter:(session:UUID,hash:String,scope:String,graded:Bool,number:Int,group:Int)?
    private(set) var guide=false
    private(set) var ready=false
    private var picked:Int {scope.selectedSegmentIndex}
    var shown:Bool { !isHidden }
    override init(frame:CGRect){
        super.init(frame:frame)
        backgroundColor = .white
        isHidden=true
        clipsToBounds=true
        handle.backgroundColor=UIColor(rgb:0xc8c9cd);handle.layer.cornerRadius=2
        divider.backgroundColor=PaperStyle.line
        edge.backgroundColor=PaperStyle.line
        scope.selectedSegmentIndex=0
        scope.backgroundColor=PaperStyle.soft
        scope.setTitleTextAttributes([.font:UIFont.systemFont(ofSize:13,weight:.medium)],for:.normal)
        scope.addTarget(self,action:#selector(filterChanged),for:.valueChanged)
        number.titleLabel?.font = .monospacedDigitSystemFont(ofSize:15,weight:.semibold)
        number.showsMenuAsPrimaryAction=true
        number.accessibilityIdentifier="review-number"
        previous.accessibilityIdentifier="review-previous"
        forward.accessibilityIdentifier="review-next"
        cancel.accessibilityIdentifier="review-close"
        status.textAlignment = .center;status.numberOfLines=4
        mine.textAlignment = .center
        mine.adjustsFontSizeToFitWidth=true;mine.minimumScaleFactor=0.8
        previous.addAction(UIAction{[weak self] _ in self?.advance(-1)},for:.touchUpInside)
        forward.addAction(UIAction{[weak self] _ in self?.advance(1)},for:.touchUpInside)
        cancel.addAction(UIAction{[weak self] _ in self?.owner?.hideReading()},for:.touchUpInside)
        retry.addAction(UIAction{[weak self] _ in self?.render()},for:.touchUpInside)
        for item in [previous,number,forward,scope,cancel,mine,loading,status,retry,edge,divider,container,handle] as [UIView]{addSubview(item)}
        let grab=UIPanGestureRecognizer(target:self,action:#selector(resize(_:)))
        host.addGestureRecognizer(grab)
        addSubview(host)
        host.isAccessibilityElement=true;host.accessibilityLabel="해설 크기 조절"
        host.accessibilityTraits=[.adjustable]
        host.accessibilityCustomActions=[
            UIAccessibilityCustomAction(name:"해설 크게"){[weak self] _ in self?.adjust(0.09);return true},
            UIAccessibilityCustomAction(name:"해설 작게"){[weak self] _ in self?.adjust(-0.09);return true}]
        container.clipsToBounds=true
    }
    required init?(coder:NSCoder){fatalError()}
    func frameFor(_ room:CGRect)->CGRect {
        horizontal=room.width>room.height && room.width>=750
        avail=horizontal ? room.width:room.height
        if guide {return room}
        if horizontal{
            let width=max(340,min(room.width-338,round(room.width*widthShare)))
            return CGRect(x:room.maxX-width,y:room.minY,width:width,height:room.height)
        }
        let height=min(room.height-60,max(min(240,room.height*0.46),round(room.height*heightShare)))
        return CGRect(x:room.minX,y:room.maxY-height,width:room.width,height:height)
    }
    private func adjust(_ delta:CGFloat){
        apply((horizontal ? widthShare:heightShare)+delta)
    }
    private func apply(_ fraction:CGFloat){
        if horizontal {widthShare=min(0.66,max(0.31,fraction))}
        else {heightShare=min(0.79,max(0.26,fraction))}
        owner?.view.setNeedsLayout()
        owner?.view.layoutIfNeeded()
    }
    @objc private func resize(_ gesture:UIPanGestureRecognizer){
        guard !guide,let owner,!owner.penActive,!owner.pinching,!owner.busy else {return}
        let delta=gesture.translation(in:owner.view),speed=gesture.velocity(in:owner.view)
        let v=horizontal ? speed.x:speed.y
        let fraction=beginFraction-(horizontal ? delta.x:delta.y)/max(1,avail)
        switch gesture.state {
        case .began:beginFraction=(horizontal ? bounds.width:bounds.height)/max(1,avail)
        case .changed:apply(fraction)
        case .ended:
            if fraction<0.21 || (v>830 && fraction<0.37) {
                apply(beginFraction);owner.hideReading()
            } else {owner.sharpenSoon()}
        default:break
        }
    }
    override func layoutSubviews(){
        super.layoutSubviews()
        let w=bounds.width,h=bounds.height
        guard w>0,h>0 else {return}
        let left:CGFloat=horizontal ? 10:0,top:CGFloat=horizontal ? 3:14
        edge.frame=horizontal ? CGRect(x:0,y:0,width:0.65,height:h):CGRect(x:0,y:0,width:w,height:0.65)
        host.frame=horizontal ? CGRect(x:0,y:h*0.5-52,width:25,height:104):CGRect(x:0,y:0,width:w,height:16)
        handle.frame=horizontal ? CGRect(x:3,y:h*0.5-21,width:4,height:42):CGRect(x:w*0.5-23,y:6,width:46,height:4)
        let compact=w-left<466
        previous.frame=CGRect(x:left,y:top,width:40,height:42)
        number.frame=CGRect(x:left+40,y:top,width:64,height:42)
        forward.frame=CGRect(x:left+104,y:top,width:40,height:42)
        cancel.frame=CGRect(x:w-44,y:top,width:42,height:42)
        if compact {
            mine.frame=CGRect(x:left+145,y:top,width:max(1,w-left-190),height:42)
            scope.frame=CGRect(x:left+12,y:top+43,width:w-left-24,height:33)
        } else {
            scope.frame=CGRect(x:left+149,y:top+4,width:min(229,w-left-305),height:34)
            mine.frame=CGRect(x:scope.frame.maxX+4,y:top,width:w-scope.frame.maxX-49,height:42)
        }
        let y=top+(compact ? 84:46)
        divider.frame=CGRect(x:left,y:y-0.5,width:w-left,height:0.5)
        loading.center=CGPoint(x:w/2,y:(h+y)/2)
        status.frame=CGRect(x:20,y:loading.center.y-50,width:w-40,height:58)
        retry.frame=CGRect(x:w/2-60,y:loading.center.y+14,width:120,height:42)
        for item in [previous,number,forward,scope,cancel,mine,edge,divider,host,handle] as [UIView] {item.isHidden=guide}
        container.frame=guide ? bounds:CGRect(x:left,y:y,width:w-left,height:max(1,h-y))
    }
    func setGuide(_ value:Bool){
        guard shown,guide != value else {return}
        guide=value
        setNeedsLayout()
        owner?.view.setNeedsLayout()
        owner?.view.layoutIfNeeded()
    }
    private func ids(_ group:Int,_ s:Paper)->[Int]{
        guard group>0 else {return Array(1...s.count)}
        if group==1 && (!s.graded || s.recordedWrong<=0) {return []}
        return (1...s.count).filter{group==1 ? s[$0].wrong:s[$0].doubt}
    }
    @objc private func filterChanged(){
        guard let owner,let s=owner.paper,!owner.penActive,!owner.busy else {scope.selectedSegmentIndex=group;return}
        let items=ids(picked,s)
        guard let n=items.first else {scope.selectedSegmentIndex=group;return}
        group=picked
        owner.reviewNumber(items.contains(current) ? current:n)
    }
    func configure(_ n:Int,filter:Int?=nil){
        guard let owner,let s=owner.paper else {return}
        // Consume a closed filter once. Never redirect a tap to the old number.
        if let filter {group=filter}
        else if let last=closedFilter,last.session==owner.inkSession,last.hash==s.hash,
                last.scope==s.scope,last.graded==s.graded,last.number==n {group=last.group}
        closedFilter=nil
        choices=ids(group,s)
        if !choices.contains(n){group=0;choices=ids(0,s)}
        current=n
        let at=choices.firstIndex(of:n) ?? 0
        previous.isEnabled=at>0;forward.isEnabled=at+1<choices.count
        scope.selectedSegmentIndex=group
        scope.setEnabled(s.graded && s.recordedWrong>0,forSegmentAt:1)
        scope.setEnabled(s.flagged>0,forSegmentAt:2)
        number.setTitle("\(n)번 ⌄",for:.normal)
        number.accessibilityValue="\(n)번, \(at+1) / \(choices.count)"
        let nearby=choices.count>200 ? Array(choices[max(0,at-90)..<min(choices.count,at+91)]):choices
        number.menu=UIMenu(children:nearby.map{ k in
            UIAction(title:"\(k)번",state:k==n ? .on:.off){[weak self] _ in self?.owner?.reviewNumber(k)}
        })
        let m=s[n],digits=["–","①","②","③","④","⑤"]
        let keys=m.keys.map{digits[$0]}.joined()
        let chosen=m.choice>0 ? "내 답 "+digits[m.choice]:s.graded && m.omitted==true ? "미응답":""
        mine.text=keys.isEmpty ? chosen : [chosen,"정답 "+keys].filter{!$0.isEmpty}.joined(separator:"   ")
        mine.textColor=m.wrong ? UIColor(rgb:0xb03936):PaperStyle.dim
    }
    func advance(_ by:Int){
        guard let index=choices.firstIndex(of:current),choices.indices.contains(index+by) else {return}
        owner?.reviewNumber(choices[index+by])
    }
    func render(){
        guard let owner,let s=owner.paper,current>0,current<=s.count else {return}
        let n=current
        serial+=1
        let key=serial
        ready=false
        loading.startAnimating()
        container.isHidden=true;status.isHidden=true;retry.isHidden=true
        Task { [weak self,weak owner] in
            guard let self,let owner,self.shown,self.serial==key else {return}
            do {
                let result=try await owner.connection.invoke("review",["scope":s.scope,"n":n])
                guard self.shown,self.serial==key else {return}
                guard result=="ok" else {throw StudyError("해설을 다시 열어 주세요.")}
                owner.questionClock.explained(n)
                owner.queueClock()
                self.loading.stopAnimating()
                self.container.isHidden=false
                self.ready=true
                self.container.alpha=0
                UIView.animate(withDuration:PaperStyle.speed*0.67,delay:0,options:[.allowUserInteraction,.beginFromCurrentState]){
                    self.container.alpha=1
                }
            } catch {
                guard self.shown,self.serial==key else {return}
                self.loading.stopAnimating()
                self.status.text=owner.reason(error)
                self.status.isHidden=false;self.retry.isHidden=false
            }
        }
    }
    func end(){
        serial+=1
        if group>0,let owner,let s=owner.paper {
            closedFilter=(owner.inkSession,s.hash,s.scope,s.graded,current,group)
        }
        guide=false;ready=false;current=0;group=0
        loading.stopAnimating()
        isHidden=true
    }
}

extension BoardController {
    func openReading(_ requested:Int?=nil) {
        guard let s=paper,!busy,!penActive,!disconnected,!dock.guide else {return}
        lasso.clear()
        let initial=requested ?? (s.topic ? s.position+1:activeN)
        guard (1...s.count).contains(initial) else {return}
        if dock.shown {reviewNumber(initial);return}
        questionClock.pause()
        if s.topic && initial != s.position+1 {
            load("page",index:initial-1,readAfter:true,filterAfter:requested==nil)
            return
        }
        wheel?.hide(animated:false)
        let picture=stage.snapshotView(afterScreenUpdates:false)
        if let picture {picture.frame=stage.frame;view.insertSubview(picture,aboveSubview:stage)}
        panelVisible=false
        dock.isHidden=false
        let n=initial
        dock.configure(n)
        view.setNeedsLayout();view.layoutIfNeeded()
        mountReader?(dock.container)
        dock.alpha=0
        dock.transform=readingShift
        UIView.animate(withDuration:PaperStyle.speed,delay:0,options:[.beginFromCurrentState,.allowUserInteraction,.curveEaseOut],animations:{
            self.dock.alpha=1;self.dock.transform = .identity;picture?.alpha=0
        },completion:{_ in picture?.removeFromSuperview()})
        if !s.topic {jump(n,animated:false)}
        dock.render();bar.refresh()
    }
    private var readingShift:CGAffineTransform {
        dock.frame.minY>stage.frame.minY+30 ? CGAffineTransform(translationX:0,y:22):CGAffineTransform(translationX:22,y:0)
    }
    func reviewNumber(_ n:Int){
        guard let s=paper,dock.shown,!busy,!penActive,!dock.guide,(1...s.count).contains(n) else {return}
        if s.topic && n != s.position+1 {load("page",index:n-1);return}
        let same=dock.current==n
        dock.configure(n)
        jump(n)
        if !same || !dock.ready {dock.render()}
    }
    func hideReading(animated:Bool=true){
        guard dock.shown else {return}
        let capture=animated ? dock.snapshotView(afterScreenUpdates:false):nil
        if let capture {
            capture.frame=dock.frame
            capture.isUserInteractionEnabled=false
            view.insertSubview(capture,aboveSubview:dock)
            let shift=readingShift
            UIView.animate(withDuration:PaperStyle.speed*0.82,delay:0,options:[.beginFromCurrentState,.curveEaseOut],animations:{
                capture.alpha=0;capture.transform=shift
            },completion:{_ in capture.removeFromSuperview()})
        }
        dock.end()
        resumeClock()
        mountReader?(nil)
        if !disconnected,let scope=paper?.scope {
            Task { [weak self] in
                guard let self,!self.dock.shown,self.paper?.scope==scope else {return}
                _ = try? await self.connection.invoke("review-close",["scope":scope])
            }
        }
        view.setNeedsLayout();view.layoutIfNeeded()
        bar.refresh()
        becomeFirstResponder()
    }
}

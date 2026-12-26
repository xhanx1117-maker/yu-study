import UIKit

// Independent of QuestionClock. Exam time continues when the app leaves
// the foreground. The deadline stays on this device, scoped to one attempt.
struct ExamWindow: Codable {
    private var start:TimeInterval
    let minutes:Int
    private var accumulated:TimeInterval=0
    private(set) var paused=false
    var ended=false
    init(minutes:Int,now:TimeInterval=Date.timeIntervalSinceReferenceDate){
        start=now;self.minutes=minutes
    }
    private func elapsed(_ now:TimeInterval)->Double{
        let duration=Double(minutes)*60
        guard !ended,start.isFinite,accumulated.isFinite,now.isFinite,paused || now>=start-1 else {return duration}
        return min(duration,max(0,accumulated)+(paused ? 0:max(0,now-start)))
    }
    func left(at now:TimeInterval=Date.timeIntervalSinceReferenceDate)->Int{
        guard (1...999).contains(minutes) else {return 0}
        return Int(ceil(Double(minutes*60)-elapsed(now)))
    }
    mutating func toggle(at now:TimeInterval=Date.timeIntervalSinceReferenceDate){
        guard left(at:now)>0 else {return}
        accumulated=elapsed(now)
        start=now
        paused.toggle()
    }
    mutating func reset(at now:TimeInterval=Date.timeIntervalSinceReferenceDate){
        start=now
        accumulated=0
        ended=false
        paused=true
    }
    var waiting:Bool {paused && accumulated==0}
    func label(at now:TimeInterval=Date.timeIntervalSinceReferenceDate)->String {
        let v=left(at:now)
        return v==0 ? "시간 종료":String(format:"%02d:%02d",v/60,v%60)
    }
}

// A context menu can bring back the keyboard from the minutes alert while
// the menu is visible. Use a non-editable popover anchored to the clock.
private struct TimerChoice {
    let title:String
    let symbol:String
    let apply:(BoardController)->Void
}
private final class TimerChoicesController:UIViewController {
    private var buttons=[UIButton]()
    var choices=[TimerChoice]()
    var choose:((TimerChoice)->Void)?
    override func viewDidLoad(){
        super.viewDidLoad()
        overrideUserInterfaceStyle = .dark
        view.backgroundColor=InkChrome.raised
        view.accessibilityViewIsModal=true
        preferredContentSize=CGSize(width:210,height:CGFloat(choices.count)*44+12)
        for option in choices {
            let button=UIButton(type:.system)
            var style=UIButton.Configuration.plain()
            style.baseForegroundColor=InkChrome.label
            style.contentInsets=NSDirectionalEdgeInsets(top:0,leading:14,bottom:0,trailing:10)
            style.image=UIImage(systemName:option.symbol,withConfiguration:UIImage.SymbolConfiguration(pointSize:14,weight:.regular))
            style.imagePadding=14
            var title=AttributedString(option.title)
            title.font=UIFont.systemFont(ofSize:15,weight:.regular)
            style.attributedTitle=title
            button.configuration=style
            button.contentHorizontalAlignment = .leading
            button.accessibilityLabel=option.title
            button.isPointerInteractionEnabled=true
            button.addAction(UIAction { [weak self] _ in
                guard let self,let perform=self.choose,!self.isBeingDismissed else {return}
                self.choose=nil
                self.dismiss(animated:PaperStyle.speed>0){perform(option)}
            },for:.touchUpInside)
            buttons.append(button)
            view.addSubview(button)
        }
    }
    override func viewDidLayoutSubviews(){
        super.viewDidLayoutSubviews()
        let box=view.safeAreaLayoutGuide.layoutFrame
        for (i,b) in buttons.enumerated() {
            b.frame=CGRect(x:box.minX+6,y:box.minY+6+CGFloat(i)*44,width:max(0,box.width-12),height:44)
        }
    }
}

extension BoardController {
    var timeUp:Bool { exam?.left()==0 }
    var canStartExam:Bool {
        guard let s=paper,!s.locked,exam==nil else {return false}
        return true
    }
    private var deadlineKey:String? {
        guard let s=paper else {return nil}
        // A themed set can span many source documents. Its draft ID is common to all pages.
        if s.topic {return s.timerScope.map{"yu.timer120.set." + $0}}
        return "yu.exam120.\(s.scope).\(s.hash)"
    }
    private func persistExam(){
        guard let key=deadlineKey else {return}
        if let exam,let data=try? JSONEncoder().encode(exam) {UserDefaults.standard.set(data,forKey:key)}
        else {UserDefaults.standard.removeObject(forKey:key)}
    }
    func restoreExam(){
        stopExamTicks()
        exam=nil
        guard let key=deadlineKey,let data=UserDefaults.standard.data(forKey:key) else {return}
        guard paper?.locked==false else {UserDefaults.standard.removeObject(forKey:key);return}
        guard let saved=try? JSONDecoder().decode(ExamWindow.self,from:data),
              (1...999).contains(saved.minutes) else {UserDefaults.standard.removeObject(forKey:key);return}
        exam=saved
    }
    func stopExamTicks(){examTick?.cancel();examTick=nil}
    func tickExam(){
        stopExamTicks()
        guard let window=exam else {return}
        if window.left()==0 {
            if !window.ended {
                exam?.ended=true
                persistExam()
                if !busy {notify("설정한 시간이 끝났어요.")}
            }
            bar.refresh()
            return
        }
        bar.showExam(window)
        guard !window.paused,UIApplication.shared.applicationState == .active else {return}
        let task=DispatchWorkItem { [weak self] in self?.tickExam() }
        examTick=task
        DispatchQueue.main.asyncAfter(deadline:.now()+1,execute:task)
    }
    func beginExam(_ window:ExamWindow){
        guard canStartExam,canMark,(1...999).contains(window.minutes) else {return}
        exam=window
        persistExam()
        bar.refresh()
        tickExam()
    }
    private var timerChoices:[TimerChoice] {
        guard let window=exam else {return []}
        var options=[TimerChoice]()
        if !timeUp {
            let title=window.waiting ? "시작":window.paused ? "이어하기":"일시정지"
            options.append(TimerChoice(title:title,symbol:window.paused ? "play":"pause",apply:{ $0.switchExam() }))
        }
        options.append(TimerChoice(title:"초기화",symbol:"arrow.counterclockwise",apply:{ $0.confirmResetExam() }))
        options.append(TimerChoice(title:"타이머 종료",symbol:"stop",apply:{ $0.examSettings() }))
        return options
    }
    func showTimerControls(){
        guard let s=paper,!s.locked,!busy,!disconnected,!penActive,
              presentedViewController==nil,bar.countdown.window != nil else {return}
        guard exam != nil else {
            if canMark {examSettings()}
            return
        }
        let popup=TimerChoicesController()
        popup.choices=timerChoices
        popup.choose={ [weak self] item in
            guard let self,self.paper?.scope==s.scope,self.exam != nil,
                  !self.disconnected,self.presentedViewController==nil else {return}
            item.apply(self)
        }
        popup.modalPresentationStyle = .popover
        if let p=popup.popoverPresentationController {
            p.sourceView=bar.countdown
            p.sourceRect=bar.countdown.bounds
            p.backgroundColor=InkChrome.raised
            p.permittedArrowDirections = .up
            p.delegate=self
        }
        popup.loadViewIfNeeded()
        present(popup,animated:PaperStyle.speed>0)
    }
    func switchExam(reset:Bool=false){
        guard var window=exam,!busy,!penActive,!disconnected else {return}
        if reset {window.reset()}
        else {window.toggle()}
        exam=window
        persistExam()
        bar.refresh()
        tickExam()
    }
    private func confirmResetExam(){
        guard let window=exam,!busy,!penActive,presentedViewController==nil else {return}
        let a=UIAlertController(title:"타이머를 초기화할까요?",message:"\(window.minutes)분으로 돌아가요. 시작을 누르면 시간이 흘러요.",preferredStyle:.alert)
        a.addAction(UIAlertAction(title:"취소",style:.cancel))
        a.addAction(UIAlertAction(title:"초기화",style:.default){ [weak self] _ in self?.switchExam(reset:true) })
        present(a,animated:true)
    }
    func endExam(){
        guard exam != nil else {return}
        stopExamTicks()
        exam=nil
        persistExam()
        bar.refresh()
    }
    func examSettings(){
        guard let s=paper,!busy,!penActive,!s.locked,presentedViewController==nil else {return}
        if exam != nil {
            let a=UIAlertController(title:"타이머를 종료할까요?",message:"답안과 필기는 그대로 남아요.",preferredStyle:.alert)
            a.addAction(UIAlertAction(title:"취소",style:.cancel))
            a.addAction(UIAlertAction(title:"종료",style:.default){ [weak self] _ in self?.endExam() })
            present(a,animated:true)
            return
        }
        guard canStartExam else {return}
        questionClock.pause()
        let a=UIAlertController(title:"타이머",message:"시간을 분 단위로 입력해 주세요. 화면을 닫아도 시간은 흘러요.",preferredStyle:.alert)
        a.addTextField { tf in
            tf.keyboardType = .numberPad
            tf.text=String(min(s.count,999))
            tf.placeholder="1~999분"
            tf.accessibilityLabel="제한 시간(분)"
            tf.clearButtonMode = .whileEditing
        }
        // Give key handling back to the board, including when a subsequent
        // menu temporarily moves focus away from it on iPad.
        let finishEditing:()->Void = { [weak self,weak a] in
            a?.textFields?.first?.resignFirstResponder()
            guard let self,self.paper?.scope==s.scope else {return}
            self.resumeClock()
            self.becomeFirstResponder()
        }
        a.addAction(UIAlertAction(title:"취소",style:.cancel){ _ in finishEditing() })
        let start=UIAlertAction(title:"시작",style:.default){ [weak self,weak a] _ in
            finishEditing()
            guard let self,self.paper?.scope==s.scope else {return}
            guard let n=Int(a?.textFields?.first?.text ?? ""),(1...999).contains(n) else {
                self.notify("1~999분 범위에서 입력해 주세요.");return
            }
            self.beginExam(ExamWindow(minutes:n))
        }
        a.addAction(start);a.preferredAction=start
        present(a,animated:true)
    }
}

// Use one target for setup and controls. Keep digits fixed when pausing.
final class ExamTimeButton:UIButton {
    private let glyph=UIImageView()
    let digits=uiLabel(14,.semibold,InkChrome.label)
    private(set) var symbolName=""
    override init(frame:CGRect) {
        super.init(frame:frame)
        accessibilityIdentifier="exam-countdown"
        isAccessibilityElement=true
        isPointerInteractionEnabled=true
        glyph.contentMode = .scaleAspectFit
        glyph.tintColor=InkChrome.subtle
        digits.font = .monospacedDigitSystemFont(ofSize:14,weight:.semibold)
        digits.adjustsFontSizeToFitWidth=true
        digits.minimumScaleFactor=0.76
        digits.textAlignment = .center
        digits.isAccessibilityElement=false
        addSubview(glyph)
        addSubview(digits)
        show(nil)
    }
    required init?(coder:NSCoder){fatalError()}
    override var isHighlighted:Bool {
        didSet {glyph.alpha=isHighlighted ? 0.6:1;digits.alpha=glyph.alpha}
    }
    override func layoutSubviews(){
        super.layoutSubviews()
        if digits.isHidden {
            glyph.frame=CGRect(x:bounds.midX-8.5,y:bounds.midY-8.5,width:17,height:17)
            digits.frame = .zero
            return
        }
        let size:CGFloat=14,gap:CGFloat=4
        let width=min(ceil(digits.intrinsicContentSize.width)+1,max(0,bounds.width-size-gap))
        let x=floor((bounds.width-size-gap-width)/2)
        glyph.frame=CGRect(x:x,y:bounds.midY-size/2,width:size,height:size)
        digits.frame=CGRect(x:x+size+gap,y:0,width:width,height:bounds.height)
    }
    func show(_ window:ExamWindow?) {
        let idle=window == nil
        let symbol=window.map { $0.waiting ? "play.circle":$0.paused ? "pause.circle":"clock" } ?? "clock"
        let changed=digits.isHidden != idle
        if changed || symbolName != symbol {
            symbolName=symbol
            digits.isHidden=idle
            accessibilityLabel=idle ? "타이머 설정":"타이머"
            accessibilityHint=idle ? "시간을 분 단위로 설정해요.":"남은 시간을 누르면 타이머를 조작할 수 있어요."
            let config=UIImage.SymbolConfiguration(pointSize:idle ? 16:12,weight:.regular)
            glyph.image=UIImage(systemName:symbol,withConfiguration:config)
            setNeedsLayout()
        }
        guard let window else {
            digits.text=nil
            glyph.tintColor=InkChrome.label
            accessibilityValue=nil
            return
        }
        let now=Date.timeIntervalSinceReferenceDate
        let text=window.label(at:now),seconds=window.left(at:now)
        if digits.text != text {digits.text=text;setNeedsLayout()}
        let urgent=seconds<=60
        digits.textColor=urgent ? UIColor(rgb:0xffad86):InkChrome.label
        glyph.tintColor=urgent ? digits.textColor:InkChrome.subtle
        accessibilityValue=(window.waiting ? "시작 대기 · ":window.paused ? "일시정지 · ":"")+text
    }
}

extension BoardBar {
    func showExam(_ window:ExamWindow?){countdown.show(window)}
}

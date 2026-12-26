import UIKit

// Independent of QuestionClock. Exam time continues when the app leaves
// the foreground. The deadline stays on this device, scoped to one attempt.
struct ExamWindow: Codable {
    private var start:TimeInterval
    let minutes:Int
    private var accumulated:TimeInterval=0
    private(set) var paused=false
    var ended=false
    var partial=false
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
    func duration(at now:TimeInterval=Date.timeIntervalSinceReferenceDate)->Int{
        max(1,Int(ceil(elapsed(now)/60)))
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
        partial=true
    }
    var waiting:Bool {paused && accumulated==0}
    func label(at now:TimeInterval=Date.timeIntervalSinceReferenceDate)->String {
        let v=left(at:now)
        return v==0 ? "시간 종료":String(format:"%02d:%02d",v/60,v%60)
    }
}

extension BoardController {
    var timeUp:Bool { exam?.left()==0 }
    var examFrozen:Bool {timeUp || exam?.paused==true}
    var canStartExam:Bool {
        guard let s=paper,!s.topic,!s.locked,!s.single,s.count>1,
              !dock.shown,exam==nil else {return false}
        return true
    }
    private var deadlineKey:String? {
        guard let s=paper,!s.topic else {return nil}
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
        guard paper?.locked==false,let saved=try? JSONDecoder().decode(ExamWindow.self,from:data),
              (1...999).contains(saved.minutes) else {UserDefaults.standard.removeObject(forKey:key);return}
        exam=saved
    }
    func stopExamTicks(){examTick?.cancel();examTick=nil}
    func tickExam(){
        stopExamTicks()
        guard let window=exam else {return}
        if window.left()==0 {
            if !window.ended {
                questionClock.pause()
                exam?.ended=true
                persistExam()
                queueClock()
                if !busy {notify("시간 종료 · 답안 확인 후 채점해 주세요.")}
            }
            applyPen()
            refresh()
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
        if let s=paper,!s.marks.isEmpty || questionClock.hasAnswerHelp {exam?.partial=true}
        persistExam()
        refresh()
        tickExam()
        resumeClock()
    }
    func examMenu()->UIMenu {
        guard let window=exam else {return UIMenu(children:[])}
        var actions=[UIMenuElement]()
        if !timeUp {
            let title=window.waiting ? "시작":window.paused ? "이어하기":"일시정지"
            actions.append(UIAction(title:title,image:UIImage(systemName:window.paused ? "play":"pause")){ [weak self] _ in self?.switchExam() })
        }
        actions.append(UIAction(title:"초기화",image:UIImage(systemName:"arrow.counterclockwise")){ [weak self] _ in self?.confirmResetExam() })
        actions.append(UIAction(title:"타이머 종료",image:UIImage(systemName:"stop")){ [weak self] _ in self?.examSettings() })
        return UIMenu(children:actions)
    }
    func switchExam(reset:Bool=false){
        guard var window=exam,!busy,!penActive,!disconnected else {return}
        if reset {window.reset()}
        else {window.toggle()}
        exam=window
        if examFrozen {questionClock.pause();queueClock()}
        persistExam()
        applyPen()
        refresh()
        tickExam()
        resumeClock()
    }
    private func confirmResetExam(){
        guard let window=exam,!busy,!penActive,presentedViewController==nil else {return}
        let a=UIAlertController(title:"타이머를 초기화할까요?",message:"답안과 필기를 유지하고 \(window.minutes)분으로 돌아가요. 다시 시작할 때까지 멈춰 있어요.",preferredStyle:.alert)
        a.addAction(UIAlertAction(title:"취소",style:.cancel))
        a.addAction(UIAlertAction(title:"초기화",style:.default){ [weak self] _ in self?.switchExam(reset:true) })
        present(a,animated:true)
    }
    func endExam(){
        guard exam != nil else {return}
        stopExamTicks()
        exam=nil
        persistExam()
        applyPen()
        refresh()
        resumeClock()
    }
    func examSettings(){
        guard let s=paper,!busy,!penActive,!s.topic,!s.locked,presentedViewController==nil else {return}
        if exam != nil {
            let a=UIAlertController(title:"타이머를 종료할까요?",message:"답안과 필기는 그대로 유지돼요. 시간제한을 해제하면 실전 기록에서 빠져요.",preferredStyle:.alert)
            a.addAction(UIAlertAction(title:"취소",style:.cancel))
            a.addAction(UIAlertAction(title:"종료하고 일반 풀이로",style:.default){ [weak self] _ in self?.endExam() })
            present(a,animated:true)
            return
        }
        guard canStartExam else {return}
        questionClock.pause()
        let note=s.marks.isEmpty && !questionClock.hasAnswerHelp ? "":" 이미 푼 회차는 일반 풀이로 기록돼요."
        let a=UIAlertController(title:"실전 타이머",message:"남은 시간을 누르면 일시정지할 수 있어요. 화면을 닫아도 시간이 흐르고, 해설은 채점 후 열려요."+note,preferredStyle:.alert)
        a.addTextField { tf in
            tf.keyboardType = .numberPad
            tf.text=String(s.count)
            tf.placeholder="1~999분"
            tf.accessibilityLabel="제한 시간(분)"
            tf.clearButtonMode = .whileEditing
        }
        a.addAction(UIAlertAction(title:"취소",style:.cancel){ [weak self] _ in self?.resumeClock() })
        let start=UIAlertAction(title:"시작",style:.default){ [weak self,weak a] _ in
            guard let self,self.paper?.scope==s.scope else {return}
            self.resumeClock()
            guard let n=Int(a?.textFields?.first?.text ?? ""),(1...999).contains(n) else {
                self.notify("1~999분 범위에서 입력해 주세요.");return
            }
            self.beginExam(ExamWindow(minutes:n))
        }
        a.addAction(start);a.preferredAction=start
        present(a,animated:true)
    }
    func submitExam(){
        guard let s=paper,exam != nil,presentedViewController==nil else {return}
        let blanks=s.count-s.picked
        let a=UIAlertController(title:timeUp ? "시간이 끝났어요":"지금 제출할까요?",
            message:blanks>0 ? "미응답 \(blanks)문항은 오답으로 채점돼요.":"\(s.picked)문항을 모두 표시했어요.",preferredStyle:.alert)
        a.addAction(UIAlertAction(title:"돌아가기",style:.cancel))
        a.addAction(UIAlertAction(title:"제출하고 채점",style:.default){ [weak self] _ in self?.grade() })
        present(a,animated:true)
    }
}

extension BoardBar {
    func showExam(_ window:ExamWindow){
        let label=window.label()
        if countdown.title(for:.normal) != label {countdown.setTitle(label,for:.normal)}
        countdown.setTitleColor(window.left()<=60 ? UIColor(rgb:0xffad86):InkChrome.label,for:.normal)
        countdown.accessibilityValue=(window.paused ? "일시정지 · ":"")+label
    }
}

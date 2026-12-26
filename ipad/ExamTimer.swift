import UIKit

// Independent of QuestionClock. Exam time continues when the app leaves
// the foreground. The deadline stays on this device, scoped to one attempt.
struct ExamWindow: Codable {
    let start:TimeInterval
    let minutes:Int
    var ended=false
    init(minutes:Int,now:TimeInterval=Date.timeIntervalSinceReferenceDate){
        start=now;self.minutes=minutes
    }
    func left(at now:TimeInterval=Date.timeIntervalSinceReferenceDate)->Int{
        guard !ended,(1...999).contains(minutes),start.isFinite,now>=start-1 else {return 0}
        return Int(max(0,min(Double(minutes*60),ceil(start+Double(minutes*60)-now))))
    }
    func duration(at now:TimeInterval=Date.timeIntervalSinceReferenceDate)->Int{
        max(1,minutes-left(at:now)/60)
    }
    func label(at now:TimeInterval=Date.timeIntervalSinceReferenceDate)->String {
        let v=left(at:now)
        return v==0 ? "시간 종료":String(format:"%02d:%02d",v/60,v%60)
    }
}

extension BoardController {
    var timeUp:Bool { exam?.left()==0 }
    var canStartExam:Bool {
        guard let s=paper,!s.topic,!s.locked,!s.single,s.count>1,s.marks.isEmpty,
              !dock.shown,!questionClock.hasAnswerHelp,exam==nil else {return false}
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
        guard UIApplication.shared.applicationState == .active else {return}
        let task=DispatchWorkItem { [weak self] in self?.tickExam() }
        examTick=task
        DispatchQueue.main.asyncAfter(deadline:.now()+1,execute:task)
    }
    func beginExam(_ window:ExamWindow){
        guard canStartExam,canMark,(1...999).contains(window.minutes) else {return}
        exam=window
        persistExam()
        refresh()
        tickExam()
        resumeClock()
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
            let a=UIAlertController(title:"일반 풀이로 바꿀까요?",message:"답안과 필기는 그대로 유지돼요. 시간제한을 해제하면 실전 기록에서 빠져요.",preferredStyle:.alert)
            a.addAction(UIAlertAction(title:"취소",style:.cancel))
            a.addAction(UIAlertAction(title:"일반 풀이로 전환",style:.default){ [weak self] _ in self?.endExam() })
            present(a,animated:true)
            return
        }
        guard canStartExam else {notify("답을 표시하거나 해설을 보기 전에 시작해 주세요.");return}
        questionClock.pause()
        let a=UIAlertController(title:"실전 타이머",message:"분 단위로 설정해 주세요. 화면을 닫아도 시간이 흐르고, 시간이 끝나면 입력이 잠겨요. 해설은 채점 후 열려요.",preferredStyle:.alert)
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
        let short=bounds.width<430
        let status=owner?.connection.failure != nil
        if short || status {
            name.text=label
        }else{
            name.text=owner?.paper?.title
            detail.text="실전  ·  "+label
            detail.textColor=window.left()<=60 ? UIColor(rgb:0xffad86):InkChrome.subtle
        }
        detail.isHidden=short && !status
        finish.accessibilityValue=label
    }
}

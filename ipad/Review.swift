import UIKit
import PencilKit

extension BoardController {
    func offerRound(){
        guard let s=paper,!s.topic,s.locked,presentedViewController==nil else {return}
        let a=UIAlertController(title:s.graded ? "채점이 끝난 회차예요":"종이 채점 기록이 있어요",
            message:"기존 답안과 필기는 그대로 두고 새 회차로 풀 수 있어요.",preferredStyle:.alert)
        let review=UIAlertAction(title:"기존 기록 보기",style:.default)
        a.addAction(review)
        let next=UIAlertAction(title:"새 회차로 풀기",style:.default){ [weak self] _ in self?.load("fresh") }
        a.addAction(next);a.preferredAction=review
        present(a,animated:PaperStyle.speed>0)
    }
    func askNew(){
        guard !busy,!penActive else {return}
        let a=UIAlertController(title:"새 회차로 풀까요?",message:"이전 점수와 필기는 해당 회차에서 다시 볼 수 있어요.",preferredStyle:.alert)
        a.addAction(UIAlertAction(title:"취소",style:.cancel))
        a.addAction(UIAlertAction(title:"새 회차",style:.default){[weak self] _ in self?.load("fresh")})
        present(a,animated:true)
    }
    func finish(){
        guard !busy,!penActive,let s=paper else {return}
        if dock.shown {hideReading();if s.graded {return}}
        if s.graded {openReading();return}
        if s.locked {askNew();return}
        if explainUnresolvedSave() {return}
        guard s.picked>0 else {
            notify("아직 표시한 답이 없어요.")
            if let n=s.firstMissing {jump(n,fold:true)}
            return
        }
        if let n=s.firstMissing {
            guard presentedViewController==nil else {return}
            let session=inkSession,scope=s.scope,marks=s.marks
            questionClock.pause()
            let alert=UIAlertController(title:"미응답 \(s.count-s.picked)문항",message:"지금 채점하면 빈 답은 오답으로 기록돼요.",preferredStyle:.alert)
            let resume=UIAlertAction(title:"\(n)번부터 이어 풀기",style:.default){[weak self] _ in
                guard let self,self.inkSession==session,self.paper?.scope==scope else {return}
                self.resumeClock();self.jump(n,fold:true)
            }
            alert.addAction(resume);alert.preferredAction=resume
            alert.addAction(UIAlertAction(title:"그대로 채점",style:.default){[weak self] _ in
                guard let self,self.inkSession==session,self.paper?.scope==scope else {return}
                self.resumeClock()
                guard !self.explainUnresolvedSave() else {return}
                guard self.paper?.marks==marks else {self.notify("답안이 바뀌었어요. 다시 확인해 주세요.");return}
                self.grade()
            })
            alert.addAction(UIAlertAction(title:"취소",style:.cancel){[weak self] _ in
                guard let self,self.inkSession==session,self.paper?.scope==scope else {return}
                self.resumeClock()
            })
            present(alert,animated:true)
            return
        }
        grade()
    }
    func grade(_ confirmed:[String:[Int]]=[:]){
        guard !busy,!penActive,let s=paper,!s.locked else {return}
        let session=inkSession
        setBusy(true,"답안과 필기 저장 확인 중")
        acting=Task { [weak self] in
            guard let self else {return}
            do {
                try await flush(s.scope)
                try requireSettledInk(session,scope:s.scope)
                block.update("정답표 대조 중",canCancel:false)
                let answers=(1...s.count).map{s[$0].choice}
                let response=try await connection.invoke("grade",["scope":s.scope,"answers":answers,"confirmations":confirmed,"minutes":s.minutes])
                let outcome=try JSONDecoder().decode(Grading.self,from:Data(response.utf8))
                setBusy(false)
                if let check=outcome.pending,!check.isEmpty {
                    questionClock.pause()
                    let modal=ManualKeysView(check,sizes:s.sizes)
                    modal.apply={ [weak self] values in self?.grade(values) }
                    present(modal,animated:true);return
                }
                guard let wrong=outcome.wrong,let marks=outcome.marks,marks.count==s.count else {
                    throw StudyError("채점 상태를 서재에서 다시 확인해 주세요.")
                }
                questionClock=QuestionClock()
                paper?.marks=marks;paper?.graded=true;paper?.locked=true
                endExam()
                paper?.canUngrade = !s.topic
                paper?.manual=outcome.manual ?? []
                paper?.recordedWrong=wrong.count
                recentEdits.removeAll();futureEdits.removeAll()
                showResults=true
                refresh(full:true)
                if let n=wrong.first {jump(n,fold:true)}
                let score=Int((Double(s.count-wrong.count)/Double(s.count)*100).rounded())
                let blanks=marks.values.filter{$0.omitted==true}.count
                let detail=(blanks>0 ? "  ·  미응답 \(blanks)":"")+(confirmed.isEmpty ? "":" · 직접 확인 \(confirmed.count)")
                notify("\(score)점  ·  정답 \(s.count-wrong.count)  ·  오답 \(wrong.count-blanks)"+detail)
            } catch {
                setBusy(false)
                showError(error)
            }
        }
    }
    func close(_ action:String="close"){
        guard !busy,!penActive else {return}
        if disconnected {preserveAndExit();return}
        if dock.shown {hideReading(animated:false)}
        guard let s=paper else {exit(action);return}
        let session=inkSession
        remember()
        setBusy(true,"기록 저장 중")
        acting=Task { [weak self] in
            guard let self else {return}
            do {
                try await flush(s.scope)
                try requireSettledInk(session,scope:s.scope)
                exit(action)
            }catch{
                setBusy(false)
                showError(error)
            }
        }
    }
    func exit(_ action:String,discardScope:String?=nil){
        guard let onExit else {return}
        let animate=entry == .visible && PaperStyle.speed>0
        // On a failed opening, dismiss the board and its alert together.
        let presenter=entry == .failed ? presentingViewController:nil
        entry = .leaving
        block.update(nil,canCancel:false)
        if dock.shown {hideReading(animated:false)}
        self.onExit=nil
        stopExamTicks()
        sharpWork?.cancel()
        toastWork?.cancel()
        connection.changed=nil
        if let owner=safeSave?.owner {finishBackground(owner)}
        (presenter ?? self).dismiss(animated:animate) {onExit(action,discardScope)}
    }
    @objc func hostLost(){
        let queued=connection.pending || !encoding.isEmpty || hasPendingInk
        disconnected=true
        acting?.cancel()
        for t in encoding.values { t.cancel() }
        encoding.removeAll()
        setBusy(false)
        if !queued && !penActive {exit("close");return}
        if let presented=presentedViewController {presented.dismiss(animated:false){[weak self] in self?.preserveAndExit()}}
        else {preserveAndExit()}
    }
    func preserveAndExit(){
        let a=UIAlertController(title:"서재 연결이 끊겼어요",message:"서재에는 마지막 저장까지 남아요. PDF는 표시된 내용만 담고, 복구 JSON은 앱에서 가져올 수 없어요.",preferredStyle:.alert)
        a.addAction(UIAlertAction(title:"화면 유지",style:.cancel))
        a.addAction(UIAlertAction(title:"필기 PDF 저장",style:.default){[weak self] _ in self?.exportPDF()})
        a.addAction(UIAlertAction(title:"복구용 데이터 보관",style:.default){[weak self] _ in self?.shareRecovery()})
        a.addAction(UIAlertAction(title:"서재 다시 열기",style:.destructive){[weak self] _ in self?.exit("close")})
        present(a,animated:true)
    }
    func shareRecovery(){
        guard !busy,!penActive,let s=paper,let geometry else {return}
        for tile in tiles where tile.live {tile.capture()}
        let protected=protectedInkPages
        guard protected.isSubset(of:Set(s.pages.map(\.page))) else {
            notify("보호된 쪽의 원본을 확인하지 못해 복구 파일을 만들지 않았어요. 화면을 유지해 주세요.")
            return
        }
        let snapshots=drawings.keys.sorted().filter{!protected.contains($0)}
            .map{($0,sheetInk($0),geometry.pages[$0])}
        let name="Yu-study-pen-"+UUID().uuidString.prefix(8)+".json"
        do {
            let url=try OutgoingFile.destination(String(name))
            let source=s
            setBusy(true,"보관 파일 준비 중")
            Task { [weak self] in
                do {
                    try await Task.detached(priority:.userInitiated){
                        var copy=source
                        copy.pages=try InkCodec.recoveryPages(source.pages,keeping:protected,snapshots:snapshots)
                        try JSONEncoder().encode(copy).write(to:url,options:[.atomic,.completeFileProtection])
                    }.value
                    guard let self else {return}
                    self.setBusy(false)
                    let picker=UIDocumentPickerViewController(forExporting:[url],asCopy:true)
                    self.present(picker,animated:true)
                }catch{
                    self?.setBusy(false)
                    self?.notify("파일을 만들지 못했어요. 화면을 유지하고 저장 공간을 확인해 주세요.")
                }
            }
        }catch{notify("기기의 저장 공간을 확인해 주세요.")}
    }
    override var keyCommands:[UIKeyCommand]? {
        let values:[(String,UIKeyModifierFlags,Selector,String)]=[
            (UIKeyCommand.inputEscape,[],#selector(closeFromKeys),"서재로 돌아가기"),
            (UIKeyCommand.inputLeftArrow,[],#selector(previousFromKeys),"이전"),
            (UIKeyCommand.inputRightArrow,[],#selector(nextFromKeys),"다음"),
            ("z",.command,#selector(undoFromKeys),"실행 취소"),
            ("z",[.command,.shift],#selector(redoFromKeys),"다시 실행"),
            ("0",.command,#selector(fitFromKeys),"너비에 맞추기")]
        return values.map { key,mods,selector,caption in
            let command=UIKeyCommand(input:key,modifierFlags:mods,action:selector)
            command.title=caption
            command.wantsPriorityOverSystemBehavior=true
            return command
        }
    }
    @objc func closeFromKeys(){
        if entry == .loading || entry == .rendering {cancelEntry()}
        else if let wheel {wheel.hide()}
        else if lasso.hasSelection {if !lasso.dismissDetails() {lasso.clear()}}
        else if dock.guide,let scope=paper?.scope {Task { _ = try? await connection.invoke("review-back",["scope":scope]) }}
        else if dock.shown {hideReading()}
        else if floating && panelVisible {togglePanel()}
        else {close()}
    }
    @objc func previousFromKeys(){adjacent(-1)}
    @objc func nextFromKeys(){adjacent(1)}
    @objc func undoFromKeys(){travel(redo:false)}
    @objc func redoFromKeys(){travel(redo:true)}
    @objc func fitFromKeys(){fit()}
}

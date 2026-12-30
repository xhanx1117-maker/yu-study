import UIKit
import PencilKit

// In-memory authority for one decision. The file contains neither this
// authority nor the host/session identifiers. A copy never authorizes exit.
struct PendingInkReview {
    let issue:SaveIssue?
    let exitGeneration:UInt64?
    let versions:[Int:Int]
    let marks:[String:Pick]
    let acknowledged:UInt64
    let disconnected,failed:Bool
    let tiles:[InkRecoverySnapshot]
}

// A support copy only. Keep the source rows and each native alternative,
// including unassigned observations, separate from normal InkPage writes.
struct PendingInkFile:Encodable {
    struct Native:Encodable {
        let data:Data
        let tools:[Int?]
        let tags:[[Int]]?
        let legacyWidths:[Int:CGFloat]
        init(_ stack:InkStack) throws {
            let drawing=stack.drawing
            tools=drawing.strokes.map(InkBrush.code)
            tags=stack.rows
            legacyWidths=stack.tags.compactMapValues(\.legacyWidth)
            if tools.isEmpty {data=Data();return}
            let bytes=drawing.dataRepresentation()
            guard !bytes.isEmpty,try PKDrawing(data:bytes).strokes.count==tools.count else {throw InkSaveFailure.restore}
            data=bytes
        }
    }
    struct Tile:Encodable {
        let page:Int,region:CGRect,isolated:Bool,pending:Bool,waiting:Int,conflicting:Bool,hasUnpublished:Bool
        let layers:[String:Int],drawings:[Native]
        init(_ snapshot:InkRecoverySnapshot) throws {
            page=snapshot.page;region=snapshot.region;isolated=snapshot.isolated
            pending=snapshot.pending;waiting=snapshot.waiting
            conflicting=snapshot.conflicting;hasUnpublished=snapshot.hasUnpublished
            var values=[snapshot.original.drawing],names=["original":0]
            for (label,value) in [("committed",snapshot.committed),("displayed",snapshot.displayed),
                ("pad",snapshot.pad),("frozen",snapshot.frozen),("routed",snapshot.routed),
                ("observed",snapshot.observed),("pivots",snapshot.pivots)] {
                if let index=values.firstIndex(of:value) {names[label]=index}
                else {names[label]=values.count;values.append(value)}
            }
            layers=names
            drawings=try values.enumerated().map { i,d in
                try Native(i==0 ? snapshot.original:InkStack(d))
            }
        }
    }
    let kind="Yu-study-unconfirmed-ink-v1"
    let source:[InkPage],marks:[String:Pick],otherPages:[Int:Native],tiles:[Tile]
    init(_ snapshots:[InkRecoverySnapshot],marks:[String:Pick],source:[InkPage],others:[Int:InkStack]) throws {
        self.source=source
        self.marks=marks
        otherPages=try others.mapValues {try Native($0)}
        tiles=try snapshots.map {try Tile($0)}
    }
}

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
        if let settings=presentedViewController as? LassoSettings {
            guard !settings.isBeingDismissed else {return}
            let session=inkSession
            settings.dismiss(animated:false){ [weak self] in
                guard let self,self.inkSession==session,self.paper?.scope==s.scope,
                      self.paper?.marks==s.marks,self.presentedViewController==nil else {return}
                self.finish()
            }
            return
        }
        if lasso.hasSelection {lasso.clear()}
        if dock.shown {hideReading();if s.graded {return}}
        if s.graded {openReading();return}
        if s.locked {askNew();return}
        if requestFailedSaveRecovery() {return}
        if explainUnresolvedSave(forGrade:true) {return}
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
                guard !self.requestFailedSaveRecovery(),!self.explainUnresolvedSave(forGrade:true) else {return}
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
    // A separate, explicit request to score the acknowledged answers. Never
    // serve as an ink acknowledgement, discard permission or close request.
    func pendingGradeCurrent(_ review:PendingInkReview)->Bool {
        guard let s=paper,!s.locked,!s.graded,s.picked>0,
              review.issue?.blockedByInk==true,!review.failed,!review.disconnected,
              !review.tiles.contains(where:{$0.conflicting}),
              review.tiles.contains(where:{$0.pending && $0.hasUnpublished})
        else {return false}
        // A failed first barrier can offer scoring, never an early discard.
        return ownsPendingExit(review)
    }
    // If PencilKit publishes while the prompt or the answer-only flush is
    // outstanding, its snapshot is obsolete. Re-enter the full barrier only
    // for the same, still active answer intent. Never renew discard consent.
    func completeDelayedGrade(_ review:PendingInkReview,session:UUID,scope:String,
                              confirmed:[String:[Int]]=[:]) {
        guard !busy,!penActive,!disconnected,entry != .leaving,onExit != nil,
              connection.failure==nil,connection.canRecheck(self),
              UIApplication.shared.applicationState == .active,
              let issue=review.issue,connection.saveIssue === issue,
              issue.exitGeneration==review.exitGeneration,issue.blockedByInk,
              session==inkSession,let s=paper,s.scope==scope,!s.locked,!s.graded,
              s.picked>0,s.marks==review.marks,
              review.tiles.allSatisfy({$0.session==session && $0.scope==scope}),
              !review.disconnected,!review.failed else {pendingInkChanged();return}
        grade(confirmed,keeping:hasPendingInk ? review:nil)
    }
    func grade(_ confirmed:[String:[Int]]=[:],keeping review:PendingInkReview?=nil){
        guard !busy,!penActive,let s=paper,!s.locked else {return}
        if requestFailedSaveRecovery() {return}
        if let review,!pendingGradeCurrent(review) {pendingInkChanged();return}
        let session=inkSession
        setBusy(true,review == nil ? "답안과 필기 저장 확인 중":"답안 저장 확인 중",keepSelection:review != nil)
        acting=Task { [weak self] in
            guard let self else {return}
            do {
                if let review {
                    let valid: @MainActor ()->Bool = {
                        !Task.isCancelled && self.inkSession==session && self.paper?.scope==s.scope &&
                        self.pendingGradeCurrent(review)
                    }
                    guard valid(),let stamp=try await connection.flush(s.scope,current:valid),
                          stamp==review.acknowledged,valid() else {
                        setBusy(false)
                        if !hasPendingInk && !Task.isCancelled {
                            completeDelayedGrade(review,session:session,scope:s.scope,confirmed:confirmed)
                        }else{pendingInkChanged()}
                        return
                    }
                } else {
                    try await flush(s.scope)
                    try requireSettledInk(session,scope:s.scope)
                }
                block.update("정답표 대조 중",canCancel:false)
                let answers=(1...s.count).map{s[$0].choice}
                let response=try await connection.invoke("grade",["scope":s.scope,"answers":answers,"confirmations":confirmed,"minutes":s.minutes])
                let outcome=try JSONDecoder().decode(Grading.self,from:Data(response.utf8))
                setBusy(false)
                if let check=outcome.pending,!check.isEmpty {
                    questionClock.pause()
                    let modal=ManualKeysView(check,sizes:s.sizes)
                    modal.apply={ [weak self] values in
                        guard let self,self.inkSession==session,self.paper?.scope==s.scope,
                              self.paper?.marks==s.marks else {return}
                        if let review {
                            self.completeDelayedGrade(review,session:session,scope:s.scope,confirmed:values)
                        }else{self.grade(values)}
                    }
                    present(modal,animated:true);return
                }
                guard let wrong=outcome.wrong,let marks=outcome.marks,marks.count==s.count else {
                    throw StudyError("채점 상태를 서재에서 다시 확인해 주세요.")
                }
                questionClock=QuestionClock()
                paper?.marks=marks;paper?.graded=true;paper?.locked=true
                if lasso.hasSelection {lasso.clear()}
                endExam()
                paper?.canUngrade = !s.topic
                paper?.manual=outcome.manual ?? []
                paper?.recordedWrong=wrong.count
                recentEdits.removeAll();futureEdits.removeAll()
                showResults=true
                refresh(full:true)
                confirmLateInkIfIdle()
                // Never detach the canvas that still owns an unpublished stroke.
                if !hasPendingInk,let n=wrong.first {jump(n,fold:true)}
                let score=Int((Double(s.count-wrong.count)/Double(s.count)*100).rounded())
                let blanks=marks.values.filter{$0.omitted==true}.count
                let detail=(blanks>0 ? "  ·  미응답 \(blanks)":"")+(confirmed.isEmpty ? "":" · 직접 확인 \(confirmed.count)")
                let pendingNote=hasPendingInk ? "  ·  필기 확인 필요":""
                notify("\(score)점  ·  정답 \(s.count-wrong.count)  ·  오답 \(wrong.count-blanks)"+detail+pendingNote)
            } catch {
                setBusy(false)
                if review != nil && connection.failure==nil {notify(reason(error))}
                else {showError(error,forGrade:true)}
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
        if requestFailedSaveRecovery() {return}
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
        lateInkCheck?.cancel()
        lateInkCheck=nil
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
    // Read every live tile in one main-actor turn, before any call to capture.
    // Multiple crops of one page may hold different native drawings.
    func pendingInkReview()->PendingInkReview? {
        guard !busy,!penActive,hasPendingInk,let paper else {return nil}
        let live=tiles.filter(\.live)
        let snapshots=live.compactMap{$0.recoverySnapshot()}
        guard snapshots.count==live.count,snapshots.contains(where:{$0.pending}) else {return nil}
        guard !snapshots.contains(where:{$0.active}) else {return nil}
        return PendingInkReview(issue:connection.saveIssue,exitGeneration:connection.saveIssue?.exitGeneration,
            versions:versions,marks:paper.marks,
            acknowledged:connection.acknowledged,disconnected:disconnected,failed:connection.failure != nil,tiles:snapshots)
    }
    func ownsPendingInk(_ review:PendingInkReview)->Bool {
        guard entry != .leaving,onExit != nil,!penActive,hasPendingInk,safeSave==nil,batchPreparation==nil,
              disconnected==review.disconnected,review.failed==(connection.failure != nil),
              connection.saveIssue === review.issue,connection.acknowledged==review.acknowledged,
              versions==review.versions,paper?.marks==review.marks,
              UIApplication.shared.applicationState == .active else {return false}
        if !disconnected {
            if review.failed {guard connection.ownsBoard(self) else {return false}}
            else {
                guard connection.canRecheck(self),encoding.isEmpty,!connection.pending,
                      !connection.sendingSave,!connection.retainedFailure else {return false}
            }
        }
        let live=tiles.filter(\.live)
        guard live.count==review.tiles.count else {return false}
        return zip(live,review.tiles).allSatisfy { tile,snapshot in
            !snapshot.active && snapshot.session==inkSession && snapshot.scope==paper?.scope &&
            tile.stillOwns(snapshot)
        }
    }
    func ownsPendingExit(_ review:PendingInkReview)->Bool {
        guard let generation=review.exitGeneration,connection.saveIssue?.exitGeneration==generation else {return false}
        return ownsPendingInk(review)
    }
    func canDeclinePendingInk(_ review:PendingInkReview)->Bool {
        guard let issue=review.issue,issue.blockedByInk,issue.persistent,
              !review.disconnected,!review.failed else {return false}
        return ownsPendingExit(review)
    }
    func offerPendingInk(forGrade:Bool=false)->Bool {
        guard presentedViewController==nil,viewIfLoaded?.window != nil,
              connection.saveIssue?.blockedByInk==true,
              forGrade || connection.saveIssue?.persistent==true,
              let review=pendingInkReview() else {return false}
        if forGrade,let s=paper,pendingGradeCurrent(review) {
            let session=inkSession,scope=s.scope
            let blanks=s.count-s.picked
            let warning=blanks>0 ? "미응답 \(blanks)문항은 오답으로 기록돼요. ":""
            let prompt=UIAlertController(title:"답안 \(s.picked)/\(s.count)문항을 먼저 채점할까요?",
                message:warning+"마지막 필기는 아직 저장을 확인하지 못했어요. 채점 후에도 이 화면은 열어 둘게요.",preferredStyle:.alert)
            questionClock.pause()
            prompt.addAction(UIAlertAction(title:"답안 먼저 채점",style:.default){[weak self] _ in
                self?.resumeClock()
                self?.completeDelayedGrade(review,session:session,scope:scope)
            })
            prompt.addAction(UIAlertAction(title:"계속 풀기",style:.cancel){[weak self] _ in self?.resumeClock()})
            present(prompt,animated:true)
            return true
        }
        guard canDeclinePendingInk(review) else {return false}
        let missing=review.tiles.contains{$0.hasUnpublished}
        let note=missing ? "아직 도착하지 않은 획은 파일에 담기지 않아요.":"확인된 원본과 화면 필기를 구분해 담아요."
        let alert=UIAlertController(title:"마지막 필기를 아직 확인하지 못했어요",
            message:"화면을 유지하거나 필기와 답안을 별도 파일로 보관할 수 있어요. \(note) 이 파일은 앱에서 불러올 수 없어요. 보관해도 채점하거나 닫지 않아요.",preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:"화면 유지",style:.cancel))
        alert.addAction(UIAlertAction(title:"필기와 답안 별도 보관",style:.default){ [weak self] _ in
            self?.exportPendingInk(review)
        })
        alert.addAction(UIAlertAction(title:"마지막 저장 상태로 나가기",style:.destructive){ [weak self] _ in
            guard let self else {return}
            guard !self.busy,self.canDeclinePendingInk(review) else {self.pendingInkChanged();return}
            let confirm=UIAlertController(title:"저장되지 않은 필기를 포기할까요?",
                message:"확인하지 못한 필기와 아직 도착하지 않은 획은 사라져요. 별도 파일도 자동으로 만들지 않아요. 이미 저장된 기록만 남기고 채점 없이 나가요.",preferredStyle:.alert)
            confirm.addAction(UIAlertAction(title:"취소",style:.cancel))
            confirm.addAction(UIAlertAction(title:"포기하고 나가기",style:.destructive){ [weak self] _ in
                self?.declinePendingInk(review)
            })
            self.present(confirm,animated:true)
        })
        present(alert,animated:true)
        return true
    }
    private func pendingInkChanged(){
        guard entry != .leaving,!busy,!disconnected else {return}
        bar.refresh()
        notify("이전 확인이 만료되어 화면을 유지했어요. 다시 확인해 주세요.")
    }
    // This call belongs only to the second, destructive confirmation. Ask the
    // host to acknowledge the existing FIFO, never to grade or discard a scope.
    func declinePendingInk(_ review:PendingInkReview) {
        guard !busy,let issue=review.issue,let scope=paper?.scope,!scope.isEmpty,
              canDeclinePendingInk(review) else {pendingInkChanged();return}
        setBusy(true,"마지막 저장 기록 확인 중",keepSelection:true)
        checkingSave=issue
        let deadline=DispatchTime.now()+6
        let command=Task { [weak self,connection] in
            let current: @MainActor ()->Bool = { [weak self] in
                guard let self,self.checkingSave === issue,!Task.isCancelled else {return false}
                return self.canDeclinePendingInk(review) && DispatchTime.now()<deadline
            }
            do {
                var stamp:UInt64?
                if current() {stamp=try await connection.flush(scope,current:current)}
                if stamp==review.acknowledged,current() {
                    self?.exit("close")
                    return
                }
            } catch {
                // An actual bridge rejection still has its normal retry and
                // explicitly confirmed recovery path. Do not invent a failure
                // for a missing stroke, stale consent, or a cancelled task.
                if current() {connection.retainRetryFailure(error)}
            }
            guard let self,!Task.isCancelled,self.checkingSave === issue else {return}
            self.setBusy(false)
            if self.connection.failure != nil {self.saveState()}
            else {self.pendingInkChanged()}
        }
        acting=command
        // Same bound as settleForDiscard. A lost reply can only withdraw this
        // command, never authorize a leave or retire a pending stroke.
        DispatchQueue.main.asyncAfter(deadline:deadline) { [weak self] in
            guard let self,self.entry != .leaving,self.acting==command,self.checkingSave === issue else {return}
            command.cancel()
            self.setBusy(false)
            self.notify("저장 응답을 받지 못해 화면을 유지했어요. 필기를 별도로 보관할 수 있어요.")
        }
    }
    private func exportPendingInk(_ review:PendingInkReview) {
        guard !busy,let s=paper,ownsPendingInk(review),
              protectedInkPages.isSubset(of:Set(s.pages.map(\.page))) else {pendingInkChanged();return}
        let covered=Set(review.tiles.map(\.page)).union(protectedInkPages)
        // Unedited offscreen rows already exist in the ordered source.
        let others=Dictionary(uniqueKeysWithValues:versions.keys.filter{!covered.contains($0)}.map{($0,sheetInk($0))})
        setBusy(true,"필기 보관 파일 준비 중",keepSelection:true)
        acting=Task { [weak self] in
            do {
                let url=try OutgoingFile.destination("Yu-study-unconfirmed-"+UUID().uuidString+".json")
                try await Task.detached(priority:.userInitiated) { [snapshots=review.tiles,marks=review.marks] in
                    let file=try PendingInkFile(snapshots,marks:marks,source:s.pages,others:others)
                    try JSONEncoder().encode(file).write(to:url,options:[.atomic,.completeFileProtection])
                }.value
                guard let self,!Task.isCancelled,self.entry != .leaving,self.disconnected==review.disconnected else {
                    try? FileManager.default.removeItem(at:url)
                    return
                }
                self.setBusy(false)
                guard self.presentedViewController==nil,self.ownsPendingInk(review) else {
                    try? FileManager.default.removeItem(at:url)
                    self.pendingInkChanged()
                    return
                }
                // The picker may be cancelled. Never leave from this path.
                self.present(UIDocumentPickerViewController(forExporting:[url],asCopy:true),animated:true)
            } catch {
                guard let self,!Task.isCancelled,self.disconnected==review.disconnected else {return}
                self.setBusy(false)
                self.notify("필기 파일을 만들지 못했어요. 화면과 기록은 그대로예요.")
            }
        }
    }
    func shareRecovery(){
        guard !busy,!penActive,let s=paper,let geometry else {return}
        if !hasPendingInk {for tile in tiles where tile.live {tile.capture()}}
        if hasPendingInk {
            guard let review=pendingInkReview() else {notify("마지막 필기를 확인하지 못해 화면을 유지했어요.");return}
            exportPendingInk(review)
            return
        }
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

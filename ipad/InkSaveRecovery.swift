import UIKit
import PencilKit

// Only the initial, unsent single-page snapshot can be checked twice.
// Neither a manual retry nor a reversal should start an automatic retry.
enum SingleInkRecovery {
    static func checkedPage(initial:Bool,encode:() throws -> InkPage) throws -> InkPage {
        do {return try encode()}
        catch InkSaveFailure.restore where initial {
            try Task.checkCancellation()
            return try encode()
        }
    }
}

// A failed single conversion has never crossed the bridge. Its revision
// and direction must still match the edit the user is about to reverse.
struct FailedInkEdit:Equatable {
    let scope:String
    let session:UUID
    let page:Int
    let version:Int
    let forward:Bool
    let startsBlank:Bool
}

extension BoardController {
    func reversalTarget(_ edit:FailedInkEdit)->(index:Int,state:InkStack)? {
        guard !disconnected,!penActive,!hasPendingInk,batchPreparation==nil,encoding[edit.page]==nil,
              connection.failedEdit==edit,paper?.scope==edit.scope,inkSession==edit.session,
              versions[edit.page]==edit.version,let geometry,edit.page>0,
              geometry.pages.indices.contains(edit.page) else {return nil}
        let history=edit.forward ? recentEdits:futureEdits
        // Later marks and edits to independent pages must stay where they are.
        // Never reverse one member of a multi-page transaction.
        for index in history.indices.reversed() {
            guard case let .pen(changes)=history[index],
                  let change=changes.first(where:{$0.page==edit.page}) else {continue}
            let failed=edit.forward ? change.after:change.before
            let prior=edit.forward ? change.before:change.after
            guard changes.count==1,failed==sheetInk(edit.page),failed != prior else {return nil}
            if prior.drawing.strokes.isEmpty {
                guard connection.isUnwrittenRevision(edit),prior.tags.isEmpty,
                      paper?.pages.contains(where:{$0.page==edit.page})==false else {return nil}
            }
            return (index,prior)
        }
        return nil
    }

    func confirmInkReversal(_ edit:FailedInkEdit) {
        guard !busy,reversalTarget(edit) != nil,let issue=connection.saveIssue,
              let consent=FailedSaveExit(self,issue:issue) else {return}
        let restore=edit.forward ? "다시 실행":"실행 취소"
        let note="이 페이지에서 저장하지 못한 필기 변경 한 건만 되돌리고 저장해요. 답안과 다른 쪽은 그대로예요. 새로 편집하거나 화면을 닫기 전까지 ‘\(restore)’로 복원할 수 있어요. 원본이 필요하면 먼저 복구용 데이터를 보관해 주세요."
        let alert=UIAlertController(title:"\(edit.page)쪽 필기 변경을 취소할까요?",message:note,preferredStyle:.alert)
        alert.addAction(UIAlertAction(title:"돌아가기",style:.cancel))
        alert.addAction(UIAlertAction(title:"변경 취소 후 저장",style:.default){ [weak self] _ in
            guard let self else {return}
            guard consent.current(self),self.connection.ownsBoard(self),self.reversalTarget(edit) != nil else {
                self.notify("저장 상태가 달라져 필기와 답안을 그대로 두었어요.")
                return
            }
            self.retrySave(reversing:edit,consent:consent)
        })
        present(alert,animated:true)
    }
}

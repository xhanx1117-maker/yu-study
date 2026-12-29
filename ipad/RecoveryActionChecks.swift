#if SIM_CHECK
import UIKit
import PencilKit

// Detached synthetic board. Observe requests, never present an extra sheet
// over the live runner or treat a request as proof of UIKit presentation.
@MainActor final class RecoveryActionChecks:SaveRecheckHost {
    var activeTicket:String?="recovery67"
    weak var presentedViewController:UIViewController?
    private var scope=""
    private var calls=[String]()
    private var written:InkPage?

    func call(_ ticket:String,_ operation:String,_ payload:[String:Any]) async throws ->String {
        guard activeTicket==ticket,payload["scope"] as? String==scope else {throw StudyError("recovery67 owner")}
        calls.append(operation)
        switch operation {
        case "mark":
            guard payload["n"] as? Int==1,let mark=payload["mark"] as? [String:Any],
                  mark["choice"] as? Int==2 else {throw StudyError("recovery67 pick")}
        case "ink":
            written=try JSONDecoder().decode(InkPage.self,from:JSONSerialization.data(withJSONObject:payload))
        case "flush":break
        default:throw StudyError("recovery67 unexpected operation")
        }
        return "ok"
    }

    func run(_ source:BoardController,_ bad:InkStack) async throws {
        guard var paper=source.paper,let geometry=source.geometry else {throw StudyError("recovery67 source")}
        let original=source.sheetInk(1),size=geometry.pages[1]
        var runs=0
        let page=try SingleInkRecovery.checkedPage(initial:true) {
            runs+=1
            if runs==1 {throw InkSaveFailure.restore}
            return try InkCodec.storagePage(original,page:1,size:size)
        }
        guard runs==2,!page.strokes.isEmpty else {throw StudyError("recovery67 recheck")}
        try InkArchive.verify(original.drawing.strokes,InkCodec.openPage(page,size:size).drawing.strokes)
        let failures:[(Bool,InkSaveFailure,Int)]=[(true,.restore,2),(false,.restore,1),(true,.projection,1)]
        for (initial,reason,count) in failures {
            runs=0
            do {
                _=try SingleInkRecovery.checkedPage(initial:initial){runs+=1;throw reason}
                throw StudyError("recovery67 false acceptance")
            } catch let failure as InkSaveFailure where failure==reason && runs==count {}
        }

        paper.marks=[:];paper.pages=[page];paper.locked=false;paper.graded=false
        scope=paper.scope
        let queue=BoardConnection("recovery67",self),b=BoardController(connection:queue)
        presentedViewController=b
        b.layoutBusy=true;b.entry = .rendering;b.onExit={_,_ in}
        b.paper=paper;b.geometry=geometry;b.bar.owner=b
        b.drawings[1]=original.drawing;b.inkTags[1]=original.tags
        queue.changed={ [weak b] in b?.saveState() }
        defer {queue.changed=nil;b.toastWork?.cancel()}
        b.answer(1,2,blue:false)
        try await b.flush(scope)
        guard b.commitInk([1:bad]) else {throw StudyError("recovery67 edit")}
        await b.encoding[1]?.value
        guard let issue=queue.saveIssue,let edit=queue.failedEdit,b.saveStatus?.canReverse==true,
              b.claimSaveNotice(requested:false) else {throw StudyError("recovery67 hold")}
        var requests=0
        issue.recoveryRequest={requests+=1}
        b.saveState()
        guard requests==0,!b.claimSaveNotice(requested:false) else {throw StudyError("recovery67 repeated alert")}
        b.close("paper")
        let hint=b.toastWork
        b.finish();b.close()
        guard requests==3,b.acting==nil,b.onExit != nil,b.paper?.graded==false,
              b.paper?[1].choice==2,b.sheetInk(1)==bad,calls==["mark","flush"]
        else {throw StudyError("recovery67 commands")}
        // The detached board can check the notice gate and menu, not a live presentation.
        let titles=b.bar.extra.menu?.children.map(\.title) ?? []
        guard let hint,b.toastWork === hint,b.toast.text?.contains("저장 문제 및 복구")==true,
              b.bar.promptedSave === issue,b.bar.extra.accessibilityValue=="저장 확인 필요",
              titles.contains("저장 문제 및 복구"),titles.contains("저장 다시 시도"),
              b.presentedViewController==nil,!b.paperArea.isUserInteractionEnabled,
              !b.claimSaveNotice(requested:false),b.claimSaveNotice(requested:true)
        else {throw StudyError("recovery71 warning or menu")}
        b.recheckSave()
        await b.acting?.value
        guard requests==3,queue.failedEdit==edit,b.sheetInk(1)==bad,b.futureEdits.isEmpty,
              queue.saveIssue === issue,b.presentedViewController==nil,!b.claimSaveNotice(requested:false),
              b.toast.text?.contains("저장 문제 및 복구")==true,
              let stale=FailedSaveExit(b,issue:issue) else {throw StudyError("recovery67 failed retry")}
        // A close immediately after a failed retry must not retry or leave.
        let retry=b.acting
        b.close("paper")
        guard requests==4,b.acting==retry,b.onExit != nil,b.presentedViewController==nil,
              b.bar.promptedSave === issue,!b.claimSaveNotice(requested:false),b.claimSaveNotice(requested:true),
              queue.failedEdit==edit,b.sheetInk(1)==bad,b.paper?[1].choice==2,calls==["mark","flush"]
        else {throw StudyError("recovery71 close after retry")}
        issue.exitGeneration &+= 1
        b.retrySave(reversing:edit,consent:stale)
        await b.acting?.value
        guard queue.failedEdit==edit,b.sheetInk(1)==bad,calls==["mark","flush"],
              let fresh=FailedSaveExit(b,issue:issue) else {throw StudyError("recovery67 expired consent")}
        b.retrySave(reversing:edit,consent:fresh)
        await b.acting?.value
        guard !queue.pending,b.saveStatus==nil,b.sheetInk(1)==original,b.futureEdits.count==1,
              !b.issueVisible,!b.bar.hasSaveMenu,b.bar.extra.accessibilityValue==nil,
              calls==["mark","flush","ink","flush"],let written,written.page==1,
              b.paper?[1].choice==2,b.paper?.graded==false,b.onExit != nil
        else {throw StudyError("recovery67 reversal")}
        try InkArchive.verify(original.drawing.strokes,InkCodec.openPage(written,size:size).drawing.strokes)
    }
}
#endif

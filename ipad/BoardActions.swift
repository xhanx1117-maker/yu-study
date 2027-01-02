import UIKit
import PencilKit

// A single in-memory explanation, with no payload, error text or event history.
final class SaveIssue {
    let first:SaveStatus.Reason
    var persistent=false
    var blockedByInk=false
    var exitGeneration:UInt64=0
    #if SIM_CHECK
    var recoveryRequest:(()->Void)?
    #endif
    init(_ first:SaveStatus.Reason){self.first=first}
}

// Bind the second confirmation to the changes the user actually declined.
// An already-sending FIFO item may finish, but not a different local edit.
struct FailedSaveExit {
    private let issue:SaveIssue
    private let generation:UInt64
    private let session:UUID
    private let scope:String
    private let versions:[Int:Int]
    private let marks:[String:Pick]
    private let pending:PendingInkReview?

    @MainActor init?(_ board:BoardController,issue:SaveIssue) {
        guard let paper=board.paper,board.connection.saveIssue === issue else {return nil}
        let review=board.pendingInkReview()
        guard !board.hasPendingInk || review != nil else {return nil}
        self.issue=issue;generation=issue.exitGeneration;session=board.inkSession
        scope=paper.scope;versions=board.versions;marks=paper.marks;pending=review
    }
    @MainActor func current(_ board:BoardController)->Bool {
        guard board.connection.saveIssue === issue,issue.exitGeneration==generation,
              board.inkSession==session,board.paper?.scope==scope,board.paper?.marks==marks,
              board.versions==versions,board.safeSave==nil,UIApplication.shared.applicationState == .active
        else {return false}
        return pending.map(board.ownsPendingExit) ?? !board.hasPendingInk
    }
}

struct SaveStatus {
    enum Reason {
        case pen,contact,movement,stroke,pendingInk,encoding,preparation
        case ownership,transition,queue,acknowledgement,revision
        case conversion,write,retained,confirmation,checking,disconnected,unknown
    }
    enum Action {case wait,recheck,retry}
    let first,current:Reason
    let persistent,canReverse:Bool
    let action:Action
    fileprivate let issue:SaveIssue

    // A past rejection is not evidence that a stroke is still arriving.
    var menuHint:String? {
        guard persistent else {return nil}
        switch current {
        case .retained:return "이전 저장 실패가 남아 있어요."
        case .pen,.contact,.movement,.stroke,.pendingInk:return "마지막 필기를 아직 확인하지 못했어요."
        case .encoding,.preparation,.queue,.checking:return "저장을 확인하고 있어요."
        case .disconnected:return "서재 연결이 끊겼어요."
        case .transition:return "이전 회차의 저장을 확인해 주세요."
        case .conversion where canReverse:return "저장하지 못한 필기 한 건만 되돌릴 수 있어요."
        case .write:return "마지막 저장 요청이 실패했어요."
        case .confirmation where first == .acknowledgement || first == .revision:
            return "저장 확인 중 기록이 바뀌었어요."
        default:return "저장 완료를 확인하지 못했어요."
        }
    }
}

private struct InkBatchRequest:Encodable {
    let scope:String
    let sequence:Int
    let members:[Int]
    let pages:[InkPage]

    static func encodePages(_ snapshots:[(Int,InkStack,CGSize)],scope:String,sequence:Int,reverse:Bool) throws ->Data {
        // Either direction may be replayed later with a longer JSON integer.
        guard (1...9_007_199_254_740_991).contains(sequence) else {throw StudyError("저장 순서를 확인해 주세요.")}
        let limit=16*1024*1024-(16-String(sequence).utf8.count)
        var rows=[InkPage]()
        var remaining=limit
        for (page,state,size) in snapshots {
            let row=try autoreleasepool {
                try InkCodec.batchPage(state,page:page,size:size,reverse:reverse,remaining:remaining)
            }
            remaining -= row.pencilKit?.utf8.count ?? 0
            remaining -= row.inkMask?.utf8.count ?? 0
            rows.append(row)
        }
        let request=InkBatchRequest(scope:scope,sequence:sequence,members:rows.map(\.page),pages:rows)
        let encoder=JSONEncoder()
        encoder.outputFormatting = .withoutEscapingSlashes
        let bytes=try encoder.encode(request)
        guard bytes.count<=limit else {throw StudyError("용량이 커서 이번 편집을 적용하지 않았어요. 선택 범위를 줄여 주세요.")}
        return bytes
    }
}

extension BoardController {
    func refresh(full:Bool=false,focus:Int?=nil) {
        bar.refresh()
        panel.refresh(reload:full,focus:focus)
        for tile in tiles where tile.live {tile.paint()}
        currentBrush?.update()
    }
    func togglePanel(){
        guard !busy,!penActive else {return}
        lasso.clear()
        if dock.shown {hideReading(animated:false)}
        panelVisible.toggle()
        if !floating {UserDefaults.standard.set(panelVisible,forKey:"yu.pen.panel110")}
        let visible=panelVisible
        if visible {
            panel.alpha=0;panel.transform = .identity
            panel.isHidden=false
            shade.alpha=0
        }
        panel.refresh(focus:activeN)
        bar.applyCount()
        if floating {
            if visible {
                view.setNeedsLayout();view.layoutIfNeeded()
                panel.transform=CGAffineTransform(translationX:30,y:0)
            }
            UIView.animate(withDuration:PaperStyle.speed,delay:0,options:[.curveEaseOut,.beginFromCurrentState],animations:{
                self.panel.alpha=visible ? 1:0
                self.shade.alpha=visible ? 1:0
                self.panel.transform=visible ? .identity:CGAffineTransform(translationX:30,y:0)
            },completion:{ [weak self] _ in
                guard let self,self.panelVisible==visible else {return}
                self.panel.isHidden = !visible;self.shade.isHidden = !visible
                self.panel.transform = .identity
                self.panel.alpha=1;self.shade.alpha=1
            })
        } else {
            // Freeze the displayed PDF while the scroll view reflows at its
            // new fit scale. The live page, anchor and zoom are already ready
            // underneath before the old frame fades.
            let old=stage.snapshotView(afterScreenUpdates:false)
            if let old {old.frame=stage.frame;view.insertSubview(old,aboveSubview:stage)}
            view.setNeedsLayout();view.layoutIfNeeded()
            if visible {panel.transform=CGAffineTransform(translationX:32,y:0)}
            UIView.animate(withDuration:PaperStyle.speed,delay:0,options:[.beginFromCurrentState,.curveEaseOut],animations:{
                old?.alpha=0
                self.panel.alpha=1;self.panel.transform = .identity
            },completion:{_ in old?.removeFromSuperview()})
            sharpenSoon()
        }
    }
    func toggleTools() {
        guard !busy,!penActive,!pinching,!dock.guide else {return}
        let old=stage.snapshotView(afterScreenUpdates:false)
        if let old {old.frame=stage.frame;old.isUserInteractionEnabled=false;view.insertSubview(old,aboveSubview:stage)}
        toolsHidden.toggle()
        bar.refresh()
        view.setNeedsLayout();view.layoutIfNeeded()
        UIView.animate(withDuration:PaperStyle.speed,delay:0,options:[.curveEaseOut,.allowUserInteraction],animations:{
            old?.alpha=0
        },completion:{_ in old?.removeFromSuperview()})
        sharpenSoon()
    }
    func useMode(_ mode:BoardMode) {
        guard !busy,!penActive,!pinching else {return}
        if mode != .pan && !showInk {showInk=true;bar.refresh()}
        if mode == .lasso && pens.mode != .lasso {
            for t in tiles where t.live {t.capture()}
        }
        pens.mode=mode
        applyPen()
    }
    func toggleInk(){
        guard !busy,!penActive else {return}
        showInk.toggle()
        if !showInk && pens.mode == .lasso {pens.mode = .write}
        applyPen()
        bar.refresh()
    }
    func setLink(_ enabled:Bool) {
        pens.automatic=enabled
        refresh()
        if !panelVisible {notify(enabled ? "선지 연동 · 검정과 하늘색":"OMR만 · 시험지에는 자유롭게 필기")}
    }
    func nextIssue(flag:Bool){
        guard let info=paper else {return}
        for step in 1...info.count {
            let n=(activeN+step-1)%info.count+1
            let value=info[n]
            if flag ? value.doubt : info.locked ? value.wrong : value.choice==0 {
                jump(n,fold:true);return
            }
        }
    }
    private func menuAction(_ title:String,_ icon:String,active:Bool=false,disabled:Bool=false,
                            destructive:Bool=false,_ perform:@escaping (BoardController)->Void)->UIAction{
        var traits=UIMenuElement.Attributes()
        if disabled {traits.insert(.disabled)}
        if destructive {traits.insert(.destructive)}
        return UIAction(title:title,image:UIImage(systemName:icon),attributes:traits,state:active ? .on:.off) { [weak self] _ in
            if let self {perform(self)}
        }
    }
    func pageMenu()->UIMenu{
        var options:[UIMenuElement]=[menuAction("너비에 맞추기","arrow.left.and.right"){ $0.fit() }]
        if let s=paper,!s.topic,tiles.count>1 {
            let buttons=tiles.prefix(160).enumerated().map { i,tile in
                let n=tile.page
                return menuAction("\(i+1)쪽","doc",active:n==activePage){$0.scrollToPage(n)}
            }
            options.append(UIMenu(title:"",options:.displayInline,children:buttons))
        }
        return UIMenu(title:"",children:options)
    }
    // Keep the status the user saw. Never look up a replacement command for
    // an old menu, even when the new failure has exactly the same wording.
    private func saveCommand(_ displayed:SaveStatus)->UIAction {
        let handoff=connection.inkHandoff != nil
        let retry=connection.failure != nil
        let title=retry ? "저장 다시 시도":"저장 다시 확인"
        let item=menuAction(title,"arrow.clockwise",disabled:displayed.action == .wait && !handoff) {
            $0.runSaveCommand(displayed,handoff:handoff)
        }
        item.subtitle=displayed.menuHint
        return item
    }
    private func runSaveCommand(_ displayed:SaveStatus,handoff:Bool){
        guard !busy,!penActive,!disconnected,!connection.discarding,onExit != nil,
              entry != .leaving,connection.saveIssue === displayed.issue else {return}
        if handoff {
            // A previously requested retake must keep its original tail permit.
            guard let tail=connection.inkHandoff,tail.scope==paper?.scope,
                  connection.ownsBoard(self) else {return}
            retrySave()
        } else {
            recheckSave(displayed)
        }
    }
    func actions()->UIMenu { actions(showing:saveStatus) }
    func actions(showing displayed:SaveStatus?)->UIMenu{
        guard let s=paper else {return UIMenu(children:[])}
        var rows=[UIMenuElement]()
        if let displayed {
            rows.append(saveCommand(displayed))
            if connection.failure != nil {
                rows.append(menuAction("저장 문제 및 복구","exclamationmark.triangle"){ board in
                    guard board.connection.saveIssue === displayed.issue,board.onExit != nil,
                          board.connection.ownsBoard(board) else {return}
                    board.saveState(requested:true)
                })
            } else if displayed.persistent,displayed.issue.blockedByInk,hasPendingInk {
                rows.append(menuAction("저장 문제 및 복구","exclamationmark.triangle"){ board in
                    guard board.connection.saveIssue === displayed.issue else {return}
                    if !board.offerPendingInk() {board.recheckSave(displayed)}
                })
            }
        }
        if !s.locked {
            rows.append(menuAction("선지 번호로 답 입력","checkmark.circle",active:pens.automatic){ $0.setLink(!$0.pens.automatic) })
        }
        rows.append(menuAction("필기 표시","pencil.tip",active:showInk){$0.toggleInk()})
        if s.graded {rows.append(menuAction("채점 표시","eye",active:showResults){ board in
            board.showResults.toggle()
            board.refresh()
            board.lasso.refreshCorrections()
        })}
        if !s.graded || !s.topic {
            rows.append(menuAction("문항 해설","text.book.closed"){ $0.openReading($0.activeN) })
        }
        if s.locked {
            if !s.topic {
                if s.canUngrade==true {
                    rows.append(menuAction("채점 취소하고 이어 풀기","arrow.uturn.backward"){ $0.load("ungrade") })
                }
                if s.marks.values.contains(where:{$0.omitted==true}) {
                    rows.append(menuAction("미응답만 풀기","rectangle.stack"){ $0.close("omissions") })
                }
                rows.append(menuAction("새 회차로 풀기","doc.badge.plus"){ $0.askNew() })
            }
        }else{
            let timer=menuAction("타이머","clock"){ $0.showTimerControls() }
            if s.topic {rows.append(timer)}
            else {
                if s.picked > 0 && (s.picked < s.count || s.flagged > 0) {
                    rows.append(menuAction("채점 전 다시 풀기","arrow.counterclockwise.circle") { board in
                        board.close("blind:\(s.minutes)")
                    })
                }
                let manual=menuAction(s.minutes>0 ? "풀이 시간  \(s.minutes)분":"풀이 시간 입력","pencil"){ $0.timeInput() }
                rows.append(UIMenu(title:"풀이 시간",image:UIImage(systemName:"clock"),children:[timer,manual]))
            }
        }
        rows.append(menuAction("너비에 맞추기","arrow.left.and.right"){ $0.fit() })
        rows.append(menuAction(s.topic ? "이 문항 필기 PDF 저장":"필기 PDF 저장","square.and.arrow.down"){ $0.exportPDF() })
        rows.append(menuAction("필기 사용법","questionmark.circle"){ $0.help() })
        let erase=menuAction(s.topic ? "이 문항의 필기 지우기":"이 페이지 필기 지우기","eraser",disabled:!showInk,destructive:true){ $0.clearPage() }
        rows.append(UIMenu(title:"",options:.displayInline,children:[erase]))
        return UIMenu(title:s.title,children:rows)
    }
    func help(){
        questionClock.pause()
        let text="선지 연동에서는 검정·하늘색 펜으로 선지 번호를 누르거나 짧게 체크해요. 선택한 번호를 다시 누르면 해제돼요. 문항 번호는 채점 전에는 △, 채점 후에는 해설을 열어요. 채점할 때 비워 둔 답은 오답으로 기록돼요.\n\n선지 연동을 끄면 OMR에서만 마킹해요. 선택한 도구를 다시 누르면 굵기를, 선택한 색을 다시 누르면 색상과 스타일을 바꿀 수 있어요. 그은 선의 끝에서 잠깐 멈추면 직선이 돼요. 펜을 떼기 전에 끝을 움직여 길이와 각도를 맞춰요. 올가미를 다시 누르면 선택 모양과 대상을 바꿔요. 필기를 감싸면 편집 메뉴가 열려요. 선택을 끌어 옮기고, 복사한 필기는 빈 곳을 눌러 붙여넣어요. 한 손가락으로 시험지를 옮겨요. 두 손가락으로 왼쪽이나 오른쪽으로 밀면 쪽이 넘어가고, 벌리거나 오므리면 확대·축소해요. 손가락으로 두 번 탭하면 한 단을 크게 보거나 원래 크기로 돌아와요.\n\n펜슬을 두 번 탭하면 지우개와 직전 도구 사이를 오가요. 펜슬을 쥐면 도구 팔레트가 열려요."
        let a=UIAlertController(title:"필기 풀이",message:text,preferredStyle:.alert)
        a.addAction(UIAlertAction(title:"확인",style:.default){ [weak self] _ in self?.resumeClock() })
        present(a,animated:true)
    }
    func timeInput(){
        questionClock.pause()
        let a=UIAlertController(title:"풀이 시간",message:"분 단위로 입력해 주세요. 문항별 시간은 자동으로 추정하고, 직접 입력한 전체 시간은 따로 보관해요.",preferredStyle:.alert)
        a.addTextField { tf in
            tf.keyboardType = .numberPad
            if let m=self.paper?.minutes,m>0 {tf.text=String(m)}
            tf.placeholder="선택"
        }
        a.addAction(UIAlertAction(title:"취소",style:.cancel){ [weak self] _ in self?.resumeClock() })
        a.addAction(UIAlertAction(title:"적용",style:.default){ [weak self,weak a] _ in
            self?.resumeClock()
            let text=a?.textFields?.first?.text?.trimmingCharacters(in:.whitespacesAndNewlines) ?? ""
            guard let value=Int(text.isEmpty ? "0":text),(0...999).contains(value) else {self?.notify("1~999분 범위에서 입력해 주세요.");return}
            self?.paper?.minutes=value;self?.bar.refresh()
        })
        present(a,animated:true)
    }
    func select(_ pen:Pen){
        guard !busy,!penActive else {return}
        if !showInk {showInk=true;bar.refresh()}
        pens.tool=pen
        applyPen()
    }
    func selectTint(_ rgb:Int,marker:Bool){
        guard !busy,!penActive,!disconnected else {return}
        if !showInk {showInk=true;bar.refresh()}
        pens.pick(rgb,marker:marker)
        applyPen()
    }
    // UIKit can still own the old popover after its contents have faded.
    // Carry a quick second tap over the transition, never over a tool change.
    func finishToolDismissal(then action:@escaping (BoardController)->Void)->Bool {
        guard let old=presentedViewController,old.isBeingDismissed,
              old.modalPresentationStyle == .popover,let transition=old.transitionCoordinator else {return false}
        let active=pens.tool,mode=pens.mode,selected=pens.bank.selected
        return transition.animate(alongsideTransition:nil){[weak self] ctx in
            guard !ctx.isCancelled else {return}
            DispatchQueue.main.async { [weak self] in
                guard let self,self.viewIfLoaded?.window != nil,!self.disconnected,
                      self.presentedViewController==nil,self.pens.tool==active,self.pens.mode==mode,
                      self.pens.bank.selected==selected else {return}
                action(self)
            }
        }
    }
    func openColors(at sender:UIView) {
        guard !busy,!penActive,!disconnected,pens.tool != .eraser else {return}
        if finishToolDismissal(then:{[weak sender] board in
            if let sender,sender.window != nil {board.openColors(at:sender)}
        }) {return}
        guard presentedViewController==nil else {return}
        let sheet=InkColorPopover()
        sheet.owner=self
        sheet.modalPresentationStyle = .popover
        if let pop=sheet.popoverPresentationController {
            pop.sourceView=view
            pop.sourceRect=sender.convert(sender.bounds,to:view)
            pop.backgroundColor=InkChrome.shell
            pop.permittedArrowDirections=view.bounds.width>=475 ? .left:.any
            pop.delegate=self
        }
        sheet.loadViewIfNeeded()
        present(sheet,animated:PaperStyle.speed>0)
    }
    func applyPen(){
        lasso.activate(pens.mode == .lasso && showInk)
        if pens.tool != .yellow && pens.tool != .eraser {lastWriter=pens.tool}
        wheel?.update()
        var kinds:[UITouch.TouchType]=[.direct,.indirectPointer]
        if pens.mode == .pan || !showInk {kinds.append(.pencil)}
        let pan=paperArea.panGestureRecognizer
        let allowed=kinds.map { NSNumber(value:$0.rawValue) }
        if pan.allowedTouchTypes != allowed {pan.allowedTouchTypes=allowed}
        for t in tiles where t.live { t.tune() }
        bar.strip.update()
        currentBrush?.update()
        if pens.tool == .eraser,let colors=presentedViewController as? InkColorPopover {
            colors.dismiss(animated:PaperStyle.speed>0)
        }
    }
    func palette(at sender:UIView?=nil,expanded:Bool=false,point:CGPoint?=nil) {
        guard !busy,!penActive,!disconnected else {return}
        if finishToolDismissal(then:{[weak sender] board in
            board.palette(at:sender,expanded:expanded,point:point)
        }) {return}
        if let shown=currentBrush {
            if !expanded || sender?.isDescendant(of:shown.view)==false {shown.dismiss(animated:true)}
            return
        }
        guard presentedViewController==nil else {return}
        let sheet=BrushPopover()
        sheet.owner=self
        sheet.modalPresentationStyle = .popover
        if let pop=sheet.popoverPresentationController {
            pop.sourceView=view
            let item=sender ?? bar.strip.thickness
            if let pt=point,view.bounds.insetBy(dx:12,dy:12).contains(pt) {
                pop.sourceRect=CGRect(x:pt.x-2,y:pt.y-8,width:4,height:16)
            }else{ pop.sourceRect=item.convert(item.bounds,to:view) }
            pop.backgroundColor=InkChrome.shell
            pop.permittedArrowDirections=point==nil && !toolsHidden && view.bounds.width>=475 ? .left:[.up,.down,.left,.right]
            pop.delegate=self
        }
        sheet.loadViewIfNeeded()
        present(sheet,animated:PaperStyle.speed>0)
    }
    func adaptivePresentationStyle(for controller:UIPresentationController)->UIModalPresentationStyle{ .none }
    func pencilInteraction(_ interaction:UIPencilInteraction,didReceiveTap tap:UIPencilInteraction.Tap) {
        eraserShortcut()
    }
    func pencilInteraction(_ interaction:UIPencilInteraction,didReceiveSqueeze squeeze:UIPencilInteraction.Squeeze) {
        guard squeeze.phase == .ended else {return}
        self.squeeze(at:squeeze.hoverPose?.location)
    }
    func penDidBegin(_ p:Int){
        penActive=true
        if paperArea.isDecelerating {
            paperArea.setContentOffset(paperArea.contentOffset,animated:false)
        }
        activePage=p
    }
    func penDidEnd(){
        penActive=false
        resumeRenderingAfterPen()
        if connection.failure != nil {saveState()}
    }
    private func push(_ value:BoardEdit) {
        futureEdits.removeAll(keepingCapacity:true)
        recentEdits.append(value)
        if recentEdits.count>55 {recentEdits.removeFirst()}
        bar.strip.updateHistoryButtons()
        currentBrush?.update()
    }
    var hasPendingInk:Bool {tiles.contains{$0.live && $0.pendingInk}}
    func travel(redo:Bool){
        guard !busy,!penActive,!hasPendingInk,!disconnected else {return}
        guard connection.failure==nil,let handle=(redo ? futureEdits.last:recentEdits.last) else {return}
        if case .pick=handle,!canMark {return}
        switch handle {
        case let .pen(changes):
            applyEdit(changes,forward:redo,accepted:{ [weak self] in
                guard let self else {return}
                self.lasso.clear()
                self.moveHistory(handle,redo:redo)
                if !self.showInk {self.toggleInk()}
                let pages=Set(changes.map(\.page))
                if let p=changes.first?.page,!self.tiles.contains(where:{pages.contains($0.page) && $0.live}) {self.scrollToPage(p)}
            })
        case let .pick(n,before,after):
            lasso.clear()
            moveHistory(handle,redo:redo)
            mark(n,redo ? after:before)
        }
    }
    private func moveHistory(_ handle:BoardEdit,redo:Bool){
        if redo {futureEdits.removeLast();recentEdits.append(handle)}
        else {recentEdits.removeLast();futureEdits.append(handle)}
        bar.strip.update()
        currentBrush?.update()
    }
    func answer(_ n:Int,_ value:Int,blue:Bool,fromPanel:Bool=false){
        guard canMark,let s=paper,(1...s.count).contains(n),(0...s.sizes[n-1]).contains(value) else {return}
        let before=s[n]
        var m=before
        if value==0 {m.doubt.toggle()} else {m.choice=m.choice==value ? 0:value;m.blue=m.choice>0 && blue}
        push(.pick(n,before,m))
        mark(n,m,follow:!fromPanel)
    }
    private func mark(_ n:Int,_ value:Pick,follow:Bool=true) {
        guard let id=paper?.scope else {return}
        paper?[n]=value
        activeN=n
        resumeClock()
        questionClock.mark(n,choice:value.choice)
        var data:[String:Any]=["scope":id,"n":n,"mark":value.dictionary]
        if let pace=questionClock.snapshot() {data["pace"]=pace}
        connection.send("mark",data,replace:"a\(n)")
        bar.applyCount()
        panel.refresh(focus:follow ? n:nil)
        for tile in tiles where tile.live && tile.anchors.contains(where:{$0.n==n}) {tile.paint(animated:n)}
    }
    func sheetInk(_ page:Int)->InkStack {
        var result=InkStack(drawings[page] ?? PKDrawing())
        result.tags=inkTags[page] ?? [:]
        return result
    }
    func didDraw(page:Int,value:PKDrawing,origin:PaperTile){
        guard entry != .leaving,!disconnected,tiles.contains(where:{$0===origin}) else {return}
        let old=sheetInk(page)
        guard old.drawing != value else {return}
        if lasso.hasSelection {lasso.clear()}
        commitInk([page:old.replacing(value)],fromCanvas:true)
    }
    // These entry points have disjoint argument labels. Page clearing, canvas
    // writes and rejection-only callers must not inherit an open selection.
    @discardableResult func commitInk(_ states:[Int:InkStack],fromCanvas:Bool=false)->Bool {
        stageInk(states,fromCanvas:fromCanvas)
    }
    @discardableResult func commitInk(_ states:[Int:InkStack],rejected:@escaping ()->Void)->Bool {
        stageInk(states,rejected:rejected)
    }
    @discardableResult func commitInk(_ states:[Int:InkStack],accepted:@escaping ()->Void)->Bool {
        stageInk(states,accepted:accepted)
    }
    // InkLasso.edit owns this call. Never fall back to an unrelated page
    // edit when a selection has expired or cannot be identified.
    @discardableResult func commitInk(_ states:[Int:InkStack],maskedMove:Bool=false,rejected:@escaping ()->Void,
                                      accepted:@escaping ()->Void)->Bool {
        guard states.count>1 || maskedMove else {return stageInk(states,rejected:rejected,accepted:accepted)}
        guard let scope=paper?.scope else {rejected();return false}
        let selection=LassoPreparation(session:inkSession,scope:scope,revision:lasso.revision,pages:Set(states.keys))
        guard ownsSelection(selection) else {rejected();return false}
        return stageInk(states,selection:selection,rejected:rejected,accepted:accepted)
    }
    private struct LassoPreparation {
        let session:UUID
        let scope:String
        let revision:Int
        let pages:Set<Int>
    }
    private func ownsSelection(_ selection:LassoPreparation)->Bool {
        // Preparing a batch intentionally disables gestures. Check the
        // original board, ticket and selected sources even while busy.
        guard !disconnected,entry != .leaving,onExit != nil,connection.canRecheck(self),
              inkSession==selection.session,paper?.scope==selection.scope,
              lasso.owner === self,lasso.revision==selection.revision,lasso.fragment != nil,
              lasso.pages.count==selection.pages.count else {return false}
        return selection.pages.allSatisfy { page in
            guard let selected=lasso.pages[page] else {return false}
            return selected.hasSelection && selected.base==sheetInk(page)
        }
    }
    private func stageInk(_ states:[Int:InkStack],fromCanvas:Bool=false,selection:LassoPreparation?=nil,
                          rejected:(()->Void)?=nil,accepted:(()->Void)?=nil)->Bool {
        guard fromCanvas || !hasPendingInk else {rejected?();return false}
        guard !disconnected,let geometry,!states.isEmpty,
              states.keys.allSatisfy({$0>0 && $0<geometry.pages.count}) else {return false}
        guard protectedInkPages.isDisjoint(with:states.keys) else {
            if fromCanvas {
                for tile in tiles where tile.live && states[tile.page] != nil {
                    tile.apply(sheetInk(tile.page).drawing)
                }
            }
            rejected?()
            notify("원래 필기를 확인할 수 없어 이 쪽의 변경을 적용하지 않았어요.")
            return false
        }
        let edits=states.keys.sorted().compactMap { p -> InkChange? in
            let before=sheetInk(p)
            guard let after=states[p],after != before else {return nil}
            return InkChange(page:p,before:before,after:after)
        }
        guard !edits.isEmpty else {return false}
        if edits.count>1 && (busy || penActive || connection.failure != nil) {return false}
        applyEdit(edits,forward:true,selection:selection,rejected:rejected){ [weak self] in
            self?.push(.pen(edits))
            accepted?()
        }
        return true
    }
    func clearPage(){
        guard let s=paper,!penActive,!busy else {return}
        guard connection.failure==nil else {saveState();return}
        let keys=s.topic ? Set(tiles.map(\.page)) : Set([activePage])
        for tile in tiles where tile.live && (tile.pendingInk || keys.contains(tile.page)) {tile.capture()}
        if hasPendingInk {
            if !offerPendingInk() {notify("마지막 필기를 아직 확인하지 못해 지우지 않았어요.")}
            return
        }
        let used=keys.filter{drawings[$0]?.strokes.isEmpty==false}
        guard !used.isEmpty else {notify("지울 필기가 없어요.");return}
        commitInk(Dictionary(uniqueKeysWithValues:used.map{($0,InkStack())}),accepted:{ [weak self] in
            self?.lasso.clear()
            self?.notify("필기만 지웠어요. 실행 취소로 되돌릴 수 있어요.")
        })
    }
    private func applyEdit(_ changes:[InkChange],forward:Bool,selection:LassoPreparation?=nil,
                           rejected:(()->Void)?=nil,accepted:@escaping ()->Void) {
        guard let scope=paper?.scope,let geometry,!changes.isEmpty else {return}
        let edits=changes.sorted{$0.page<$1.page}
        if edits.count==1 {
            let e=edits[0]
            // Single-page selections enter here only for a masked lasso move.
            // Undo, ordinary pen input and multi-page requests retain their routes.
            if let selection,selection.pages.count==1 {
                prepareMove(e,size:geometry.pages[e.page],selection:selection,rejected:rejected,accepted:accepted)
                return
            }
            replaceInk(e.page,forward ? e.after:e.before,forward:forward)
            accepted()
            return
        }
        // No history, screen mutation or sequence reservation until the whole
        // envelope is encoded. Existing single writes retain their FIFO order.
        let sequence=connection.nextBatchSequence
        let snapshots=edits.map{($0.page,forward ? $0.after:$0.before,geometry.pages[$0.page])}
        let inverse=edits.map{($0.page,forward ? $0.before:$0.after,geometry.pages[$0.page])}
        let startVersions=versions
        setBusy(true,"여러 쪽 필기 확인 중",keepSelection:true)
        acting=Task { [weak self] in
            guard let self else {return}
            let preparation=self.batchPreparation
            defer {if self.batchPreparation==preparation {self.batchPreparation=nil}}
            @MainActor func rejectExpiredSelection()->Bool {
                guard let selection else {return false}
                let current=preparation != nil && self.batchPreparation==preparation && self.acting==preparation
                if current && self.ownsSelection(selection) {return false}
                if current {
                    self.setBusy(false)
                    // A separate FIFO failure can have arrived while the alert
                    // was deferred by this batch. Do not hide that failure.
                    if self.connection.failure != nil,self.inkSession==selection.session,
                       self.paper?.scope==selection.scope,self.connection.canRecheck(self) {
                        self.saveState()
                    }
                }
                rejected?()
                return true
            }
            do {
                // Do not serialize the same live PencilKit revision on two workers.
                // Its single-page save must enter the FIFO before the edit.
                for task in Array(self.encoding.values) {await task.value}
                if rejectExpiredSelection() {return}
                try Task.checkCancellation()
                guard !self.disconnected,!self.hasPendingInk,self.paper?.scope==scope,self.versions==startVersions,
                      self.encoding.isEmpty else {throw StudyError("필기가 바뀌어 이번 편집을 적용하지 않았어요.")}
                let json=try await Task.detached(priority:.userInitiated){
                    // Drain temporary PK and JSON storage before encoding the outgoing request.
                    try autoreleasepool {
                        _ = try InkBatchRequest.encodePages(inverse,scope:scope,sequence:sequence,reverse:true)
                    }
                    return try autoreleasepool {
                        let bytes=try InkBatchRequest.encodePages(snapshots,scope:scope,sequence:sequence,reverse:false)
                        return String(decoding:bytes,as:UTF8.self)
                    }
                }.value
                try Task.checkCancellation()
                guard !self.disconnected,!self.hasPendingInk,self.paper?.scope==scope,self.versions==startVersions,
                      self.encoding.isEmpty else {throw StudyError("필기가 바뀌어 이번 편집을 적용하지 않았어요.")}
                // No suspension from the final ownership check through the
                // enqueue, page replacements, history and lasso acceptance.
                if rejectExpiredSelection() {return}
                try self.connection.enqueueBatch(json,sequence:sequence)
                for (page,state,_) in snapshots {self.replaceInk(page,state,displayOnly:true)}
                self.setBusy(false)
                accepted()
            } catch {
                // A failed preparation can also complete after the user left
                // the selection. Only the current edit may present its error.
                if rejectExpiredSelection() {return}
                self.setBusy(false)
                rejected?()
                if !self.disconnected {self.showError(error)}
            }
        }
        batchPreparation=acting
    }
    // Keep the lift visible without presenting a progress sheet on each drop.
    // In particular, never cancel an earlier conversion to try a speculative one.
    private func prepareMove(_ edit:InkChange,size:CGSize,selection:LassoPreparation,
                             rejected:(()->Void)?,accepted:@escaping ()->Void) {
        guard !busy,!penActive,batchPreparation==nil,lasso.moveAttached,
              connection.failure==nil else {rejected?();return}
        let page=edit.page,version=versions[page],scale=effectiveScale
        // Don't take an unpublished PencilKit change as the baseline. A real
        // change here commits independently and invalidates the old selection.
        for tile in tiles where tile.page==page && tile.live {tile.capture()}
        guard ownsSelection(selection),!hasPendingInk else {rejected?();return}
        let pads=tiles.compactMap { tile -> (PaperTile,PKCanvasView,PKDrawing)? in
            guard tile.page==page,let pad=tile.canvas else {return nil}
            return (tile,pad,pad.drawing)
        }
        guard !pads.isEmpty else {rejected?();return}
        busy=true
        acting=Task { [weak self] in
            guard let self,let job=self.batchPreparation else {return}
            var applied=false
            defer {
                if self.batchPreparation==job {
                    self.batchPreparation=nil
                    if self.acting==job {
                        self.busy=false
                        if !applied {
                            rejected?()
                            if self.inkSession==selection.session,self.paper?.scope==selection.scope,
                               self.entry == .visible,!self.disconnected,self.connection.canRecheck(self) {
                                // The timer can refresh undo while busy, and an
                                // activation before cancellation cannot resume yet.
                                self.bar.strip.update()
                                self.resumeClock()
                                if self.connection.failure != nil {self.saveState()}
                            }
                        }
                    }
                }
            }
            @MainActor func current()->Bool {
                guard !Task.isCancelled,self.batchPreparation==job,self.acting==job,self.busy,
                      self.ownsSelection(selection),self.lasso.moveAttached,
                      self.pens.mode == .lasso,self.showInk,!self.pinching,self.effectiveScale==scale,
                      self.versions[page]==version,!self.protectedInkPages.contains(page),
                      !self.penActive,!self.hasPendingInk,self.encoding.isEmpty,
                      self.connection.failure==nil else {return false}
                guard self.tiles.filter({$0.page==page && $0.live}).count==pads.count else {return false}
                return pads.allSatisfy { tile,pad,drawing in
                    self.tiles.contains(where:{$0===tile}) && tile.canvas===pad &&
                    !tile.writing && pad.drawing==drawing
                }
            }
            for task in Array(self.encoding.values) {await task.value}
            guard current() else {return}
            // Discard the inverse payload before constructing the forward one.
            // Both use the real single-page codec on its detached worker.
            guard case .success = await Self.singleInk(edit.before,page:page,size:size,scope:selection.scope) else {
                if current() {self.notify("원래 필기를 확인할 수 없어 이동하지 않았어요.")}
                return
            }
            guard current() else {return}
            let result=await Self.singleInk(edit.after,page:page,size:size,scope:selection.scope,initial:true)
            guard current() else {return}
            guard case let .success(args)=result else {
                self.notify("이동한 필기를 확인할 수 없어 이전 위치에 두었어요.")
                return
            }
            // Pin these exact arguments in the FIFO. No yield, second encode,
            // coalescing with an earlier drop or speculative history mutation.
            self.connection.send("ink",args)
            self.replaceInk(page,edit.after,displayOnly:true)
            applied=true
            self.busy=false
            accepted()
        }
        batchPreparation=acting
    }
    private func replaceInk(_ page:Int,_ state:InkStack,displayOnly:Bool=false,forward:Bool=true) {
        guard let s=paper,let geometry,page>=1,page<geometry.pages.count else {return}
        let value=state.drawing
        drawings[page]=value
        inkTags[page]=state.tags.isEmpty ? nil:state.tags
        #if SIM_CHECK
        if ProcessInfo.processInfo.arguments.contains("-RouteProbe") {
            paperArea.accessibilityValue="ink-\(value.strokes.count)"
        }
        #endif
        for tile in tiles where tile.page==page && tile.live {tile.apply(value)}
        let stamp=(versions[page] ?? 0)+1
        versions[page]=stamp
        if displayOnly {return}
        let size=geometry.pages[page],scope=s.scope,session=inkSession
        encoding[page]?.cancel()
        encoding[page]=Task { [weak self] in
            // Coalesce the multiple PencilKit changes from a single stroke;
            // navigation and backgrounding explicitly wait for the last one.
            try? await Task.sleep(nanoseconds:95_000_000)
            guard !Task.isCancelled else {return}
            let result=await Self.singleInk(state,page:page,size:size,scope:scope,initial:true)
            // Replacement cancels the previous task before taking its slot.
            // Only the owner clears it, including a stale result after install.
            guard !Task.isCancelled,let self else {return}
            let current=self.versions[page]==stamp && self.paper?.scope==scope && self.inkSession==session
            self.encoding[page]=nil
            guard current,!self.disconnected else {return}
            switch result {
            case let .success(args):
                self.connection.send("ink",args,replace:"i\(page)")
            case let .failure(error):
                let startsBlank=self.paper?.pages.contains(where:{$0.page==page})==false
                let edit=FailedInkEdit(scope:scope,session:session,page:page,version:stamp,
                                       forward:forward,startsBlank:startsBlank)
                self.connection.holdInk(error,edit:edit){ [weak self] in
                    guard let self,!self.disconnected,self.paper?.scope==scope,self.inkSession==session else {throw error}
                    guard self.versions[page]==stamp else {return nil}
                    let retry=await Self.singleInk(state,page:page,size:size,scope:scope)
                    guard !self.disconnected,self.paper?.scope==scope,self.inkSession==session else {throw error}
                    guard self.versions[page]==stamp else {return nil}
                    return try retry.get()
                }
            }
        }
    }
    private static func singleInk(_ state:InkStack,page:Int,size:CGSize,scope:String,
                                  initial:Bool=false) async ->Result<[String:Any],StudyError> {
        let worker=Task.detached(priority:.userInitiated) { () -> Result<[String:Any],StudyError> in
            autoreleasepool {
                do {
                    let value=try SingleInkRecovery.checkedPage(initial:initial) {
                        try autoreleasepool {try InkCodec.verifiedPage(state,page:page,size:size)}
                    }
                    try Task.checkCancellation()
                    guard let pk=value.pencilKit,InkCodec.verifiedPayload(value) else {throw InkSaveFailure.archive}
                    var args:[String:Any]=["scope":scope,"page":page,"strokes":value.strokes.map(\.dictionary),"pencilKit":pk]
                    if let rows=value.inkStack {args["inkStack"]=rows}
                    if let brush=value.inkBrush {args["inkBrush"]=brush.dictionary}
                    if let mask=value.inkMask {args["inkMask"]=mask}
                    return .success(args)
                } catch let failure as InkSaveFailure {return .failure(failure.message(page:page))}
                catch {return .failure(StudyError("필기 저장이 중단됐어요. 다시 시도해 주세요."))}
            }
        }
        return await withTaskCancellationHandler(operation:{await worker.value},onCancel:{worker.cancel()})
    }
    private var unsettledSave:SaveStatus.Reason? {
        if disconnected {return .disconnected}
        if penActive {return .pen}
        if batchPreparation != nil {return .preparation}
        for tile in tiles where tile.live {
            if let reason=tile.pendingSaveReason {return reason}
        }
        if !encoding.isEmpty {return .encoding}
        if connection.sendingSave {return .queue}
        if connection.inkHandoff != nil {return .transition}
        if connection.retainedFailure {return .retained}
        if connection.failure != nil {return connection.failedEdit==nil ? .write:.conversion}
        if connection.pending {return .queue}
        return nil
    }

    var saveStatus:SaveStatus? {
        guard let issue=connection.saveIssue,paper != nil,entry != .leaving else {return nil}
        let canStart = !busy && !penActive && !disconnected && batchPreparation==nil &&
            onExit != nil && connection.canRecheck(self) &&
            !(connection.sendingSave && connection.failure != nil)
        let action:SaveStatus.Action = canStart ? (connection.failure==nil ? .recheck:.retry):.wait
        let reverse=action == .retry && connection.failedEdit.flatMap{reversalTarget($0)} != nil
        return SaveStatus(first:issue.first,current:unsettledSave ?? (busy ? .checking:.confirmation),
                          persistent:issue.persistent,canReverse:reverse,action:action,issue:issue)
    }

    // A menu should pass its original status. Even another identical-looking
    // rejection after a successful save or a new install owns a different issue.
    func recheckSave(_ displayed:SaveStatus?=nil,forGrade:Bool=false) {
        guard let status=saveStatus,status.action != .wait,let scope=paper?.scope,
              onExit != nil,connection.canRecheck(self) else {return}
        if let displayed {
            guard displayed.issue === status.issue,displayed.action==status.action else {return}
        }
        if status.action == .retry {retrySave(checking:status.issue);return}
        let session=inkSession,originalMarks=paper?.marks
        setBusy(true,"저장 확인 중",keepSelection:true)
        checkingSave=status.issue
        acting=Task { [weak self] in
            guard let self,self.checkingSave === status.issue else {return}
            defer {if self.checkingSave === status.issue {self.setBusy(false)}}
            guard self.inkSession==session,self.paper?.scope==scope,!self.disconnected else {return}
            guard self.connection.saveIssue === status.issue,self.connection.canRecheck(self),
                  self.connection.failure==nil,!self.penActive,!Task.isCancelled else {
                self.setBusy(false)
                if self.connection.failure != nil {self.saveState()}
                return
            }
            do {
                try await self.flush(scope,rechecking:true)
                try self.requireSettledInk(session,scope:scope)
                guard self.checkingSave === status.issue,self.connection.canRecheck(self) else {return}
                self.connection.clearIssue()
                self.setBusy(false)
                self.bar.refresh()
                if forGrade && self.presentedViewController==nil && self.paper?.marks==originalMarks &&
                   self.paper?.locked==false && UIApplication.shared.applicationState == .active {
                    self.finish()
                }
                else {self.notify("저장을 확인했어요.")}
            } catch {
                guard self.checkingSave === status.issue,self.inkSession==session,
                      self.paper?.scope==scope,!self.disconnected else {return}
                self.setBusy(false)
                guard self.connection.canRecheck(self),!Task.isCancelled else {return}
                status.issue.persistent=true
                self.showError(error,forGrade:forGrade)
            }
        }
    }

    func flush(_ scope:String,rechecking:Bool=false) async throws {
        guard paper?.scope==scope,!disconnected else {throw StudyError("현재 시험지를 다시 확인해 주세요.")}
        captureForSave(scope)
        try await drainSave(scope,session:inkSession,batchPreparation:batchPreparation,rechecking:rechecking)
    }
    func retrySave(reversing edit:FailedInkEdit?=nil,checking:SaveIssue?=nil,consent:FailedSaveExit?=nil){
        guard let scope=paper?.scope,!disconnected,!busy,!penActive,
              connection.failure != nil,!connection.discarding else {return}
        if let edit,reversalTarget(edit)==nil {return}
        let session=inkSession
        setBusy(true,"저장 확인 중",keepSelection:true)
        checkingSave=checking
        // A final PencilKit change can supersede the failed conversion.
        // Take it before restarting the FIFO, then use the normal close
        // barrier. Clearing a queue error alone is not a durable save.
        captureForSave(scope)
        let preparation=batchPreparation
        acting=Task { [weak self] in
            guard let self else {return}
            defer {if let checking,self.checkingSave === checking {self.setBusy(false)}}
            guard !self.disconnected,self.inkSession==session,self.paper?.scope==scope else {return}
            if let checking {
                guard self.checkingSave === checking else {return}
                guard self.connection.saveIssue === checking,self.connection.canRecheck(self),
                      self.connection.failure != nil,!self.penActive,!Task.isCancelled else {
                    self.setBusy(false)
                    return
                }
            }
            let previousEdit=self.connection.failedEdit
            let previousAck=self.connection.acknowledged
            let wasRetained=self.connection.retainedFailure
            if let edit {
                do {try await self.reverseAndPin(edit,consent:consent)}
                catch {
                    guard !self.disconnected,self.inkSession==session,self.paper?.scope==scope else {return}
                    self.setBusy(false)
                    self.saveState()
                    self.notify("직전 필기 상태를 확인하지 못해 변경을 그대로 유지했어요.")
                    return
                }
            }
            self.connection.retry()
            do {
                try await self.drainSave(scope,session:session,batchPreparation:preparation,rechecking:checking != nil)
                if checking != nil {
                    try self.requireSettledInk(session,scope:scope)
                    guard self.checkingSave === checking,self.connection.canRecheck(self) else {return}
                    self.connection.clearIssue()
                }
                if self.connection.inkHandoff != nil {
                    try self.installRetake(session,scope:scope)
                    self.setBusy(false)
                    self.tickExam()
                    self.refresh(full:true,focus:self.activeN)
                    return
                }
            } catch {
                guard !self.disconnected,self.inkSession==session,self.paper?.scope==scope else {return}
                if let checking {
                    guard self.checkingSave === checking,self.connection.canRecheck(self) else {return}
                }
                self.connection.retainRetryFailure(error)
                self.connection.saveIssue?.persistent=true
                // One retry can reach a different edit or the final flush.
                // The previous warning only covers the same blocked operation.
                if previousAck != self.connection.acknowledged || previousEdit != self.connection.failedEdit ||
                   wasRetained != self.connection.retainedFailure {
                    self.issueVisible=false
                }
            }
            guard !self.disconnected,self.inkSession==session,self.paper?.scope==scope else {return}
            self.setBusy(false)
            self.saveState()
            if let failure=self.connection.failure {
                if self.presentedViewController==nil || self.presentedViewController?.isBeingDismissed==true {
                    self.notifySave(self.saveStatus?.canReverse==true ? self.recoveryHint:self.reason(failure))
                }
            } else if checking != nil {self.notify("저장을 확인했어요.")}
        }
    }
    private func reverseAndPin(_ edit:FailedInkEdit,consent:FailedSaveExit?) async throws {
        let stale=StudyError("필기 변경을 확인하지 못했어요.")
        guard let target=reversalTarget(edit),let geometry else {throw stale}
        var validated:[String:Any]?
        if !target.state.drawing.strokes.isEmpty {
            let result=await Self.singleInk(target.state,page:edit.page,size:geometry.pages[edit.page],scope:edit.scope)
            validated=try result.get()
        }
        try Task.checkCancellation()
        // No suspension between replacing the blocked FIFO entry, updating
        // the actual drawing and transferring its reversible history item.
        if let consent {
            guard consent.current(self),connection.canRecheck(self) ||
                  (connection.inkHandoff != nil && connection.ownsBoard(self)) else {throw stale}
        }
        guard let current=reversalTarget(edit),current.index==target.index,current.state==target.state,
              connection.reverseConversion(edit,restoring:validated) else {throw stale}
        replaceInk(edit.page,target.state,displayOnly:true)
        if edit.forward {futureEdits.append(recentEdits.remove(at:target.index))}
        else {recentEdits.append(futureEdits.remove(at:target.index))}
        lasso.clear()
    }
    private func captureForSave(_ scope:String) {
        if paper?.scope==scope {queueClock()}
        for tile in tiles where tile.live {tile.capture()}
    }
    private func recordBarrier(_ reason:SaveStatus.Reason) {
        connection.recordIssue(reason)
        guard let issue=connection.saveIssue else {return}
        let pending=hasPendingInk && connection.failure==nil
        if pending && issue.blockedByInk {issue.persistent=true}
        issue.blockedByInk=pending
    }
    func requireSettledInk(_ session:UUID,scope:String?) throws {
        guard !disconnected,inkSession==session,paper?.scope==scope,!penActive,!hasPendingInk,
              batchPreparation==nil,encoding.isEmpty,!connection.pending else {
            if !disconnected,inkSession==session,paper?.scope==scope {
                recordBarrier(unsettledSave ?? .unknown)
            }
            throw StudyError("마지막 필기를 확인 중이에요. 잠시 후 다시 시도해 주세요.")
        }
    }
    private func drainSave(_ scope:String,session:UUID,batchPreparation:Task<Void,Never>?,
                           owner:UUID?=nil,rechecking:Bool=false) async throws {
        let retry=StudyError("저장 중 필기가 바뀌었어요. 입력을 마친 뒤 다시 시도해 주세요.")
        let current: @MainActor ()->Bool = {
            self.inkSession==session && self.paper?.scope==scope && !self.disconnected &&
            (!rechecking || (self.checkingSave != nil && self.connection.canRecheck(self))) &&
            (owner==nil || self.safeSave?.owner==owner)
        }
        // Track only a failed foreground barrier. A transient miss followed
        // by a stable acknowledgement is not a new failure. No polling log.
        var firstMiss:SaveStatus.Reason?
        var confirmed=false
        defer {
            if owner==nil,current(),!Task.isCancelled {
                if !confirmed {recordBarrier(firstMiss ?? unsettledSave ?? .confirmation)}
                else if !rechecking {connection.clearIssue()}
            }
        }
        await batchPreparation?.value
        var remainingChecks=24
        // One stable acknowledgement is required. Never spin until input
        // stops, or count an older acknowledgement as covering a later edit.
        for _ in 0..<3 {
            try Task.checkCancellation()
            guard current(),self.batchPreparation==nil else {throw retry}
            // Yield to PencilKit only when a contact is outstanding. Re-read
            // the pad even if the delegate is late. A deadline is NEVER an
            // acknowledgement and does not discard the contact or its owner.
            while hasPendingInk {
                guard !penActive,remainingChecks>0 else {throw retry}
                remainingChecks-=1
                try await Task.sleep(nanoseconds:10_000_000)
                guard current(),self.batchPreparation==nil else {throw retry}
                for tile in tiles where tile.live && tile.pendingInk {tile.capture()}
            }
            for task in Array(encoding.values) {await task.value}
            try Task.checkCancellation()
            guard current(),self.batchPreparation==nil else {throw retry}
            guard encoding.isEmpty,!hasPendingInk else {
                if firstMiss==nil {firstMiss=unsettledSave}
                continue
            }
            let snapshot=versions
            let stamp=try await connection.flush(scope,current:current,deferred:{ reason in
                if firstMiss==nil {firstMiss=reason}
            })
            try Task.checkCancellation()
            guard current(),self.batchPreparation==nil,!penActive else {throw retry}
            if let failure=connection.failure {throw failure}
            for tile in tiles where tile.live {tile.capture()}
            if let stamp,stamp==connection.acknowledged,!connection.pending,
               !hasPendingInk,encoding.isEmpty,versions==snapshot {
                confirmed=true
                return
            }
            if firstMiss==nil {
                if versions != snapshot {firstMiss = .revision}
                else if stamp != connection.acknowledged {firstMiss = .acknowledgement}
                else {firstMiss=unsettledSave ?? .unknown}
            }
        }
        throw retry
    }

    @objc func suspended(){
        guard entry != .leaving else {return}
        // Returning to the same drawing and ACK cannot renew a destructive
        // choice. Leave the pending inputs and normal background drain intact.
        if let issue=connection.saveIssue {issue.exitGeneration &+= 1}
        lasso.clear()
        stopExamTicks()
        questionClock.pause()
        wheel?.hide(animated:false)
        remember()
        guard let id=paper?.scope,(safeSave?.token ?? .invalid) == .invalid,!disconnected else {return}
        // UIKit may reuse identifiers. A delayed callback belongs to this
        // suspension only, and may cancel only its original preparation.
        let owner=UUID(),preparation=batchPreparation,session=inkSession
        let token=UIApplication.shared.beginBackgroundTask(withName:"YuStudy.save") { [weak self] in
            Task { @MainActor in
                guard let self,self.safeSave?.owner==owner else {return}
                if self.batchPreparation==preparation {self.batchPreparation?.cancel()}
                self.finishBackground(owner)
            }
        }
        safeSave=(owner,token)
        captureForSave(id)
        Task { [weak self] in
            guard let self,self.safeSave?.owner==owner else {return}
            do {try await self.drainSave(id,session:session,batchPreparation:preparation,owner:owner)}
            catch {if self.safeSave?.owner==owner {self.saveState()}}
            self.finishBackground(owner)
        }
    }
    func finishBackground(_ owner:UUID) {
        guard let save=safeSave,save.owner==owner else {return}
        safeSave=nil
        if save.token != .invalid {UIApplication.shared.endBackgroundTask(save.token)}
    }
    @objc func activated(){
        tickExam()
        resumeClock()
        if presentedViewController==nil { becomeFirstResponder();saveState() }
    }
    // Dismissing the alert or cancelling discard does not acknowledge any writes.
    func claimSaveNotice(requested:Bool)->Bool {
        guard connection.failure != nil,presentedViewController==nil,!busy,!penActive,!disconnected,
              !issueVisible || requested else {return false}
        issueVisible=true
        bar.promptedSave=nil
        return true
    }
    private var recoveryHint:String {
        "저장되지 않았어요. 상단 더 보기(!)에서 ‘저장 문제 및 복구’를 선택해 주세요."
    }
    // Closing or grading asks for a safe save, not a second recovery sheet.
    func requestFailedSaveRecovery()->Bool {
        guard !disconnected,connection.failure != nil else {return false}
        #if SIM_CHECK
        connection.saveIssue?.recoveryRequest?()
        #endif
        if !issueVisible {saveState()}
        else if presentedViewController==nil { _=explainUnresolvedSave() }
        return true
    }
    func explainUnresolvedSave(forGrade:Bool=false)->Bool {
        guard !disconnected,let status=saveStatus else {return false}
        bar.refresh()
        if connection.failure != nil && !issueVisible {saveState();return true}
        if status.issue.blockedByInk,status.action == .recheck {
            // A late publication can now take the normal grade barrier.
            guard hasPendingInk else {return false}
            recheckSave(status,forGrade:forGrade)
            return true
        }
        if status.action == .wait && connection.inkHandoff==nil {
            notifySave("저장 상태를 확인하고 있어요. 잠시만 기다려 주세요.")
            return true
        }
        guard bar.promptedSave !== status.issue else {return true}
        bar.promptedSave=status.issue
        notifySave(connection.failure==nil ? "더 보기에서 ‘저장 다시 확인’을 눌러 주세요.":recoveryHint)
        return true
    }
    private func notifySave(_ text:String){
        guard toast.isHidden || toast.alpha==0 || toast.text != text else {return}
        notify(text)
    }
    // After answer-only grading a late publication can finish while the
    // reader stays open. One quiet flush per idle transition. A new stroke,
    // round change, suspension or failure invalidates it. Never auto-close.
    func confirmLateInkIfIdle(){
        guard lateInkCheck==nil,entry == .visible,let s=paper,s.graded,
              let issue=connection.saveIssue,issue.blockedByInk,
              !busy,!disconnected,!penActive,unsettledSave==nil,
              safeSave==nil,connection.canRecheck(self) else {return}
        let session=inkSession,stamp=connection.acknowledged,epoch=issue.exitGeneration
        let savedVersions=versions
        lateInkCheck=Task { [weak self] in
            guard let self else {return}
            defer {if self.inkSession==session {self.lateInkCheck=nil}}
            let valid: @MainActor ()->Bool = {
                !Task.isCancelled && self.entry == .visible && self.onExit != nil &&
                self.inkSession==session && self.paper?.scope==s.scope && self.paper?.graded==true &&
                self.connection.saveIssue === issue && issue.exitGeneration==epoch &&
                self.connection.acknowledged==stamp && self.versions==savedVersions &&
                self.connection.canRecheck(self) && !self.busy && !self.disconnected &&
                !self.penActive && self.safeSave==nil && self.batchPreparation==nil &&
                self.unsettledSave==nil && UIApplication.shared.applicationState == .active
            }
            guard valid() else {return}
            for tile in self.tiles where tile.live {tile.capture()}
            guard valid(),let ack=try? await self.connection.flush(s.scope,current:valid),
                  ack==stamp,valid() else {return}
            for tile in self.tiles where tile.live {tile.capture()}
            if valid() {self.connection.clearIssue();self.bar.refresh()}
        }
    }
    func saveState(requested:Bool=false){
        // Let an active stroke finish before pausing input. Never discard it.
        if !penActive && !busy {paperArea.isUserInteractionEnabled = connection.failure==nil}
        guard let failure=connection.failure else {
            // retry() clears failure to let the pump run. Keep the notice
            // latched through the final flush, including a failed retry.
            guard !busy else {return}
            if issueVisible || bar.hasSaveMenu || connection.saveIssue != nil {
                issueVisible=false
                bar.refresh()
                confirmLateInkIfIdle()
            }
            return
        }
        // Refresh the recovery menu even if another sheet is still dismissing.
        // One automatic presentation per failed save. Returning from a picker,
        // becoming active or finishing a background drain isn't a new attempt.
        bar.refresh()
        guard viewIfLoaded?.window != nil,UIApplication.shared.applicationState == .active,
              let displayed=saveStatus,claimSaveNotice(requested:requested) else {return}
        let handoff=connection.inkHandoff != nil
        let reversible=connection.failedEdit.flatMap { reversalTarget($0) != nil ? $0:nil }
        let advice=reversible != nil
            ? "답안과 다른 쪽은 그대로 두고 저장하지 못한 필기 변경 한 건만 되돌릴 수 있어요."
            : "화면을 유지한 채 저장을 다시 시도할 수 있어요."
        let a=UIAlertController(title:"자동 저장이 멈췄어요",message:reason(failure)+"\n\n"+advice+"\n상단 더 보기(!)에서 ‘저장 문제 및 복구’를 다시 열 수 있어요. PDF는 표시된 내용만 담고, 복구 JSON은 앱에서 가져올 수 없어요.",preferredStyle:.alert)
        a.addAction(UIAlertAction(title:"돌아가기",style:.cancel))
        if let edit=reversible {
            a.addAction(UIAlertAction(title:"\(edit.page)쪽 필기 변경 취소…",style:.default){[weak self] _ in
                self?.confirmInkReversal(edit)
            })
        }
        a.addAction(UIAlertAction(title:"필기 PDF 저장",style:.default){[weak self] _ in self?.exportPDF()})
        a.addAction(UIAlertAction(title:"복구용 데이터 보관",style:.default){[weak self] _ in self?.shareRecovery()})
        let retry=UIAlertAction(title:"저장 다시 시도",style:.default){[weak self] _ in
            self?.runSaveCommand(displayed,handoff:handoff)
        }
        retry.isEnabled=displayed.action != .wait || handoff
        a.addAction(retry)
        let discardScope=paper?.scope
        a.addAction(UIAlertAction(title:"마지막 저장 상태로 나가기",style:.destructive){[weak self] _ in
            guard let self,self.connection.saveIssue === displayed.issue else {return}
            guard let consent=FailedSaveExit(self,issue:displayed.issue) else {
                self.notify("마지막 필기를 확인하지 못해 화면을 유지했어요.")
                return
            }
            let confirm=UIAlertController(title:"저장하지 못한 변경을 포기할까요?",message:"아직 저장되지 않은 필기와 답은 사라져요. 이미 저장된 변경은 유지돼요. PDF와 복구 JSON은 편집 가능한 백업이 아니에요.",preferredStyle:.alert)
            confirm.addAction(UIAlertAction(title:"취소",style:.cancel))
            confirm.addAction(UIAlertAction(title:"나가기",style:.destructive){[weak self] _ in
                guard let self,let scope=discardScope,!scope.isEmpty,self.paper?.scope==scope,
                      consent.current(self),
                      (self.connection.inkHandoff?.scope ?? scope)==scope,
                      !self.busy,!self.penActive,!self.disconnected,self.onExit != nil,
                      self.connection.failure != nil,!self.connection.discarding,self.connection.ownsBoard(self) else {return}
                self.setBusy(true,"진행 중인 저장 확인 중",keepSelection:true)
                self.connection.settleForDiscard { [weak self] settled in
                    guard let self,!self.disconnected,self.onExit != nil else {return false}
                    guard settled,self.connection.ownsBoard(self),self.paper?.scope==scope,
                          consent.current(self),
                          !self.penActive,self.connection.failure != nil else {
                        self.setBusy(false)
                        self.notify("저장 상태를 확인하지 못해 화면을 유지했어요.")
                        return false
                    }
                    for t in self.encoding.values {t.cancel()}
                    self.encoding.removeAll()
                    // The new round is untouched. Only the old, explicitly
                    // declined native tail is abandoned. Never discard a
                    // different scope's saved data.
                    self.exit("close",discardScope:self.connection.inkHandoff==nil ? scope:nil)
                    return true
                }
            })
            self.present(confirm,animated:true)
        })
        present(a,animated:true)
    }
    func reason(_ error:Error)->String {
        if let value=error as? StudyError {return value.localizedDescription}
        if error is DecodingError {return "시험지 정보의 형식을 확인해 주세요."}
        return "서재에서 원본과 기기의 저장 공간을 확인해 주세요."
    }
    func showError(_ error:Error,forGrade:Bool=false) {
        #if SIM_CHECK
        print("board",String(describing:error))
        #endif
        if connection.failure != nil {
            saveState()
            if issueVisible && presentedViewController==nil { _=explainUnresolvedSave() }
            return
        }
        if connection.saveIssue != nil {bar.refresh()}
        if viewIfLoaded?.window != nil,connection.saveIssue?.blockedByInk==true,hasPendingInk {
            if !offerPendingInk(forGrade:forGrade) {
                notifySave("마지막 필기를 아직 확인하지 못했어요. ‘더 보기’에서 저장을 다시 확인해 주세요.")
            }
            return
        }
        notifySave(reason(error))
    }
    func renderError(_ page:Int){
        if !renderReported {renderReported=true;notify("\(page)쪽을 불러오지 못했어요. 원본을 확인해 주세요.")}
    }
    func notify(_ text:String){
        toastWork?.cancel()
        toast.text=text
        toast.isHidden=false;toast.alpha=1
        positionToast()
        let task=DispatchWorkItem { [weak self] in
            guard let self else {return}
            UIView.animate(withDuration:PaperStyle.speed,animations:{self.toast.alpha=0},completion:{_ in self.toast.isHidden=self.toast.alpha==0})
        }
        toastWork=task;DispatchQueue.main.asyncAfter(deadline:.now()+2.8,execute:task)
        UIAccessibility.post(notification:.announcement,argument:text)
    }
    func positionToast(){
        let size=toast.sizeThatFits(CGSize(width:max(120,min(425,stage.bounds.width-62)),height:128))
        let h=size.height+23
        toast.frame=CGRect(x:stage.frame.midX-size.width/2-18,y:stage.frame.maxY-h-39,width:size.width+36,height:h)
    }
}

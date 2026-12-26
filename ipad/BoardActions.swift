import UIKit
import PencilKit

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
    func actions()->UIMenu{
        guard let s=paper else {return UIMenu(children:[])}
        var rows=[UIMenuElement]()
        if connection.failure != nil {rows.append(menuAction("저장 다시 시도","arrow.clockwise"){ $0.connection.retry() })}
        if !s.locked {
            rows.append(menuAction("선지 번호로 답 입력","checkmark.circle",active:pens.automatic){ $0.setLink(!$0.pens.automatic) })
        }
        rows.append(menuAction("필기 표시","pencil.tip",active:showInk){$0.toggleInk()})
        if s.graded {rows.append(menuAction("채점 표시","eye",active:showResults){$0.showResults.toggle();$0.refresh()})}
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
        let text="선지 연동에서는 검정·하늘색 펜으로 선지 번호를 누르거나 짧게 체크해요. 선택한 번호를 다시 누르면 해제돼요. 문항 번호는 채점 전에는 △, 채점 후에는 해설을 열어요. 채점할 때 비워 둔 답은 오답으로 기록돼요.\n\n선지 연동을 끄면 OMR에서만 마킹해요. 선택한 도구를 다시 누르면 굵기를, 선택한 색을 다시 누르면 색상과 스타일을 바꿀 수 있어요. 그은 선의 끝에서 잠깐 멈추면 직선이 돼요. 펜을 떼기 전에 끝을 움직여 길이와 각도를 맞춰요. 올가미를 다시 누르면 선택 모양과 대상을 바꿔요. 필기를 감싸면 편집 메뉴가 열려요. 선택을 끌어 옮기고, 복사한 필기는 빈 곳을 눌러 붙여넣어요. 한 손가락으로 시험지를 옮겨요. 두 손가락으로 왼쪽이나 오른쪽으로 밀면 쪽이 넘어가고, 벌리거나 오므리면 확대·축소해요. 손가락으로 두 번 탭하면 한 단을 크게 보거나 원래 크기로 돌아와요.\n\n펜슬 두 번 탭은 지우개와 검정 펜 전환, 펜슬 쥐기는 도구 팔레트예요."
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
        if pen == .yellow && wheel != nil {pens.pick(InkPalette.yellow,marker:true)}
        else {pens.tool=pen}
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
    func penDidEnd(){penActive=false}
    private func push(_ value:BoardEdit) {
        futureEdits.removeAll(keepingCapacity:true)
        recentEdits.append(value)
        if recentEdits.count>55 {recentEdits.removeFirst()}
        bar.strip.update()
        currentBrush?.update()
    }
    func travel(redo:Bool){
        guard !busy,!penActive,!disconnected else {return}
        lasso.clear()
        guard let handle = redo ? futureEdits.popLast():recentEdits.popLast() else {return}
        if redo {recentEdits.append(handle)} else {futureEdits.append(handle)}
        switch handle {
        case let .pen(changes):
            if !showInk {toggleInk()}
            for c in changes {replaceInk(c.page,redo ? c.after:c.before)}
            let pages=Set(changes.map(\.page))
            if let p=changes.first?.page,!tiles.contains(where:{pages.contains($0.page) && $0.live}) {scrollToPage(p)}
        case let .pick(n,before,after):
            if canMark {mark(n,redo ? after:before)}
        }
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
        guard !disconnected,tiles.contains(where:{$0===origin}) else {return}
        let old=sheetInk(page)
        guard old.drawing != value else {return}
        if lasso.hasSelection {lasso.clear()}
        commitInk([page:old.replacing(value)])
    }
    // A lasso crossing a page boundary is one undoable user action.
    @discardableResult func commitInk(_ states:[Int:InkStack])->Bool {
        guard !disconnected,let geometry,!states.isEmpty,
              states.keys.allSatisfy({$0>0 && $0<geometry.pages.count}) else {return false}
        let edits=states.keys.sorted().compactMap { p -> InkChange? in
            let before=sheetInk(p)
            guard let after=states[p],after != before else {return nil}
            return InkChange(page:p,before:before,after:after)
        }
        guard !edits.isEmpty else {return false}
        push(.pen(edits))
        for e in edits {replaceInk(e.page,e.after)}
        return true
    }
    func clearPage(){
        guard let s=paper,!penActive,!busy else {return}
        lasso.clear()
        let keys=s.topic ? Set(tiles.map(\.page)) : Set([activePage])
        let used=keys.filter{drawings[$0]?.strokes.isEmpty==false}
        let edited=commitInk(Dictionary(uniqueKeysWithValues:used.map{($0,InkStack())}))
        notify(edited ? "필기만 지웠어요. 실행 취소로 되돌릴 수 있어요.":"지울 필기가 없어요.")
    }
    private func replaceInk(_ page:Int,_ state:InkStack) {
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
        let size=geometry.pages[page]
        encoding[page]?.cancel()
        encoding[page]=Task { [weak self] in
            // Coalesce the multiple PencilKit changes from a single stroke;
            // navigation and backgrounding explicitly wait for the last one.
            try? await Task.sleep(nanoseconds:95_000_000)
            guard !Task.isCancelled else {return}
            let (pk,lines)=await Task.detached(priority:.userInitiated){ InkCodec.encode(value,size:size) }.value
            guard !Task.isCancelled,let self,self.versions[page]==stamp,self.paper?.scope==s.scope else {return}
            var args:[String:Any]=["scope":s.scope,"page":page,"strokes":lines.map(\.dictionary),"pencilKit":pk]
            if !pk.isEmpty,let rows=state.rows {args["inkStack"]=rows}
            self.connection.send("ink",args,replace:"i\(page)")
            self.encoding[page]=nil
        }
    }
    func flush(_ scope:String) async throws {
        if paper?.scope==scope {queueClock()}
        for tile in tiles where tile.live {tile.capture()}
        while !encoding.isEmpty {
            let tasks=Array(encoding.values)
            for task in tasks {await task.value}
        }
        try await connection.flush(scope)
    }

    @objc func suspended(){
        lasso.clear()
        stopExamTicks()
        questionClock.pause()
        wheel?.hide(animated:false)
        remember()
        guard let id=paper?.scope,safeSave == .invalid,!disconnected else {return}
        safeSave=UIApplication.shared.beginBackgroundTask(withName:"YuStudy.save") { [weak self] in
            Task { @MainActor in self?.finishBackground() }
        }
        Task { [weak self] in
            guard let self else {return}
            do {try await self.flush(id)} catch { self.saveState() }
            self.finishBackground()
        }
    }
    private func finishBackground() {
        guard safeSave != .invalid else {return}
        let token=safeSave;safeSave = .invalid
        UIApplication.shared.endBackgroundTask(token)
    }
    @objc func activated(){
        tickExam()
        resumeClock()
        if presentedViewController==nil { becomeFirstResponder();saveState() }
    }
    func saveState(){
        guard connection.failure != nil else {
            if issueVisible || bar.detail.text=="저장 확인 필요" {issueVisible=false;bar.refresh()}
            return
        }
        guard presentedViewController==nil,!busy,!disconnected,!issueVisible else {return}
        issueVisible=true
        bar.refresh()
        let a=UIAlertController(title:"자동 저장이 멈췄어요",message:"저장되지 않은 필기가 있어요. 이 화면을 유지하고 다시 저장해 주세요.\n\n"+reason(connection.failure!),preferredStyle:.alert)
        a.addAction(UIAlertAction(title:"돌아가기",style:.cancel){[weak self] _ in self?.issueVisible=false})
        a.addAction(UIAlertAction(title:"필기 PDF 저장",style:.default){[weak self] _ in self?.issueVisible=false;self?.exportPDF()})
        a.addAction(UIAlertAction(title:"복구용 데이터 보관",style:.default){[weak self] _ in self?.issueVisible=false;self?.shareRecovery()})
        a.addAction(UIAlertAction(title:"저장 다시 시도",style:.default){[weak self] _ in self?.issueVisible=false;self?.connection.retry()})
        a.addAction(UIAlertAction(title:"마지막 저장 상태로 나가기",style:.destructive){[weak self] _ in
            guard let self else {return}
            self.issueVisible=false
            let confirm=UIAlertController(title:"저장하지 못한 변경을 포기할까요?",message:"마지막 저장 이후의 필기와 답은 사라져요. 보관하려면 취소하고 필기 PDF를 저장해 주세요.",preferredStyle:.alert)
            confirm.addAction(UIAlertAction(title:"취소",style:.cancel))
            confirm.addAction(UIAlertAction(title:"나가기",style:.destructive){[weak self] _ in
                guard let self,self.connection.failure != nil else {return}
                for t in self.encoding.values {t.cancel()}
                self.encoding.removeAll()
                self.exit("close")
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
    func showError(_ error:Error) {
        #if SIM_CHECK
        print("board",String(describing:error))
        #endif
        if let failure=connection.failure {notify(reason(failure));saveState();return}
        notify(reason(error))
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

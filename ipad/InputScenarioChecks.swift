#if SIM_CHECK
import UIKit
import PencilKit

extension StudyController {
    // Called before the normal -FingerTests seed. Only the explicit resume
    // case may inspect a database left by a terminated process.
    func runInputScenario(movingPages:(BoardController)->[Int]) async throws ->Bool {
        let args=ProcessInfo.processInfo.arguments
        guard args.contains("-FingerTests") else {return false}
        if args.contains("-ContentEnglish") || args.contains("-ContentResume") {
            let others=["-RecordedRounds","-RecordedResume","-RoundTests","-PairProbe","-LassoProbe","-SaveAlertProbe","-MovingInkProbe"]
            guard args.contains("-ContentEnglish"),args.contains("-RouteProbe"),
                  !others.contains(where:{args.contains($0)}),
                  let key=ProcessInfo.processInfo.environment["CONTENT_RUN"],let run=UUID(uuidString:key)
            else {throw StudyError("invalid English scenario")}
            try await observeEnglish(run,resume:args.contains("-ContentResume"))
            return true
        }
        if args.contains("-RecordedRounds") {
            let resume=args.contains("-RecordedResume")
            let key=ProcessInfo.processInfo.environment["ROUND_LANDSCAPE_RUN"]
            let run=key.flatMap {UUID(uuidString:$0)}
            let landscape=args.contains("-RecordedLandscape")
            guard !roundHostLost,(landscape ? run != nil : key==nil) else {throw StudyError("recorded reader restarted")}
            let result=try await script("""
                const probe=await import(new URL('check.js',document.baseURI).href);
                return await probe.recordedRounds(\(resume),'\(run?.uuidString ?? "")');
                """)
            guard !roundHostLost,result==(resume ? "reopened":"ready") else {throw StudyError("round entry")}
            note("touch","recorded rounds "+result)
            return true
        }
        let alert=args.contains("-SaveAlertProbe"),move=args.contains("-MovingInkProbe")
        guard alert || move else {return false}
        guard alert != move,args.contains("-RouteProbe") else {throw StudyError("invalid input scenario")}
        _=try await script("return (await import(new URL('check.js',document.baseURI).href)).seed()")
        let b=try await begin()
        b.paperArea.panGestureRecognizer.minimumNumberOfTouches=2
        b.paperArea.accessibilityIdentifier="paper"
        b.bar.extra.accessibilityIdentifier="input-more"
        b.select(.black)
        b.answer(1,3,blue:true,fromPanel:true)
        guard let paper=b.paper,paper[1].choice==3,let tile=b.tiles.first(where:{$0.page==1}),
              tile.live,tile.canvas != nil else {throw StudyError("missing input page")}
        try await b.flush(paper.scope)
        if alert {
            try await observeSaveAlert(b,tile,paper)
        } else {
            try await observeInkMove(b,tile,paper,movingPages)
        }
        return true
    }

    // No begin(), skipChoice, forced scrolling or injected pen events. The UI
    // runner opens the selected round and supplies every navigation and answer.
    private func observeEnglish(_ run:UUID,resume:Bool) async throws {
        let start=try await script("""
            const probe=await import(new URL('check.js',document.baseURI).href);
            return await probe.contentEnglish('\(run.uuidString)',\(resume));
            """)
        guard start=="ready" else {throw StudyError("English fixture")}
        let deadline=ProcessInfo.processInfo.systemUptime+90
        while !(presentedViewController is BoardController),ProcessInfo.processInfo.systemUptime<deadline {
            try await Task.sleep(nanoseconds:65_000_000)
        }
        guard let b=presentedViewController as? BoardController else {throw StudyError("English reader")}
        let area=b.paperArea
        var phase="open"
        defer {if phase != "complete" {area.accessibilityValue="c60-failed-"+phase}}
        try await wait("English paper"){b.entry == .visible && !b.busy}
        guard let paper=b.paper,paper.count==20,paper.sourceCount==4,b.tiles.map(\.page)==[1,2,3,4],
              paper.targets.count==101,paper.pages.isEmpty,paper.locked==resume,paper.graded==resume
        else {throw StudyError("English round identity")}
        area.accessibilityIdentifier="paper"
        b.pageBadge.accessibilityIdentifier="zoom"
        let identity=String(decoding:try JSONEncoder().encode([paper.scope,paper.hash]),as:UTF8.self)
        let status=try await script("return await window.englishAttach(...\(identity))")
        func clean()->Bool {
            b.paper?.scope==paper.scope && b.paper?.hash==paper.hash &&
            b.versions.isEmpty && !b.hasPendingInk && !b.penActive &&
            b.drawings.values.allSatisfy{$0.strokes.isEmpty} &&
            b.tiles.allSatisfy{$0.canvas?.drawing.strokes.isEmpty != false} && b.connection.failure==nil
        }
        func scored()->Bool {
            guard let s=b.paper,s.locked,s.graded,s.recordedWrong==20,s.picked==1,s.flagged==0,
                  s[1].choice==2,s[1].keys==[1],s[1].wrong,s[1].omitted != true else {return false}
            return (2...20).allSatisfy{s[$0].choice==0 && s[$0].wrong && s[$0].omitted==true}
        }
        if resume {
            guard status=="restored",clean(),scored() else {throw StudyError("English reopen")}
            area.accessibilityValue="c60-restored"
            phase="complete"
            return
        }
        guard status=="armed",clean(),inkTouchKind == .direct,paper.marks.isEmpty,paper.startPage==4,b.activePage==4,
              b.tiles.last?.imageReady==true,area.panGestureRecognizer.minimumNumberOfTouches==1
        else {throw StudyError("English empty round")}
        phase="hand"
        area.accessibilityValue="c60-start"
        func atRest()->Bool {!b.pinching && !area.isTracking && !area.isDragging && !area.isDecelerating && !area.isZooming}
        func hand()->Bool {
            b.pens.mode == .pan && b.tiles.allSatisfy{$0.canvas?.isUserInteractionEnabled != true}
        }
        try await waitForSaveGesture(b){hand() && atRest()}
        guard b.activePage==4,clean() else {throw StudyError("English pan start")}
        let fit=b.effectiveScale
        // A new sequence number acknowledges a settled movement, not a touch request.
        // Page 1 can still have most of its heading above the visible rect.
        func remaining()->CGFloat {area.contentOffset.y+area.contentInset.top}
        func unmarked()->Bool {
            hand() && clean() && b.paper?.picked==0 && b.paper?.flagged==0 && b.paper?.marks.isEmpty==true
        }
        phase="scroll-geometry"
        let height=area.bounds.height
        func panningOnly()->Bool {
            unmarked() && area.bounds.height==height && b.effectiveScale==fit
        }
        let extent=area.contentSize.height-height+area.contentInset.top+area.contentInset.bottom
        guard let h=Int32(exactly:height.rounded()),h>0,
              let d0=Int32(exactly:remaining().rounded()),d0>0,
              let maximum=Int32(exactly:extent.rounded()),d0<=maximum,remaining()<=extent
        else {throw StudyError("English invalid scroll geometry")}
        // One budget for the entire trip, independent of inertia. The same
        // rounded measurements are sent to XCTest and checked in the log.
        let denominator=41*Int(h)
        let limit=1+(50*Int(d0)+denominator-1)/denominator
        for step in 0..<limit {
            let start=remaining()
            phase="scroll-\(step)"
            guard panningOnly(),atRest(),
                  let distance=Int32(exactly:start.rounded()),distance>0,distance<=d0
            else {throw StudyError("English invalid scroll state")}
            area.accessibilityValue="c60-hand-\(step)-\(h)-\(distance)-\(limit)-\(maximum)"
            var moved=false
            try await waitForSaveGesture(b){
                if !panningOnly() || !remaining().isFinite {return true}
                if !atRest() || remaining().rounded() != start.rounded() {moved=true}
                return moved && atRest()
            }
            guard moved,atRest(),panningOnly(),
                  let left=Int32(exactly:remaining().rounded()),left>=0,left<distance,
                  left==0 || remaining()<start-1 else {
                phase="scroll-no-progress-\(step)"
                throw StudyError("English scroll stalled or changed input")
            }
            if left==0 {break}
        }
        phase="scroll-limit-\(Int(remaining().rounded()))"
        guard remaining().rounded()==0 else {throw StudyError("English heading still above viewport")}
        phase="first-image"
        try await waitForSaveGesture(b){
            hand() && atRest() && b.activePage==1 && remaining().rounded()==0 && b.tiles.first?.imageReady==true
        }
        guard panningOnly() else {throw StudyError("English scroll changed input")}
        phase="pinch"
        area.accessibilityValue="c60-top-\(Int(remaining().rounded()))-\(b.activePage)"
        try await waitForSaveGesture(b){hand() && atRest() && b.effectiveScale>fit*1.20}
        let zoom=Int((100*b.effectiveScale/b.fitScale).rounded())
        guard zoom>120,unmarked(),b.activePage==1 else {throw StudyError("English actual zoom")}
        phase="write"
        area.accessibilityValue="c60-zoom-\(zoom)"
        try await waitForSaveGesture(b){
            b.pens.mode == .write && b.pens.tool == .black && b.pens.automatic && atRest() && b.canMark
        }
        // Independent print coordinates, never the centre reported by a detected answer.
        guard let tile=b.tiles.first,tile.live,tile.imageReady,tile.canvas?.isUserInteractionEnabled==true,
              b.activePage==1,b.paper?.picked==0,clean() else {throw StudyError("English page visibility")}
        let printed=CGPoint(x:196,y:142)
        let point=CGPoint(x:printed.x*tile.size.width/600,y:printed.y*tile.size.height/800)
        let local=CGPoint(x:point.x-tile.region.minX,y:point.y-tile.region.minY)
        let p=tile.convert(local,to:area),box=area.bounds
        guard let hit=AnswerGesture.target(tile.anchors,point,size:tile.size,scale:b.effectiveScale),
              hit.page==1,hit.n==1,hit.choice==2,tile.bounds.contains(local),box.insetBy(dx:8,dy:8).contains(p),
              let window=area.window,let tapped=window.hitTest(area.convert(p,to:window),with:nil),tapped.isDescendant(of:tile)
        else {throw StudyError("English printed option outside visible paper")}
        let dx=Int((10000*(p.x-box.minX)/box.width).rounded()),dy=Int((10000*(p.y-box.minY)/box.height).rounded())
        phase="pick"
        area.accessibilityValue="c60-target-\(hit.n)-\(hit.choice)-\(Int(printed.x))-\(Int(printed.y))-\(dx)-\(dy)"
        try await waitForSaveGesture(b){b.paper?.picked==1 && !b.penActive}
        if b.hasPendingInk {phase="pick-pending-ink"}
        guard clean(),b.paper?[1].choice==2,b.paper?.flagged==0,b.paper?.graded==false
        else {throw StudyError("English printed answer")}
        phase="grade"
        area.accessibilityValue="c60-picked"
        try await waitForSaveGesture(b){b.paper?.graded==true && !b.busy}
        guard clean(),scored(),try await script("return await window.englishGraded()")=="graded"
        else {throw StudyError("English committed grade")}
        phase="close"
        area.accessibilityValue="c60-graded"
        try await waitForSaveGesture(b){b.viewIfLoaded?.window==nil}
        guard try await script("return await window.englishClosed()")=="closed"
        else {throw StudyError("English close")}
        phase="complete"
    }

    // Read the actual committed archive, never the queue or the last JS reply.
    private func storedInput(_ paper:Paper,count:Int) async throws ->PKDrawing {
        let scope=String(decoding:try JSONEncoder().encode(paper.scope),as:UTF8.self)
        let value=try await script("""
            const {pencilSaved}=await import(new URL('proof-src/ink-store.js',document.baseURI).href);
            const rows=await pencilSaved(\(scope),'\(paper.hash)');
            const row=rows.find(r=>r.page===1);
            if(rows.find(r=>r.page===0)?.marks?.[1]?.choice!==3)throw Error('recorded choice lost');
            if(!\(count)&&!row)return 'empty';
            if(!row?.revision||!row.pencilKit||row.strokes?.length!==\(count))throw Error('recorded ink mismatch');
            return row.pencilKit;
            """)
        if count==0 && value=="empty" {return PKDrawing()}
        guard let bytes=Data(base64Encoded:value) else {throw StudyError("invalid stored drawing")}
        let restored=try PKDrawing(data:bytes)
        guard restored.strokes.count==count else {throw StudyError("invalid stored stroke count")}
        return restored
    }

    // XCUITest may still be waiting for the menu to idle before sending a tap.
    // Bound only that human step. Never use this budget to drain or read a save.
    private func waitForSaveGesture(_ b:BoardController,_ observed:()->Bool) async throws {
        let deadline=ProcessInfo.processInfo.systemUptime+120
        while !b.disconnected && ProcessInfo.processInfo.systemUptime<deadline {
            if observed() {return}
            try await Task.sleep(nanoseconds:65_000_000)
        }
        throw StudyError("save gesture not observed")
    }

    private func observeSaveAlert(_ b:BoardController,_ tile:PaperTile,_ paper:Paper) async throws {
        let start=ProcessInfo.processInfo.systemUptime
        var phase="setup",finished=false
        var steps=[String]()
        func mark(_ name:String) {
            phase=name
            steps.append("\(name)=\(Int((ProcessInfo.processInfo.systemUptime-start)*1000))")
        }
        defer {
            if !finished {
                let elapsed=Int((ProcessInfo.processInfo.systemUptime-start)*1000)
                let state="save-failed-\(phase) ms=\(elapsed) busy=\(b.busy) pending=\(b.connection.pending) error=\(b.connection.failure != nil)"
                b.paperArea.accessibilityValue=state
                mark(state)
            }
            note("touch","save probe ms "+steps.joined(separator:" "))
        }
        // Reject exactly one live ink dispatch before it reaches the store.
        // The actual retry must go through the original function and commit.
        let install=try await script("""
            const dispatch=window.yuStudyPadDispatch;
            if(typeof dispatch!=='function')throw Error('missing dispatch');
            window.inputInkAttempts=0;
            window.yuStudyPadDispatch=async (token,op,data)=>{
              if(op==='ink'&&data.page===1){
                if(++window.inputInkAttempts===1)return '!:1쪽 필기 저장 시험';
                window.yuStudyPadDispatch=dispatch;
              }
              return dispatch(token,op,data);
            };
            return 'armed';
            """)
        guard install=="armed" else {throw StudyError("missing ink trap")}
        tile.addInk(InkCodec.stroke([CGPoint(x:230,y:220),CGPoint(x:310,y:220)],pen:.red,width:5))
        mark("automatic")
        try await wait("automatic save alert") {
            (b.presentedViewController as? UIAlertController)?.message?.contains("1쪽 필기 저장 시험")==true
        }
        let original=b.sheetInk(1)
        guard original.drawing.strokes.count==1 else {throw StudyError("missing pending stroke")}
        mark("return-input")
        try await waitForSaveGesture(b) {
            b.presentedViewController==nil || b.presentedViewController?.isBeingDismissed==true
        }
        mark("dismiss")
        try await wait("dismiss automatic save alert"){b.presentedViewController==nil}
        // Re-run the normal passive notification while the same failure is
        // outstanding. A second alert would block the next actual menu tap.
        b.saveState()
        b.saveState()
        guard b.presentedViewController==nil,b.connection.failure != nil,!b.paperArea.isUserInteractionEnabled,
              b.sheetInk(1)==original else {throw StudyError("repeated alert or lost drawing")}
        mark("empty-store")
        _=try await storedInput(paper,count:0)
        mark("menu-input")
        b.paperArea.accessibilityValue="save-dismissed-once"
        try await waitForSaveGesture(b) {
            b.presentedViewController is UIAlertController || b.busy || b.connection.failure==nil
        }
        mark("explicit")
        try await wait("explicit save alert"){
            (b.presentedViewController as? UIAlertController)?.message?.contains("1쪽 필기 저장 시험")==true
        }
        guard !b.busy,b.connection.failure != nil,b.issueVisible else {throw StudyError("early retry")}
        mark("retry-input")
        b.paperArea.accessibilityValue="save-awaiting-retry"
        try await waitForSaveGesture(b) {
            b.busy || b.connection.failure==nil || b.presentedViewController==nil ||
            b.presentedViewController?.isBeingDismissed==true
        }
        mark("drain")
        b.paperArea.accessibilityValue="save-retry-draining"
        try await wait("confirmed retry"){
            b.presentedViewController==nil && b.connection.failure==nil && !b.connection.pending &&
            !b.busy && b.encoding.isEmpty && b.paperArea.isUserInteractionEnabled
        }
        mark("readback")
        b.paperArea.accessibilityValue="save-retry-readback"
        let stored=try await storedInput(paper,count:1)
        let attempts=try await script("return String(window.inputInkAttempts)")
        mark(attempts=="2" ? "receipt":"attempt-count")
        guard attempts=="2",b.sheetInk(1)==original,!b.issueVisible,
              abs(stored.bounds.midX-original.drawing.bounds.midX)<1 else {throw StudyError("retry receipt")}
        note("touch","failed once, passive dismissal, explicit recovery, retry stored one stroke")
        mark("persisted")
        finished=true
        b.paperArea.accessibilityValue="save-retry-persisted"
    }

    private func observeInkMove(_ b:BoardController,_ tile:PaperTile,_ paper:Paper,
                                _ movingPages:(BoardController)->[Int]) async throws {
        b.lasso.options=LassoOptions(rectangle:true)
        let colors:[(Pen,CGFloat)]=[(.red,220),(.black,238),(.sky,256)]
        for (pen,y) in colors {
            tile.addInk(InkCodec.stroke([CGPoint(x:230,y:y),CGPoint(x:310,y:y)],pen:pen,width:5))
        }
        try await b.flush(paper.scope)
        let initial=try await storedInput(paper,count:3)
        let baseline=b.sheetInk(1),history=b.recentEdits.count
        guard let pad=tile.canvas,baseline.drawing.strokes.count==3 else {throw StudyError("missing lift")}
        let live=pad.drawing
        b.paperArea.accessibilityValue="lift-stored-start"
        try await wait("direct selection"){
            b.lasso.fragment?.drawing.strokes.count==3 && !b.penActive
        }
        b.paperArea.accessibilityValue="lift-selected"
        try await wait("direct movement"){b.penActive && movingPages(b)==[1]}
        // This must be observed from the application while XCUITest is
        // inside thenDragTo. A screenshot taken after the call is too late.
        guard tile.canvas === pad,pad.drawing==live,b.sheetInk(1)==baseline,
              b.recentEdits.count==history,let window=b.view.window else {throw StudyError("changed during movement")}
        var captured=false
        let frame=UIGraphicsImageRenderer(bounds:window.bounds).image { _ in
            captured=window.drawHierarchy(in:window.bounds,afterScreenUpdates:true)
        }
        guard captured,b.penActive,movingPages(b)==[1],let data=frame.pngData() else {throw StudyError("no live movement frame")}
        let dir=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
        try data.write(to:dir.appendingPathComponent("pad-input-moving.png"),options:.atomic)
        note("touch","direct lift while pointer held, original canvas and history unchanged")
        try await wait("release direct movement"){!b.penActive && b.recentEdits.count==history+1}
        try await b.flush(paper.scope)
        let moved=try await storedInput(paper,count:3)
        guard b.connection.failure==nil,tile.canvas === pad,
              abs(moved.bounds.midX-initial.bounds.midX-130)<6,
              abs(moved.bounds.midY-initial.bounds.midY)<6,
              abs(b.sheetInk(1).drawing.bounds.midX-moved.bounds.midX)<1 else {throw StudyError("direct lift landing")}
        note("touch","direct lift committed to IndexedDB")
        b.paperArea.accessibilityValue="lift-stored-end"
    }
}
#endif

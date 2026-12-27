#if SIM_CHECK
import UIKit
import PencilKit

extension StudyController {
    // Called before the normal -FingerTests seed. Only the explicit resume
    // case may inspect a database left by a terminated process.
    func runInputScenario(movingPages:(BoardController)->[Int]) async throws ->Bool {
        let args=ProcessInfo.processInfo.arguments
        guard args.contains("-FingerTests") else {return false}
        if args.contains("-RecordedRounds") {
            let resume=args.contains("-RecordedResume")
            let result=try await script("""
                const probe=await import(new URL('check.js',document.baseURI).href);
                return await probe.recordedRounds(\(resume));
                """)
            guard result==(resume ? "reopened":"ready") else {throw StudyError("round entry")}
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

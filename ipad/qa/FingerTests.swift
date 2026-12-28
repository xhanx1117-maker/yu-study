import XCTest

@MainActor final class FingerTests:XCTestCase {
    private let app=XCUIApplication()
    private func shot(_ label:String){
        let image=XCTAttachment(screenshot:XCUIScreen.main.screenshot())
        image.name=label
        image.lifetime = .keepAlways
        add(image)
    }
    private func settle(_ seconds:TimeInterval = 0.5){
        RunLoop.current.run(until:Date().addingTimeInterval(seconds))
    }
    private func percent()->Int {
        let value=app.buttons["zoom"].value as? String ?? ""
        return Int(value.split(separator:" ").last?.filter{$0.isNumber} ?? "") ?? 0
    }
    // The only substitution is .direct as the selected ink input type.
    // Use the PDF's known geometry rather than calling answer() or drawing
    // with a programmatic PKStroke.
    func testPencilRouting()throws{
        continueAfterFailure=false
        app.launchArguments=["-FingerTests","-RouteProbe","-AppleLanguages","(ko)","-AppleLocale","ko_KR"]
        XCUIDevice.shared.orientation = .landscapeRight
        app.launch()
        defer { app.terminate() }
        let omr=app.buttons["omr"]
        XCTAssertTrue(omr.waitForExistence(timeout:45))
        XCUIDevice.shared.orientation = .landscapeRight
        settle(1.1)
        let answer=app.buttons["choice.1.1"]
        if !answer.exists {omr.tap();settle()}
        XCTAssertTrue(answer.waitForExistence(timeout:6))
        let sheet=app.scrollViews["paper"]
        XCTAssertTrue(sheet.waitForExistence(timeout:6))
        let box=sheet.frame
        let z=(box.width-4)/1000
        func page(_ x:CGFloat,_ y:CGFloat)->XCUICoordinate {
            sheet.coordinate(withNormalizedOffset:CGVector(dx:(2+x*z)/box.width,dy:(2+y*z)/box.height))
        }
        print("Surrogate",box,z)
        page(79,199).tap();settle(0.33)
        shot("ink-pick")
        XCTAssertTrue(answer.isSelected)
        page(79,199).tap();settle(0.25)
        XCTAssertFalse(answer.isSelected)
        app.buttons["하늘색"].tap()
        page(79,253).tap();settle(0.25)
        let blue=app.buttons["choice.1.3"]
        XCTAssertTrue(blue.isSelected)
        page(156,158).press(forDuration:0.12,thenDragTo:page(319,157))
        settle(0.5)
        print("Surrogate draw",sheet.value ?? "nil",sheet.label)
        shot("ink-write")
        XCTAssertEqual(sheet.value as? String,"ink-1")
        app.buttons["빨강"].tap()
        page(79,226).press(forDuration:0.2,thenDragTo:page(108,214))
        settle(0.5)
        XCTAssertTrue(blue.isSelected)
        XCTAssertEqual(sheet.value as? String,"ink-2")
        app.buttons["undo"].tap()
        settle(0.3)
        XCTAssertEqual(sheet.value as? String,"ink-1")
        XCTAssertTrue(blue.isSelected)
        app.buttons["검정"].tap()
        shot("ink-end")
        // Crossing a distractor with either a note colour or a marker must
        // keep the selected answer. A tool change restores its own colour.
        let navy=app.buttons["남색"]
        navy.tap()
        page(79,226).press(forDuration:0.17,thenDragTo:page(116,214))
        settle()
        XCTAssertTrue(blue.isSelected)
        shot("ink-branch")
        XCTAssertEqual(sheet.value as? String,"ink-2")
        let marker=app.buttons["형광펜"]
        marker.tap()
        let green=app.buttons["초록"]
        XCTAssertTrue(green.waitForExistence(timeout:3))
        green.tap()
        page(79,199).press(forDuration:0.15,thenDragTo:page(286,200))
        settle()
        XCTAssertTrue(blue.isSelected)
        XCTAssertEqual(sheet.value as? String,"ink-3")
        shot("green-note")
        print("Marker width",sheet.label)
        // Cut the middle of the marker without touching the pen notes.
        // The same choice must stay selected through partial erase and undo.
        app.buttons["지우개"].tap()
        page(221,181).press(forDuration:0.15,thenDragTo:page(221,217))
        settle()
        shot("green-gap")
        XCTAssertTrue(blue.isSelected)
        app.buttons["undo"].tap()
        settle()
        XCTAssertTrue(blue.isSelected)
        XCTAssertEqual(sheet.value as? String,"ink-3")
        shot("green-back")
        let pen=app.buttons["펜"]
        pen.tap()
        XCTAssertTrue(navy.waitForExistence(timeout:3) && navy.isSelected)
        marker.tap()
        XCTAssertTrue(green.waitForExistence(timeout:3) && green.isSelected)
        green.tap()
        let grid=app.descendants(matching:.any).matching(identifier:"field.grid").firstMatch
        XCTAssertTrue(grid.waitForExistence(timeout:4))
        grid.coordinate(withNormalizedOffset:CGVector(dx:0.31,dy:0.73)).tap()
        settle()
        shot("picked-grid")
        app.buttons["컬러휠"].tap()
        let hue=app.descendants(matching:.any).matching(identifier:"field.wheel").firstMatch
        XCTAssertTrue(hue.waitForExistence(timeout:4))
        let c=hue.coordinate(withNormalizedOffset:CGVector(dx:0.5,dy:0.06))
        let f=hue.coordinate(withNormalizedOffset:CGVector(dx:0.77,dy:0.18))
        c.press(forDuration:0.1,thenDragTo:f)
        settle(0.3)
        hue.coordinate(withNormalizedOffset:CGVector(dx:0.6,dy:0.42)).tap()
        shot("changed-wheel")
        app.buttons["이 색상 저장"].tap()
        app.buttons["팔레트"].tap()
        settle()
        shot("custom-marker")
        app.coordinate(withNormalizedOffset:CGVector(dx:0.73,dy:0.43)).tap()
        settle()
        XCTAssertTrue(blue.isSelected)
        pen.tap()
        app.buttons["검정"].tap()
        page(153,350).press(forDuration:0.12,thenDragTo:page(349,353),withVelocity:.slow,thenHoldForDuration:0.86)
        settle(0.55)
        shot("ink-held")
        print("Held",sheet.label,sheet.value ?? "nil")
        XCTAssertTrue(sheet.label.hasPrefix("line saved "))
        XCTAssertEqual(sheet.value as? String,"ink-4")
        XCTAssertTrue(blue.isSelected)
        app.buttons["undo"].tap()
        settle()
        XCTAssertEqual(sheet.value as? String,"ink-3")

        // Submit one wrong answer and nineteen omissions, then touch the
        // printed question number. The source is 43,90 on the 1000-unit
        // page. The board reveals that row 62 points below the top.
        app.buttons["board-grade"].tap()
        let submit=app.alerts.buttons["그대로 채점"]
        XCTAssertTrue(submit.waitForExistence(timeout:5))
        submit.tap()
        settle(1.8)
        let stage=sheet.frame
        let fit=(stage.width-4)/1000
        let point=sheet.coordinate(withNormalizedOffset:CGVector(
            dx:(2+43*fit)/stage.width,dy:min(62,2+90*fit)/stage.height))
        shot("ink-graded")
        point.tap()
        let number=app.buttons["review-number"]
        guard number.waitForExistence(timeout:8) else {
            shot("missed-heading")
            XCTFail("The printed question number must open the same review")
            return
        }
        settle(1)
        XCTAssertTrue((number.value as? String)?.hasPrefix("1번,")==true)
        shot("ink-reading")
        app.buttons["review-next"].tap()
        settle(0.85)
        XCTAssertTrue((number.value as? String)?.hasPrefix("2번,")==true)
        shot("ink-next")
        app.buttons["review-close"].tap()
        settle(0.45)
        XCTAssertFalse(number.exists)
        XCTAssertTrue(sheet.exists)
    }
    func testTwoPageLassoOnCanvas()throws{
        continueAfterFailure=false
        app.launchArguments=["-FingerTests","-RouteProbe","-PairProbe","-AppleLanguages","(ko)","-AppleLocale","ko_KR"]
        XCUIDevice.shared.orientation = .landscapeRight
        app.launch()
        defer {app.terminate()}
        let sheet=app.scrollViews["paper"]
        XCTAssertTrue(sheet.waitForExistence(timeout:45))
        func requireStage(_ value:String) {
            let ready=XCTNSPredicateExpectation(predicate:NSPredicate(format:"value == %@",value),object:sheet)
            XCTAssertEqual(XCTWaiter.wait(for:[ready],timeout:18),.completed,"missing "+value)
        }
        requireStage("pair-ready")
        XCTAssertEqual(percent(),76)
        let w=sheet.frame.width,h=sheet.frame.height,z=(w-4)*0.76/1000
        func point(_ x:CGFloat,_ y:CGFloat)->XCUICoordinate {
            sheet.coordinate(withNormalizedOffset:CGVector(dx:0.5+x*z/w,dy:0.5+y*z/h))
        }
        point(-70,-36).press(forDuration:0.12,thenDragTo:point(48,-98))
        point(-70,39).press(forDuration:0.12,thenDragTo:point(48,94))
        requireStage("pair-saved-0")
        let lasso=app.buttons["올가미"]
        lasso.tap()
        XCTAssertTrue(lasso.isSelected)
        point(-158,-155).press(forDuration:0.11,thenDragTo:point(145,155))
        let remove=app.buttons["lasso.delete"]
        XCTAssertTrue(remove.waitForExistence(timeout:5))
        XCTAssertTrue(remove.isHittable)
        shot("two-page-selected")
        remove.tap()
        requireStage("pair-saved-1")
        shot("two-page-deleted")
        app.buttons["undo"].tap()
        requireStage("pair-saved-2")
        shot("two-page-restored")
    }
    func testLassoEditing()throws{
        continueAfterFailure=false
        app.launchArguments=["-FingerTests","-RouteProbe","-LassoProbe","-AppleLanguages","(ko)","-AppleLocale","ko_KR"]
        XCUIDevice.shared.orientation = .landscapeRight
        app.launch()
        defer {app.terminate()}
        let omr=app.buttons["omr"]
        XCTAssertTrue(omr.waitForExistence(timeout:45))
        settle(1)
        let answer=app.buttons["choice.1.3"]
        if !answer.exists {omr.tap();settle()}
        XCTAssertTrue(answer.waitForExistence(timeout:6))
        XCTAssertTrue(answer.isSelected)
        let sheet=app.scrollViews["paper"],lasso=app.buttons["올가미"]
        let w=sheet.frame.width,h=sheet.frame.height,z=(w-4)/1000
        func page(_ x:CGFloat,_ y:CGFloat)->XCUICoordinate {
            sheet.coordinate(withNormalizedOffset:CGVector(dx:(2+x*z)/w,dy:(2+y*z)/h))
        }
        XCTAssertEqual(sheet.value as? String,"ink-3")
        lasso.tap();settle()
        XCTAssertTrue(lasso.isSelected)
        lasso.tap()
        let rect=app.buttons["lasso.rectangle"]
        XCTAssertTrue(rect.waitForExistence(timeout:5))
        shot("lasso-settings")
        rect.tap()
        let writer=app.switches["손글씨"].firstMatch
        XCTAssertTrue(writer.waitForExistence(timeout:4))
        writer.tap()
        settle()
        shot("lasso-marker-only")
        app.coordinate(withNormalizedOffset:CGVector(dx:0.65,dy:0.63)).tap()
        settle()
        XCTAssertFalse(rect.exists)
        func sweep(){
            page(61,180).press(forDuration:0.11,thenDragTo:page(342,304))
            settle()
        }
        sweep()
        let remove=app.buttons["lasso.delete"]
        shot("lasso-edit")
        XCTAssertTrue(remove.waitForExistence(timeout:5))
        XCTAssertTrue(remove.isHittable)
        remove.tap();settle()
        XCTAssertFalse(app.alerts.firstMatch.exists)
        XCTAssertEqual(sheet.value as? String,"ink-2")
        XCTAssertTrue(answer.isSelected)
        shot("lasso-delete")
        app.buttons["undo"].tap();settle()
        XCTAssertEqual(sheet.value as? String,"ink-3")
        XCTAssertTrue(answer.isSelected)
        lasso.tap();settle()
        app.buttons["lasso.reset"].tap();settle()
        XCTAssertTrue(app.buttons["lasso.freeform"].isSelected)
        rect.tap()
        app.coordinate(withNormalizedOffset:CGVector(dx:0.65,dy:0.63)).tap()
        settle()
        sweep()
        XCTAssertTrue(remove.waitForExistence(timeout:4))
        app.buttons["lasso.duplicate"].tap();settle()
        XCTAssertEqual(sheet.value as? String,"ink-5")
        shot("lasso-copy")
        app.buttons["undo"].tap();settle()
        XCTAssertEqual(sheet.value as? String,"ink-3")
        sweep()
        let more=app.buttons["lasso.more"]
        XCTAssertTrue(more.waitForExistence(timeout:4))
        more.tap();settle()
        shot("lasso-more")
        XCTAssertFalse(app.keyboards.firstMatch.exists)
        let group=app.buttons["그룹화"]
        XCTAssertTrue(group.waitForExistence(timeout:5) && group.isHittable)
        app.buttons["스타일"].tap();settle()
        XCTAssertTrue(app.buttons["42%"].waitForExistence(timeout:4))
        XCTAssertFalse(app.keyboards.firstMatch.exists)
        shot("lasso-style")
        app.buttons["스타일"].tap();settle()
        app.buttons["레이어로 이동"].tap();settle()
        XCTAssertTrue(app.buttons["기본 레이어"].waitForExistence(timeout:4))
        shot("lasso-layers")
        app.buttons["레이어로 이동"].tap();settle()
        XCTAssertTrue(group.isHittable)
        group.tap();settle()
        XCTAssertTrue(answer.isSelected)
        XCTAssertTrue(more.exists)
        app.buttons["펜"].tap();settle()
        XCTAssertFalse(more.exists)
        XCTAssertTrue(answer.isSelected)

        // Use the real PencilKit bitmap eraser after a grouped selection.
        // Save via the top-right × and relaunch the very same attempt.
        app.buttons["지우개"].tap();settle()
        shot("gap-original")
        page(225,225).press(forDuration:0.15,thenDragTo:page(225,278))
        settle(0.65)
        XCTAssertTrue(answer.isSelected)
        shot("gap-erased")
        let dismiss=app.buttons["board-close"]
        dismiss.tap()
        // WebKit exposes aria-pressed buttons as switches on some iPadOS
        // versions. Find the exact visible control by its accessible name.
        let launch=app.webViews.firstMatch.descendants(matching:.any)
            .matching(NSPredicate(format:"label == %@","필기 이어 풀기 · 저장한 필기 답안 20문항 중 1개")).firstMatch
        XCTAssertTrue(launch.waitForExistence(timeout:12))
        settle(0.75)
        shot("paper-return")
        launch.tap()
        XCTAssertTrue(dismiss.waitForExistence(timeout:12))
        settle(1.2)
        if !answer.exists {
            app.buttons.matching(NSPredicate(format:"label BEGINSWITH %@","답안판 · ")).firstMatch.tap()
            settle()
        }
        XCTAssertTrue(answer.waitForExistence(timeout:6))
        XCTAssertTrue(answer.isSelected)
        shot("gap-reopened")
    }
    func testSwipeToDeleteRound()throws{
        continueAfterFailure=false
        app.launchArguments=["-FingerTests","-RoundTests","-AppleLanguages","(ko)","-AppleLocale","ko_KR"]
        XCUIDevice.shared.orientation = .landscapeRight
        app.launch()
        defer {app.terminate()}
        let web=app.webViews.firstMatch
        let add=web.buttons["새 회차"]
        XCTAssertTrue(add.waitForExistence(timeout:45))
        func round(_ n:Int)->XCUIElement {
            web.buttons.matching(NSPredicate(format:"label BEGINSWITH %@", "풀이 회차 "+String(n)+"회")).firstMatch
        }
        XCTAssertTrue(round(1).waitForExistence(timeout:8))
        for n in [2,3]{
            add.tap()
            XCTAssertTrue(round(n).waitForExistence(timeout:8))
        }
        settle()
        round(3).tap();settle()
        let item=web.descendants(matching:.any).matching(NSPredicate(format:"label BEGINSWITH %@", "3회 ·")).firstMatch
        XCTAssertTrue(item.waitForExistence(timeout:8))
        shot("rounds")
        let from=item.coordinate(withNormalizedOffset:CGVector(dx:0.8,dy:0.5))
        let to=item.coordinate(withNormalizedOffset:CGVector(dx:0.25,dy:0.5))
        from.press(forDuration:0.08,thenDragTo:to)
        settle()
        shot("round-swipe")
        let remove=web.buttons["3회 삭제"]
        XCTAssertTrue(remove.isHittable)
        remove.tap()
        XCTAssertTrue(round(2).waitForExistence(timeout:8))
        XCTAssertFalse(app.alerts.firstMatch.exists)
        XCTAssertFalse(round(3).exists)
        shot("round-after")
    }
    // Called only by a failing SaveAlertProbe assertion, never before a tap.
    private func saveProbeDetail() -> String {
        let paper=app.scrollViews["paper"]
        guard paper.exists,let status=paper.value as? String,status.hasPrefix("save-") else {
            return " (save probe unavailable)"
        }
        return " (observed "+status+")"
    }
    private func requireInput(_ value:String) {
        let sheet=app.scrollViews["paper"]
        let signal=XCTNSPredicateExpectation(predicate:NSPredicate(format:"value == %@",value),object:sheet)
        XCTAssertEqual(XCTWaiter.wait(for:[signal],timeout:18),.completed,
                       "missing "+value+(value.hasPrefix("save-") ? saveProbeDetail() : ""))
    }
    private func launchInput(_ flag:String) {
        continueAfterFailure=false
        app.launchArguments=["-FingerTests","-RouteProbe",flag,"-AppleLanguages","(ko)","-AppleLocale","ko_KR"]
        XCUIDevice.shared.orientation = .landscapeRight
        app.launch()
    }
    func testAutomaticSaveWarningAndRetry()throws{
        launchInput("-SaveAlertProbe")
        defer {app.terminate()}
        let warning=app.alerts["자동 저장이 멈췄어요"]
        XCTAssertTrue(warning.waitForExistence(timeout:45),saveProbeDetail())
        shot("save-warning")
        warning.buttons["돌아가기"].tap()
        requireInput("save-dismissed-once")
        XCTAssertFalse(app.alerts.firstMatch.exists)
        shot("save-preserved")
        app.buttons["input-more"].tap()
        let recovery=app.descendants(matching:.any).matching(NSPredicate(format:"label == %@","저장 문제 및 복구")).firstMatch
        XCTAssertTrue(recovery.waitForExistence(timeout:6),saveProbeDetail())
        recovery.tap()
        XCTAssertTrue(warning.waitForExistence(timeout:6),saveProbeDetail())
        shot("save-explicit")
        warning.buttons["저장 다시 시도"].tap()
        requireInput("save-retry-persisted")
        XCTAssertFalse(app.alerts.firstMatch.exists)
        shot("save-persisted")
    }
    func testMoveSelectedInkByTouch()throws{
        launchInput("-MovingInkProbe")
        defer {app.terminate()}
        let sheet=app.scrollViews["paper"]
        XCTAssertTrue(sheet.waitForExistence(timeout:45))
        requireInput("lift-stored-start")
        let w=sheet.frame.width,h=sheet.frame.height,z=(w-4)/1000
        func point(_ x:CGFloat,_ y:CGFloat)->XCUICoordinate {
            sheet.coordinate(withNormalizedOffset:CGVector(dx:(2+x*z)/w,dy:(2+y*z)/h))
        }
        app.buttons["올가미"].tap()
        point(205,190).press(forDuration:0.1,thenDragTo:point(332,291))
        requireInput("lift-selected")
        shot("lift-direct-selected")
        point(270,238).press(forDuration:0.1,thenDragTo:point(400,238),withVelocity:.slow,thenHoldForDuration:0)
        requireInput("lift-stored-end")
        shot("lift-direct-released")
    }
    private func removeRecordedRound(portrait:Bool){
        continueAfterFailure=false
        let suffix=portrait ? "portrait":"landscape"
        XCUIDevice.shared.orientation = portrait ? .portrait:.landscapeRight
        app.launchArguments=["-FingerTests","-RecordedRounds","-AppleLanguages","(ko)","-AppleLocale","ko_KR"]
        if !portrait {
            app.launchArguments.append("-RecordedLandscape")
            app.launchEnvironment["ROUND_LANDSCAPE_RUN"]=UUID().uuidString
        }
        app.launch()
        let web=app.webViews.firstMatch
        let hostLoss=app.descendants(matching:.any).matching(NSPredicate(format:"identifier BEGINSWITH %@","round-host-")).firstMatch
        func intact(_ stage:String)->Bool {
            guard !portrait,hostLoss.exists else {return true}
            print("round-lifecycle",stage,hostLoss.identifier)
            return false
        }
        defer {
            if app.state == .runningForeground {_=intact("exit")}
            app.terminate()
        }
        func active(_ number:Int,_ stage:String)->XCUIElement {
            let item=web.buttons.matching(NSPredicate(format:"label BEGINSWITH %@ AND label CONTAINS %@",
                "풀이 회차 "+String(number)+"회","[check-"+stage+"]")).firstMatch
            // Wake on a sticky native failure even if the reader no longer exists.
            let probe=portrait ? item:app.descendants(matching:.any).matching(NSPredicate(
                format:"(label BEGINSWITH %@ AND label CONTAINS %@) OR identifier BEGINSWITH %@",
                "풀이 회차 "+String(number)+"회","[check-"+stage+"]","round-host-")).firstMatch
            let appeared=probe.exists || probe.waitForExistence(timeout:45)
            XCTAssertTrue(intact(stage),"recorded reader navigation "+stage)
            XCTAssertTrue(appeared && item.exists,stage)
            let frame=web.frame
            XCTAssertEqual(frame.height>frame.width,portrait)
            print("recorded-round",suffix,stage,item.label)
            return item
        }
        let confirm=web.buttons["영구 삭제"]
        func prompt(_ trigger:XCUIElement){
            if !portrait {
                // Revalidate the actual button after the required screenshot.
                // An old match can have no hit point by the time a tap is sent.
                guard intact("before-menu"),trigger.exists else {return XCTFail("recorded reader departed")}
                let box=trigger.frame
                guard box.minX.isFinite,box.minY.isFinite,box.width.isFinite,box.height.isFinite,
                      !box.isEmpty,box.intersects(web.frame),trigger.isHittable else {
                    return XCTFail("recorded menu lost its hit point")
                }
                print("round-menu-hit",box)
            }
            trigger.tap()
            let row=web.descendants(matching:.any).matching(NSPredicate(format:"label BEGINSWITH %@", "3회 ·")).firstMatch
            let opened=row.exists || row.waitForExistence(timeout:6)
            XCTAssertTrue(intact("after-menu"),"recorded reader navigation during menu tap")
            XCTAssertTrue(opened)
            let from=row.coordinate(withNormalizedOffset:CGVector(dx:0.8,dy:0.5))
            let to=row.coordinate(withNormalizedOffset:CGVector(dx:0.25,dy:0.5))
            let remove=web.buttons["3회 삭제"]
            from.press(forDuration:0.08,thenDragTo:to)
            remove.tap()
            XCTAssertTrue(confirm.waitForExistence(timeout:8))
        }
        let initial=active(3,"ready")
        shot("round-"+suffix+"-ready")
        prompt(initial)
        shot("round-"+suffix+"-prompt")
        web.buttons["취소"].firstMatch.tap()
        let retained=active(3,"cancelled")
        XCTAssertFalse(confirm.exists)
        shot("round-"+suffix+"-cancelled")
        prompt(retained)
        confirm.tap()
        _=active(2,"deleted")
        XCTAssertFalse(confirm.exists)
        shot("round-"+suffix+"-deleted")
        XCTAssertTrue(intact("before-relaunch"),"recorded reader navigation before relaunch")
        app.terminate()
        app.launchArguments=app.launchArguments+["-RecordedResume"]
        app.launch()
        _=active(2,"reopened")
        shot("round-"+suffix+"-reopened")
        // A fresh, empty round still needs only one tap after the swipe.
        web.buttons["새 회차"].tap()
        let added=web.buttons.matching(NSPredicate(format:"label BEGINSWITH %@","풀이 회차 3회")).firstMatch
        XCTAssertTrue(added.waitForExistence(timeout:8))
        added.tap()
        let row=web.descendants(matching:.any).matching(NSPredicate(format:"label BEGINSWITH %@", "3회 ·")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout:6))
        let remove=web.buttons["3회 삭제"]
        let from=row.coordinate(withNormalizedOffset:CGVector(dx:0.8,dy:0.5))
        let to=row.coordinate(withNormalizedOffset:CGVector(dx:0.25,dy:0.5))
        from.press(forDuration:0.08,thenDragTo:to)
        remove.tap()
        let previous=web.buttons.matching(NSPredicate(format:"label BEGINSWITH %@","풀이 회차 2회")).firstMatch
        XCTAssertTrue(previous.waitForExistence(timeout:8))
        XCTAssertFalse(confirm.exists)
        XCTAssertFalse(added.exists)
        shot("round-"+suffix+"-blank")
        XCTAssertTrue(intact("blank"),"recorded reader navigation after reopening")
    }
    func testRecordedRoundLandscape()throws{
        removeRecordedRound(portrait:false)
    }
    func testRecordedRoundPortrait()throws{
        removeRecordedRound(portrait:true)
    }
    func testContentEnglishResume()throws{
        continueAfterFailure=false
        let start=ProcessInfo.processInfo.systemUptime
        func record(_ stage:String) {
            print("content60",stage,"ms",Int((ProcessInfo.processInfo.systemUptime-start)*1000))
        }
        let web=app.webViews.firstMatch,sheet=app.scrollViews["paper"]
        func round(_ stage:String)->XCUIElement {
            let button=web.buttons.matching(NSPredicate(format:"label BEGINSWITH %@ AND label ENDSWITH %@",
                "풀이 회차 3회","[c60-"+stage+"]")).firstMatch
            XCTAssertTrue(button.exists || button.waitForExistence(timeout:45),"content60 round "+stage)
            return button
        }
        func open(_ stage:String,_ name:String) {
            round(stage).tap()
            let row=web.descendants(matching:.any).matching(NSPredicate(format:"label BEGINSWITH %@","3회 ·")).firstMatch
            XCTAssertTrue(row.exists || row.waitForExistence(timeout:6))
            row.tap()
            let launch=web.descendants(matching:.any).matching(NSPredicate(format:"label BEGINSWITH %@",name)).firstMatch
            XCTAssertTrue(launch.exists || launch.waitForExistence(timeout:8))
            launch.tap()
        }
        @discardableResult func signal(_ prefix:String,orTop:Bool=false)->String {
            func reached(_ value:String)->Bool {value.hasPrefix(prefix) || (orTop && value=="c60-top")}
            if sheet.exists,let current=sheet.value as? String,reached(current) {return current}
            let match=NSPredicate(format:"value BEGINSWITH %@ OR value == %@ OR value BEGINSWITH %@",
                                  prefix,orTop ? "c60-top":prefix,"c60-failed-")
            let event=XCTNSPredicateExpectation(predicate:match,object:sheet)
            let result=XCTWaiter.wait(for:[event],timeout:18)
            let value=sheet.exists ? (sheet.value as? String ?? ""):""
            if value.hasPrefix("c60-failed-") {record(value)}
            if result != .completed {
                record("timeout-"+prefix+"-last-"+value)
                if app.alerts.firstMatch.exists {record("active-alert-"+app.alerts.firstMatch.label)}
            }
            XCTAssertEqual(result,.completed,"content60 missing "+prefix)
            XCTAssertTrue(reached(value),"content60 failed at "+prefix)
            return value
        }
        app.launchEnvironment["CONTENT_RUN"]=UUID().uuidString
        launchInput("-ContentEnglish")
        record("synthetic-start")
        open("ready","필기 풀이")
        XCTAssertTrue(sheet.waitForExistence(timeout:18))
        signal("c60-start")
        XCTAssertTrue(app.frame.width>app.frame.height)
        XCTAssertFalse(app.alerts.firstMatch.exists)
        XCTAssertTrue(app.buttons["답안판 · 0 / 20"].exists)
        XCTAssertTrue((app.buttons["zoom"].value as? String)?.hasPrefix("4 / 4 ")==true)
        record("round3-page4-empty")
        shot("c60-start-four")
        // The simulator routes direct touches to the pen. Pan with the
        // visible hand tool first so scrolling cannot create a PK stroke.
        app.buttons["손 도구"].tap()
        var progress=signal("c60-hand-0-")
        var lastDistance:CGFloat?
        for attempt in 1...5 {
            let fields=progress.split(separator:"-")
            guard fields.count==5,Int(fields[2])==attempt-1,let h=Int(fields[3]),let distance=Int(fields[4]),
                  h>0,distance>=3 else {return XCTFail("missing scroll measurement "+progress)}
            let remaining=CGFloat(distance)
            if let lastDistance {XCTAssertLessThan(remaining,lastDistance)}
            lastDistance=remaining
            // A default fast swipe traversed only 200 points on the 728-point
            // viewport. Use the clear central lane and shorten the final pull.
            let span=min(CGFloat(0.82),max(0.22,remaining/CGFloat(h)))
            let from=sheet.coordinate(withNormalizedOffset:CGVector(dx:0.5,dy:0.5-span/2))
            let to=sheet.coordinate(withNormalizedOffset:CGVector(dx:0.5,dy:0.5+span/2))
            print("english-scroll",attempt,h,distance,span)
            from.press(forDuration:0.05,thenDragTo:to,withVelocity:.fast,thenHoldForDuration:0)
            record("hand-swipe-"+String(attempt))
            progress=signal("c60-hand-\(attempt)-",orTop:true)
            if progress=="c60-top" {break}
        }
        XCTAssertEqual(progress,"c60-top")
        XCTAssertTrue((app.buttons["zoom"].value as? String)?.hasPrefix("1 / 4 ")==true)
        record("hand-page1")
        let initial=percent()
        XCTAssertGreaterThan(initial,0)
        sheet.pinch(withScale:2.18,velocity:1.9)
        let zoom=signal("c60-zoom-")
        let actual=percent()
        print("english-zoom",initial,actual,zoom)
        XCTAssertGreaterThan(actual,initial+20)
        XCTAssertEqual(zoom,"c60-zoom-"+String(actual))
        record("pinch-percent-"+String(actual))
        app.buttons["펜"].tap()
        let black=app.buttons["검정"]
        if !black.isSelected {black.tap()}
        let point=signal("c60-target-").split(separator:"-")
        guard point.count==4,let x=Int(point[2]),let y=Int(point[3]),
              (1..<10000).contains(x),(1..<10000).contains(y) else {return XCTFail("content60 print location")}
        sheet.coordinate(withNormalizedOffset:CGVector(dx:CGFloat(x)/10000,dy:CGFloat(y)/10000)).tap()
        signal("c60-picked")
        XCTAssertTrue(app.buttons["답안판 · 1 / 20"].exists)
        record("direct-pen-body-1-2-zero-ink")
        shot("c60-body-two")
        app.buttons["board-grade"].tap()
        let prompt=app.alerts["미응답 19문항"]
        XCTAssertTrue(prompt.waitForExistence(timeout:6))
        XCTAssertTrue(prompt.buttons["2번부터 이어 풀기"].exists)
        XCTAssertTrue(prompt.buttons["취소"].exists)
        XCTAssertTrue(prompt.buttons["그대로 채점"].exists)
        record("blanks-2-through-20")
        shot("c60-blanks")
        prompt.buttons["그대로 채점"].tap()
        signal("c60-graded")
        XCTAssertTrue(app.buttons["답안판 · 0점"].exists)
        record("grade-committed-once-wrong20-event1")
        app.buttons["board-close"].tap()
        _=round("closed")
        record("leave-acknowledged-prior-rounds-unchanged")
        app.terminate()
        app.launchArguments=app.launchArguments+["-ContentResume"]
        app.launch()
        open("resume","필기 보기 · 저장한 필기 답안 20문항 중 1개")
        let review=app.alerts.buttons["기존 기록 보기"]
        XCTAssertTrue(review.waitForExistence(timeout:18))
        review.tap()
        signal("c60-restored")
        XCTAssertTrue(app.buttons["답안판 · 0점"].exists)
        record("reopened-same-round-prior-rounds-unchanged")
        shot("c60-reopen")
        app.terminate()
    }
    func testTimerControls()throws{
        continueAfterFailure=false
        app.launchArguments=["-FingerTests","-AppleLanguages","(ko)","-AppleLocale","ko_KR"]
        XCUIDevice.shared.orientation = .portrait
        app.launch()
        defer { app.terminate() }
        let omr=app.buttons["omr"]
        XCTAssertTrue(omr.waitForExistence(timeout:45))
        settle(1)
        let clock=app.buttons["exam-countdown"]
        XCTAssertTrue(clock.waitForExistence(timeout:6))
        XCTAssertTrue(clock.isHittable)
        XCTAssertEqual(clock.label,"타이머 설정")
        let idle=clock.frame,omrFrame=omr.frame
        XCTAssertGreaterThanOrEqual(idle.width,44)
        XCTAssertLessThanOrEqual(idle.maxX,omrFrame.minX)
        shot("timer-idle")
        func selectRow(_ title:String){
            let item=app.descendants(matching:.any).matching(NSPredicate(format:"label == %@",title)).firstMatch
            XCTAssertTrue(item.waitForExistence(timeout:6),title)
            item.tap()
            settle()
        }
        clock.tap()
        let start=app.alerts.buttons["시작"]
        XCTAssertTrue(start.waitForExistence(timeout:6))
        shot("timer-setup")
        start.tap()
        XCTAssertTrue(clock.waitForExistence(timeout:6))
        settle(1.1)
        let bounds=clock.frame
        XCTAssertEqual(omr.frame,omrFrame)
        XCTAssertEqual(bounds.maxX,idle.maxX,accuracy:1)
        XCTAssertGreaterThan(bounds.width,idle.width)
        XCTAssertFalse(app.keyboards.firstMatch.exists, "The timer input must release the page after start")
        shot("timer-on")
        clock.tap();settle()
        shot("timer-menu")
        XCTAssertFalse(app.keyboards.firstMatch.exists, "Pause controls must not bring back the keyboard")
        selectRow("일시정지")
        XCTAssertFalse(app.keyboards.firstMatch.exists, "Keep the answer sheet available after pausing")
        shot("timer-paused")
        XCTAssertEqual(clock.frame,bounds)
        let paused=clock.value as? String ?? ""
        XCTAssertTrue(paused.contains("일시정지"))
        settle(1.2)
        XCTAssertEqual(clock.value as? String,paused)
        clock.tap();settle()
        shot("timer-resume")
        XCTAssertFalse(app.keyboards.firstMatch.exists, "Resume controls must not obscure questions with a keyboard")
        selectRow("이어하기")
        XCTAssertFalse((clock.value as? String ?? "").contains("일시정지"))
        clock.tap();settle()
        selectRow("초기화")
        let reset=app.alerts.buttons["초기화"]
        XCTAssertTrue(reset.waitForExistence(timeout:6))
        reset.tap();settle()
        XCTAssertTrue((clock.value as? String ?? "").contains("20:00"))
        clock.tap();settle()
        selectRow("시작")
        clock.tap();settle()
        selectRow("타이머 종료")
        let stop=app.alerts.buttons["종료"]
        XCTAssertTrue(stop.waitForExistence(timeout:6))
        shot("timer-stop")
        stop.tap();settle()
        XCTAssertTrue(clock.isHittable)
        XCTAssertEqual(clock.frame,idle)
        XCTAssertEqual(clock.label,"타이머 설정")
        XCTAssertEqual(omr.frame,omrFrame)
        clock.tap()
        let cancel=app.alerts.buttons["취소"]
        XCTAssertTrue(cancel.waitForExistence(timeout:6))
        cancel.tap();settle(1)
        XCTAssertFalse(app.keyboards.firstMatch.exists)
        XCTAssertTrue(clock.isHittable)
        XCTAssertEqual(clock.label,"타이머 설정")
        XCTAssertEqual(clock.frame,idle)
        XCTAssertTrue(omr.isHittable)
        shot("timer-cancelled")
    }
    func testWindowAndPinch()throws{
        continueAfterFailure=false
        app.launchArguments=["-FingerTests","-AppleLanguages","(ko)","-AppleLocale","ko_KR"]
        XCUIDevice.shared.orientation = .landscapeRight
        app.launch()
        let omr=app.buttons["omr"]
        guard omr.waitForExistence(timeout:45) else {
            shot("missing")
            XCTFail(String(app.debugDescription.suffix(2300)))
            return
        }
        settle(1)
        XCUIDevice.shared.orientation = .landscapeRight
        settle(1)
        let choice=app.buttons["choice.1.3"]
        if !choice.exists {omr.tap();settle()}
        XCTAssertTrue(choice.waitForExistence(timeout:6))
        choice.tap()
        settle(0.3)
        XCTAssertTrue(choice.isSelected)
        app.buttons["choice.2.1"].tap()
        settle(0.3)
        shot("landscape-omr")
        print("OMR",app.frame,omr.label)
        app.buttons["undo"].tap()
        XCTAssertFalse(app.buttons["choice.2.1"].isSelected)
        omr.tap()
        settle(0.6)
        XCTAssertFalse(choice.exists)
        let sheet=app.scrollViews["paper"]
        XCTAssertTrue(sheet.waitForExistence(timeout:6))
        print("Paper",sheet.frame)
        continueAfterFailure=true
        let initial=percent()
        sheet.pinch(withScale:2.05,velocity:1.9)
        settle(0.65)
        let big=percent()
        shot("pinch-out")
        print("Pinch open",initial,big)
        XCTAssertGreaterThan(big,initial+20)
        sheet.pinch(withScale:0.45,velocity:-1.7)
        settle(0.75)
        let small=percent()
        print("Pinch close",big,small)
        XCTAssertLessThan(small,big-15)
        let point=sheet.coordinate(withNormalizedOffset:CGVector(dx:0.26,dy:0.31))
        point.doubleTap()
        settle(0.55)
        let changed=percent()
        print("Double tap",small,changed)
        XCTAssertNotEqual(small,changed)
        shot("column")
        XCUIDevice.shared.orientation = .portrait
        settle(1.3)
        shot("portrait")
        XCUIDevice.shared.orientation = .portrait
        let start=percent()
        sheet.pinch(withScale:1.65,velocity:1.4)
        settle(0.8)
        let opened=percent()
        print("Pinch portrait",start,opened)
        XCTAssertGreaterThan(opened,start+15)
        sheet.pinch(withScale:0.55,velocity:-1.5)
        settle(0.85)
        print("Pinch portrait end",percent())
        XCTAssertLessThan(percent(),opened-15)
        sheet.swipeUp(velocity:.slow)
        settle()
        shot("scroll")
        omr.tap();settle()
        XCTAssertTrue(choice.waitForExistence(timeout:6))
        XCTAssertTrue(choice.isSelected)
        omr.tap()
        settle()
        app.buttons["library"].tap()
        settle(1)
        shot("library")
    }
}

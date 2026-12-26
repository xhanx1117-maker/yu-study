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
        let z=(box.width-20)/1000
        func page(_ x:CGFloat,_ y:CGFloat)->XCUICoordinate {
            sheet.coordinate(withNormalizedOffset:CGVector(dx:(10+x*z)/box.width,dy:(10+y*z)/box.height))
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
        print("Surrogate draw",sheet.value ?? "nil")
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

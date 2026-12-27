#if SIM_CHECK
import UIKit

@MainActor private final class ReadingDockProbe:StudyBridge {
    var last:Int?
    func call(_ ticket:String,_ operation:String,_ payload:[String:Any]) async throws ->String {
        if operation=="review-close" {return "ok"}
        guard operation=="review",let n=payload["n"] as? Int else {throw StudyError("unexpected dock request")}
        last=n
        return "ok"
    }
}

extension StudyController {
    // Called after selecting the first incorrect answer in the graded sample.
    func verifyReadingDockResume(_ sample:BoardController) async throws {
        sample.hideReading(animated:false)
        sample.finish()
        try await wait("reopened graded explanation"){sample.dock.ready}
        sample.nextFromKeys()
        try check(sample.dock.group==1 && sample.dock.current==1 && sample.activeN==1,
                  "reopening the only wrong answer keeps its filter and keyboard boundary")

        // Exercise multiple matches and independent identities without changing the sample.
        let probe=ReadingDockProbe()
        let b=BoardController(connection:BoardConnection("dock",probe))
        b.loadViewIfNeeded()
        b.entry = .visible
        func sheet(_ scope:String="round",_ hash:String="a")->Paper {
            Paper(scope:scope,hash:String(repeating:hash,count:64),title:"",subtitle:"",
                  bytes:1,sourceCount:1,position:0,startPage:1,focus:0,topic:false,single:false,
                  sizes:[4,4,4,4,4],targets:[],pages:[],frames:[],
                  marks:["2":Pick(choice:2,doubt:true),"4":Pick(choice:1,doubt:true)],
                  locked:true,graded:true,minutes:0,manual:[],recordedWrong:0)
        }
        b.paper=sheet()
        b.openReading(2)
        guard let scope=b.dock.subviews.compactMap({$0 as? UISegmentedControl}).first else {throw StudyError("missing filter")}
        scope.selectedSegmentIndex=2
        scope.sendActions(for:.valueChanged)
        b.nextFromKeys()
        b.closeFromKeys()
        try check(!b.dock.shown && b.activeN==4,"right arrow skips unmarked items and Escape closes")
        b.finish()
        try await wait("resumed doubt filter"){b.dock.ready}
        try check(probe.last==4 && b.dock.current==4 && b.dock.group==2 && scope.selectedSegmentIndex==2,
                  "rapid close and reopen renders the last marked item")
        b.dock.setGuide(true)
        b.previousFromKeys()
        try check(b.dock.guide && b.dock.current==4,"arrows do not leave an expanded guide")
        b.dock.setGuide(false)
        b.previousFromKeys()
        try await wait("previous marked item"){b.dock.ready}
        try check(probe.last==2 && b.activeN==2 && b.dock.group==2,"left arrow returns to previous marked item")
        b.hideReading(animated:false)
        b.openReading(4)
        try await wait("explicit marked item"){b.dock.ready}
        try check(probe.last==4 && b.activeN==4 && b.dock.group==0,"explicit other number wins even if also marked")
        b.hideReading(animated:false)

        func reset(_ description:String,_ change:()->Void) throws {
            b.paper=sheet()
            b.dock.configure(2,filter:2)
            b.dock.end()
            change()
            b.dock.configure(2)
            try check(b.dock.current==2 && b.dock.group==0 && scope.selectedSegmentIndex==0,description)
        }
        try reset("different round"){b.paper=sheet("next")}
        try reset("different document"){b.paper=sheet("round","b")}
        try reset("reinstalled sheet or subject"){b.inkSession=UUID()}
        try reset("grading state changed"){b.paper?.graded=false}
        try reset("item no longer marked"){b.paper?.marks["2"]?.doubt=false}
        try reset("empty filter"){b.paper?.marks.removeAll()}
        try check(!scope.isEnabledForSegment(at:2),"empty doubt segment is disabled")
    }
}
#endif

#if SIM_CHECK
import UIKit
import PencilKit

@MainActor private final class CloseInkProbe:StudyBridge {
    let scope:String
    init(_ scope:String) {self.scope=scope}
    var log=[String]()
    var onFlush:(@MainActor () async throws -> Void)?
    var reject:String?
    func call(_ ticket:String,_ operation:String,_ payload:[String:Any]) async throws ->String {
        guard ticket=="close",payload["scope"] as? String == scope else {throw StudyError("foreign close request")}
        switch operation {
        case "ink":
            guard payload["page"] as? Int == 1,let lines=payload["strokes"] as? [[String:Any]],
                  let pk=payload["pencilKit"] as? String,pk.isEmpty==lines.isEmpty
            else {throw StudyError("invalid close ink")}
            log.append("ink\(lines.count)")
        case "mark":
            guard payload["n"] as? Int == 1,let mark=payload["mark"] as? [String:Any],
                  mark["choice"] as? Int == 3,mark["doubt"] as? Bool == false,mark["blue"] as? Bool == false
            else {throw StudyError("invalid close mark")}
            log.append(operation)
        case "pace":
            guard let pace=payload["pace"] as? [String:Any],pace["v"] as? Int == 1,pace["seconds"] as? Int == 8,
                  let items=pace["items"] as? [String:[String:Any]],items.count==1,let item=items["1"],
                  item["seconds"] as? Int == 8,item["quality"] as? String == "focus",item["doubt"] as? Bool == false
            else {throw StudyError("invalid close pace")}
            log.append(operation)
        case "flush":
            log.append(operation)
            try await onFlush?()
        default:throw StudyError("unexpected close operation")
        }
        // Inject a bad acknowledgement only after validating the normal request.
        return operation==reject ? "unexpected":"ok"
    }
}

extension StudyController {
    // Inject changes inside the reply, never by racing a timer. Exercise the
    // same save barrier used by close, grade and topic/attempt transitions.
    func verifyCloseInk(_ source:BoardController,_ bad:InkStack) async throws {
        guard let paper=source.paper else {throw StudyError("missing paper")}
        let scope=paper.scope,good=source.sheetInk(1)
        let probe=CloseInkProbe(scope)
        let queue=BoardConnection("close",probe)
        let board=BoardController(connection:queue)
        board.paper=paper
        board.geometry=source.geometry
        board.busy=true
        defer {probe.onFlush=nil}

        probe.onFlush={
            probe.onFlush=nil
            try self.check(board.commitInk([1:good]),"late single during flush")
        }
        try await board.flush(scope)
        try check(probe.log==["flush","ink1","flush"] && !queue.pending && board.encoding.isEmpty,
                  "close waits for late ink and a second acknowledgement")

        probe.log=[]
        queue.holdInk(StudyError("superseded")) {
            try self.check(board.commitInk([1:InkStack()]),"genuine clear during retry")
            return nil
        }
        queue.retry()
        try await board.flush(scope)
        try check(probe.log.filter{$0 != "flush"}==["ink0"] && probe.log.last=="flush" &&
                  board.encoding.isEmpty && !queue.pending,"retry cannot bypass late deletion")

        // An empty FIFO alone cannot prove the last acknowledgement is current.
        probe.log=[]
        probe.onFlush={
            probe.onFlush=nil
            let item:[String:Any]=["seconds":8,"quality":"focus","doubt":false,"assisted":false]
            let pace:[String:Any]=["v":1,"seconds":8,"items":["1":item]]
            queue.send("mark",["scope":scope,"n":1,"mark":Pick(choice:3).dictionary],replace:"a1")
            queue.send("pace",["scope":scope,"pace":pace],replace:"pace")
            _ = try await queue.flush(scope)
        }
        try await board.flush(scope)
        try check(probe.log==["flush","mark","pace","flush","flush"],"recheck even a fully acknowledged intervening FIFO")

        probe.log=[]
        probe.onFlush={
            let next=board.sheetInk(1).drawing.strokes.isEmpty ? good:InkStack()
            try self.check(board.commitInk([1:next]),"continued input")
        }
        board.busy=false
        board.layoutBusy=true // The detached board must not persist a scroll position.
        board.onExit={_,_ in}
        board.close()
        await board.acting?.value
        probe.onFlush=nil
        try check(!board.busy && board.onExit != nil && probe.log.filter{$0=="flush"}.count==3 &&
                  queue.failure==nil && board.sheetInk(1)==good && board.toast.text?.contains("다시 시도")==true,
                  "bound continuous edits without losing the latest version")
        board.onExit=nil
        board.layoutBusy=false
        try await board.flush(scope)
        try check(Array(probe.log.suffix(2))==["ink1","flush"] && board.encoding.isEmpty && !queue.pending,
                  "explicit retry settles latest version")

        probe.log=[]
        probe.onFlush={
            probe.onFlush=nil
            try self.check(board.commitInk([1:bad]),"late conversion failure")
        }
        var stopped=false
        do {try await board.flush(scope)} catch {stopped=true}
        try check(stopped && probe.log==["flush"] && queue.failure != nil && queue.pending && board.sheetInk(1)==bad,
                  "late invalid drawing cannot acknowledge close or send a blank")
        try check(board.commitInk([1:good]),"supersede late conversion failure")
        queue.retry()
        try await board.flush(scope)
        try check(probe.log==["flush","ink1","flush"] && !queue.pending,"late error retry keeps latest ink")

        probe.log=[]
        probe.reject="ink"
        try check(board.commitInk([1:InkStack()]),"queue clear before invalid reply")
        stopped=false
        do {try await board.flush(scope)} catch {stopped=true}
        try check(stopped && queue.pending && queue.failure != nil,"unexpected ink acknowledgement retains FIFO")
        probe.reject=nil
        queue.retry()
        try await board.flush(scope)
        try check(probe.log==["ink0","ink0","flush"],"retry unacknowledged clear")
        probe.log=[]
        probe.reject="flush"
        board.grade()
        await board.acting?.value
        try check(!board.busy && probe.log==["flush"] && queue.failure==nil && board.paper?.locked==false,
                  "refuse an invalid flush reply before grade")
        probe.reject=nil

        probe.log=[]
        let attempt=Task { @MainActor in
            do {try await board.flush(scope);return false}
            catch is CancellationError {return true}
            catch {return false}
        }
        probe.onFlush={attempt.cancel()}
        let cancelled=await attempt.value
        probe.onFlush=nil
        try check(cancelled && probe.log==["flush"] && !queue.pending,"cancel during response")

        probe.log=[]
        probe.onFlush={board.inkSession=UUID()}
        stopped=false
        do {try await board.flush(scope)} catch {stopped=true}
        probe.onFlush=nil
        try check(stopped && probe.log==["flush"],"same scope reinstalled during reply")
        try check(board.commitInk([1:good]),"old session starts encoding")
        board.inkSession=UUID()
        board.versions.removeAll()
        await board.encoding[1]?.value
        try check(board.encoding.isEmpty && probe.log==["flush"],"retire stale conversion without sending")
        try check(board.commitInk([1:InkStack()]) && board.commitInk([1:good]),"replace pending conversion")
        try await board.flush(scope)
        try check(probe.log==["flush","ink1","flush"] && board.encoding.isEmpty && !queue.pending,
                  "new session owns its slot and final acknowledgement")
    }
}
#endif

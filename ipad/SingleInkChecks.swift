#if SIM_CHECK
import UIKit
import PencilKit

@MainActor private final class SingleInkProbe:StudyBridge {
    var counts=[Int]()
    var failOnce=false
    func call(_ ticket:String,_ operation:String,_ payload:[String:Any]) async throws ->String {
        if operation=="flush" {return "ok"}
        guard operation=="ink",let lines=payload["strokes"] as? [[String:Any]],
              let pk=payload["pencilKit"] as? String,pk.isEmpty==lines.isEmpty else {
            throw StudyError("unexpected single payload")
        }
        counts.append(lines.count)
        if failOnce {failOnce=false;throw StudyError("lost acknowledgement")}
        return "ok"
    }
}

extension StudyController {
    // The pair still rejects a native-only page. For single-page failures
    // retain that same ink with a dangling native tag, never a fake ACK.
    func verifySingleFailure(_ source:BoardController,_ residue:InkStack) async throws {
        let bad=InkResidueChecks.invalid(residue)
        guard let paper=source.paper else {throw StudyError("missing paper")}
        let probe=SingleInkProbe()
        let queue=BoardConnection("single",probe)
        let board=BoardController(connection:queue)
        board.paper=paper
        board.geometry=source.geometry
        let good=source.sheetInk(1)
        for ink in [good,InkStack(),good] {
            try check(board.commitInk([1:ink]),"single control accepted")
            try await board.flush(paper.scope)
        }
        try check(probe.counts==[1,0,1],"only a genuine clear sends zero lines")
        try check(board.commitInk([1:bad]),"exercise single conversion failure")
        for attempt in 0...1 {
            if attempt==1 {queue.retry()}
            var failed=false
            do {try await board.flush(paper.scope)} catch {failed=true}
            try check(failed && queue.pending && queue.failure != nil && board.encoding.isEmpty &&
                      probe.counts==[1,0,1] && board.sheetInk(1)==bad,
                      "failed conversion blocks close flush without sending blank \(attempt)")
        }
        // A late canvas revision supersedes the failed one.
        try check(board.commitInk([1:good]),"late valid revision")
        queue.retry()
        try await board.flush(paper.scope)
        try check(!queue.pending && queue.failure==nil && probe.counts==[1,0,1,1],"retry keeps latest revision")

        // A recovered payload must be pinned across a later bridge failure.
        var conversions=0
        queue.holdInk(StudyError("transient")) {
            conversions+=1
            return ["scope":paper.scope,"page":1,"strokes":[[String:Any]](),"pencilKit":""]
        }
        probe.failOnce=true
        queue.retry()
        var lost=false
        do {try await queue.flush(paper.scope)} catch {lost=error.localizedDescription=="lost acknowledgement"}
        try check(lost && queue.pending && queue.failure != nil && conversions==1,"retain unacknowledged conversion")
        queue.retry()
        try await queue.flush(paper.scope)
        try check(conversions==1 && !queue.pending && probe.counts==[1,0,1,1,0,0],"retry reuses the pinned payload")
        try await verifyCloseInk(source,bad)
        try await verifyDiscardWait()
        try await verifySaveRecovery(source,residue)
    }

    private func verifyDiscardWait() async throws {
        let batch = #"{"scope":"test","sequence":1,"members":[1,2],"pages":[{"page":1,"strokes":[],"pencilKit":""},{"page":2,"strokes":[],"pencilKit":""}]}"#
        for result in ["ok","failed","timeout","stale","transport"] {
            let spy=DiscardWriteProbe()
            let queue=BoardConnection("discard-test",spy)
            defer {spy.release(false)}
            var exits=0,events=[Bool](),prepared=0
            queue.settleForDiscard { _ in exits+=1;return true }
            try check(!queue.discarding && exits==0,"no discard without an error")
            try queue.enqueueBatch(batch,sequence:1)
            try await wait("batch started before the conversion failure") {spy.reply != nil}
            // The first choice must survive a second pick while the batch is in flight.
            for choice in [1,3] {
                queue.send("mark",["scope":"test","n":1,"mark":Pick(choice:choice).dictionary],replace:"a1")
            }
            queue.holdInk(StudyError("conversion")) {prepared+=1;return nil}
            let deadline:DispatchTime=result=="timeout" ? .now():.now()+6
            queue.settleForDiscard(deadline:deadline) { settled in
                events.append(settled)
                guard settled,result != "stale" else {return false}
                exits+=1
                return true
            }
            queue.retry()
            queue.settleForDiscard { _ in exits+=1;return true }
            try check(queue.discarding && events.isEmpty && exits==0 && queue.failure != nil &&
                      spy.sent==["inkBatch"],"discard waits for only the original write "+result)
            if result=="timeout" {
                try await wait("discard deadline") {!events.isEmpty}
                try check(events==[false] && exits==0 && !queue.discarding && queue.pending &&
                          queue.failure != nil,"timeout keeps the failed queue")
            }
            var ended=false
            queue.changed={ended=true}
            spy.release(result != "failed",interrupted:result=="transport")
            try await wait("discard write settled") {ended}
            queue.changed=nil
            try check(events==[result != "timeout" && result != "transport"] && spy.sent==["inkBatch"] && prepared==0,
                      "one settlement, no replay or tail writes "+result)
            if result=="timeout" || result=="stale" || result=="transport" {
                try check(!queue.discarding && exits==0 && queue.failure != nil,
                          "a stale owner or late acknowledgement cannot close the board")
                queue.retry()
                try await queue.flush("test")
                let expected=result=="transport" ? ["inkBatch","inkBatch","mark","mark","flush"]:["inkBatch","mark","mark","flush"]
                try check(spy.sent==expected && spy.choices==[1,3] && prepared==1 && !queue.pending,
                          "explicit retry after an aborted discard preserves the tail")
            } else {
                queue.retry()
                try check(queue.discarding && exits==1 && queue.failure != nil &&
                          spy.sent==["inkBatch"],"confirmed discard completes exactly once "+result)
            }
        }
        let spy=DiscardWriteProbe()
        let idle=BoardConnection("discard-test",spy)
        idle.holdInk(StudyError("conversion")) {throw StudyError("unexpected retry")}
        var ready=false
        idle.settleForDiscard {settled in ready=settled;return settled}
        try check(ready && idle.discarding && spy.sent.isEmpty,"idle failed queue needs no bridge write")
    }
}

@MainActor private final class DiscardWriteProbe:StudyBridge {
    private struct ClearRequest:Decodable {
        let scope:String
        let sequence:Int
        let members:[Int]
        let pages:[InkPage]
    }
    var sent=[String]()
    var choices=[Int]()
    var reply:CheckedContinuation<String,Error>?
    func call(_ ticket:String,_ operation:String,_ payload:[String:Any]) async throws ->String {
        guard ticket=="discard-test" else {throw StudyError("foreign ticket")}
        switch operation {
        case "inkBatch":
            guard let json=payload["batchJSON"] as? String,
                  let batch=try? JSONDecoder().decode(ClearRequest.self,from:Data(json.utf8)),
                  batch.scope=="test",batch.sequence==1,batch.members==[1,2],
                  batch.pages.map(\.page)==batch.members,
                  batch.pages.allSatisfy({$0.strokes.isEmpty && $0.pencilKit=="" && $0.inkStack==nil})
            else {throw StudyError("invalid discard batch")}
        case "mark":
            guard payload["scope"] as? String == "test",payload["n"] as? Int == 1,
                  let mark=payload["mark"] as? [String:Any],let choice=mark["choice"] as? Int,
                  [1,3].contains(choice),mark["doubt"] as? Bool == false,mark["blue"] as? Bool == false
            else {throw StudyError("invalid discard mark")}
            choices.append(choice)
        case "flush":
            guard payload["scope"] as? String == "test" else {throw StudyError("invalid discard flush")}
        default:throw StudyError("unexpected discard operation")
        }
        sent.append(operation)
        guard operation=="inkBatch",sent.count==1 else {return "ok"}
        return try await withCheckedThrowingContinuation {reply=$0}
    }
    func release(_ success:Bool,interrupted:Bool=false) {
        guard let waiting=reply else {return}
        reply=nil
        if interrupted {waiting.resume(throwing:CancellationError())}
        else if success {waiting.resume(returning:"ok")}
        else {waiting.resume(throwing:StudyError("batch failed"))}
    }
}
#endif

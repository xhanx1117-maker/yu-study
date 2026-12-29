import UIKit
import PencilKit
import CoreGraphics

struct OptionAnchor: Codable, Equatable {
    let n, choice, page: Int
    let x,y,w,h: CGFloat
    func center(_ pageSize: CGSize) -> CGPoint { CGPoint(x:x*pageSize.width,y:y*pageSize.height) }
}

struct PaperRect: Codable {
    let x,y,w,h: CGFloat
    static let whole = PaperRect(x:0,y:0,w:1,h:1)
    func rect(_ size: CGSize) -> CGRect {
        CGRect(x:x*size.width,y:y*size.height,width:w*size.width,height:h*size.height)
    }
    var valid: Bool { x>=0 && y>=0 && w>0 && h>0 && x+w<=1.002 && y+h<=1.002 }
}
struct Cut: Codable {
    let page: Int
    let frame,crop: PaperRect
}

struct Pick: Codable, Equatable {
    var choice=0
    var doubt=false
    var blue=false
    var wrong=false
    var keys:[Int]=[]
    var omitted:Bool?=nil
    var empty: Bool { choice==0 && !doubt && !wrong }
    var dictionary: [String:Any] { ["choice":choice,"doubt":doubt,"blue":blue] }
}
struct Grading: Codable {
    let marks:[String:Pick]?
    let wrong, missing, pending, manual:[Int]?
}

struct StrokeLine: Codable {
    let tool: String
    let width: CGFloat
    let points: [Int]
    var rgb:Int?=nil
    var alpha:CGFloat?=nil
    var dictionary: [String:Any] {
        var value:[String:Any]=["tool":tool,"width":Double(width),"points":points]
        if let rgb {value["rgb"]=rgb}
        if let alpha {value["alpha"]=Double(alpha)}
        return value
    }
}
struct InkPage: Codable {
    let page: Int
    let strokes: [StrokeLine]
    let pencilKit: String?
    var projection:Int?=nil
    var inkStack:[[Int]]?=nil
    var inkBrush:InkBrush?=nil
    var inkMask:String?=nil
}

struct Paper: Codable {
    let scope, hash, title, subtitle: String
    let bytes, sourceCount, position, startPage, focus: Int
    let topic, single: Bool
    let sizes: [Int]
    let targets: [OptionAnchor]
    var pages: [InkPage]
    let frames: [Cut]
    var marks: [String:Pick]
    var locked, graded: Bool
    var minutes: Int
    var manual: [Int]
    var recordedWrong: Int
    var workbook:Bool?=nil
    var canUngrade:Bool?=nil
    var visiblePages:[Int]?=nil
    var timerScope: String?=nil
    var inkPermit: String?=nil
    var pace: SavedPace?=nil
    var zones: [PencilZone]?=nil
    var count: Int { sizes.count }
    var picked: Int { marks.values.reduce(0) { $0+($1.choice == 0 ? 0 : 1) } }
    var flagged: Int { marks.values.reduce(0) { $0+($1.doubt ? 1 : 0) } }
    var firstMissing: Int? { (1...count).first { self[$0].choice==0 } }
    subscript(_ n:Int) -> Pick {
        get { marks[String(n)] ?? Pick() }
        set { marks[String(n)] = newValue.empty ? nil : newValue }
    }
    func validated() throws -> Self {
        let fail = StudyError("시험지와 답안의 문항 수가 맞지 않아요. 서재에서 원본을 확인해 주세요.")
        guard !scope.isEmpty, hash.count == 64, (1...20000).contains(count), sizes.allSatisfy({ $0==4 || $0==5 }),
              topic || count<=300, bytes>0, bytes<512*1024*1024, (0..<count).contains(position),
              !topic || !frames.isEmpty, frames.allSatisfy({ $0.page>0 && $0.frame.valid && $0.crop.valid }) else { throw fail }
        for (key,m) in marks {
            guard let n=Int(key), (1...count).contains(n), m.choice>=0, m.choice<=sizes[n-1],
                  m.keys.allSatisfy({ $0>=1 && $0<=sizes[n-1] }) else { throw fail }
        }
        var seen=Set<Int>()
        for t in targets {
            guard (1...count).contains(t.n), !topic || t.n==position+1, (0...sizes[t.n-1]).contains(t.choice),
                  t.page>0, seen.insert(t.n*10+t.choice).inserted,
                  (0...1).contains(t.x), (0...1).contains(t.y), t.w>0,t.h>0,t.w<0.3,t.h<0.2 else { throw fail }
        }
        return self
    }
}

struct PaperGeometry {
    let pages: [CGSize]
    let cuts: [Cut]
    let legacyPlacement:[CGAffineTransform]
    init(_ data: Data, _ paper: Paper) throws {
        let fail = StudyError("원본 PDF와 페이지가 일치하지 않아요. 다시 열어 주세요.")
        guard let p = CGDataProvider(data:data as CFData), let doc = CGPDFDocument(p),
              doc.numberOfPages>0, doc.numberOfPages<=3000, paper.sourceCount==0 || doc.numberOfPages==paper.sourceCount else { throw fail }
        var sizes = [CGSize.zero], corrections=[CGAffineTransform.identity]
        for n in 1...doc.numberOfPages {
            guard let pg = doc.page(at:n) else { throw fail }
            guard let sheet=SheetProjection(pg),sheet.pageSize.height.isFinite,
                  (40...20000).contains(sheet.pageSize.height) else { throw fail }
            sizes.append(sheet.pageSize)
            corrections.append(sheet.legacyInkTransform(pg))
        }
        pages=sizes;legacyPlacement=corrections
        let visible=paper.visiblePages ?? Array(1...doc.numberOfPages)
        guard !visible.isEmpty,visible == Array(Set(visible)).sorted(),visible.count<=doc.numberOfPages else {throw fail}
        cuts = paper.topic ? paper.frames : visible.map { Cut(page:$0,frame:.whole,crop:.whole) }
        guard cuts.allSatisfy({ $0.page>0 && $0.page < sizes.count }),
              paper.targets.allSatisfy({ $0.page < sizes.count }) else { throw fail }
    }
}

struct BoardPage {
    let info: Paper
    let source: Data
    let geometry: PaperGeometry
    init(_ info: Paper, _ source: Data) throws {
        self.info = try info.validated()
        self.source = source
        geometry = try PaperGeometry(source,info)
    }
}

// A recovery command must still belong to the presented board. The simulator
// supplies its own isolated host with the same ticket and presentation checks.
@MainActor protocol SaveRecheckHost:StudyBridge {
    var activeTicket:String? {get}
    var presentedViewController:UIViewController? {get}
}
extension StudyController:SaveRecheckHost {}

// Writes are serialized even across rapid answer changes, ink and undo.
// The queue retains the failing operation and never advances to a new scope
// until the owner acknowledges all edits.
@MainActor
final class BoardConnection {
    private weak var bridge: StudyBridge?
    private let ticket: String
    private struct Action {
        let method: String
        let args: [String:Any]
        let replace: String?
        var retryInk:(@MainActor () async throws -> [String:Any]?)?=nil
        var inkEdit:FailedInkEdit?=nil
    }
    private var batchSequence=0
    private var actions: [Action] = []
    private var unchangedBlank=[Int:(session:UUID,nextVersion:Int)]()
    private var task: Task<Void,Never>?
    private var drainLimit:Int?
    private(set) var acknowledged:UInt64=0
    private var sending=false
    private(set) var discarding=false
    private var discardWait:(id:UUID,deadline:DispatchTime,finish:(Bool)->Bool)?
    private(set) var failure: Error?
    var pending: Bool { task != nil || !actions.isEmpty || failure != nil }
    // The FIFO's error latch is not proof that a write is still in flight.
    private(set) var retainedFailure=false
    private(set) var saveIssue:SaveIssue?
    var sendingSave:Bool {task != nil || sending}
    func recordIssue(_ reason:SaveStatus.Reason) {
        if saveIssue==nil {saveIssue=SaveIssue(reason)}
    }
    func clearIssue(){saveIssue=nil}
    func canRecheck(_ board:BoardController)->Bool {
        guard !changingRound,!discarding,inkHandoff==nil,
              let host=bridge as? SaveRecheckHost else {return false}
        return host.activeTicket==ticket && host.presentedViewController === board
    }
    var changed: (() -> Void)?
    var memo: (String,Data)?
    // A retake changes the JS store before its reply reaches the canvas.
    // Park the old FIFO until this exact reply authorizes its final append.
    private var changingRound=false
    private(set) var inkHandoff:(scope:String,permit:String,page:BoardPage)?
    init(_ ticket:String, _ bridge:StudyBridge) { self.ticket=ticket; self.bridge=bridge }
    func invoke(_ method:String, _ args:[String:Any]=[:]) async throws -> String {
        guard let bridge else { throw StudyError("서재를 다시 열어 주세요.") }
        if let h=inkHandoff,(method=="ink" || method=="flush") {
            guard args["scope"] as? String==h.scope else {throw StudyError("필기 회차가 달라졌어요.")}
            var tail=args
            tail["permit"]=h.permit
            return try await bridge.call(ticket,method=="ink" ? "inkTail":"flushTail",tail)
        }
        return try await bridge.call(ticket,method,args)
    }
    func load(_ method:String, index:Int=0, scope:String?=nil) async throws -> BoardPage {
        guard !changingRound,inkHandoff==nil else {throw StudyError("이전 회차 저장을 먼저 확인해 주세요.")}
        let protect=method=="fresh" && scope != nil
        var args:[String:Any]=["index":index,"scope":scope ?? ""]
        if protect {
            guard !pending else {throw StudyError("마지막 필기를 확인해 주세요.")}
            changingRound=true
            args["protectInk"]=true
            args["retakeID"]=UUID().uuidString
        }
        defer {if protect {changingRound=false;pump()}}
        let result:String
        do {result=try await invoke(method,args)}
        catch {
            // Read back only this in-flight response. Never repeat fresh.
            guard protect,!Task.isCancelled,let recovered=try? await invoke("readRetake",args) else {throw error}
            result=recovered
        }
        var info=try JSONDecoder().decode(Paper.self,from:Data(result.utf8)).validated()
        let permission=info.inkPermit
        info.inkPermit=nil
        var source=Data()
        if let memo, memo.0==info.hash && memo.1.count==info.bytes { source=memo.1 }
        else {
            source.reserveCapacity(info.bytes)
            while source.count<info.bytes {
                try Task.checkCancellation()
                let chunk=try await invoke("part",["scope":info.scope,"start":source.count])
                guard let data=Data(base64Encoded:chunk), !data.isEmpty, source.count+data.count<=info.bytes else {
                    throw StudyError("원본 PDF를 전부 읽지 못했어요.")
                }
                source.append(data)
            }
            memo=(info.hash,source)
        }
        let page=try BoardPage(info, source)
        if protect,let scope {
            guard let permit=permission,!permit.isEmpty,scope != info.scope else {
                throw StudyError("새 회차의 저장 연결을 확인하지 못했어요.")
            }
            inkHandoff=(scope,permit,page)
        }
        return page
    }
    func releaseHandoff(){
        guard let h=inkHandoff else {return}
        inkHandoff=nil
        // First action of the new FIFO. Never create a second retake to
        // retry this acknowledgement.
        send("releaseTail",["scope":h.page.info.scope,"permit":h.permit])
    }
    func send(_ method:String, _ args:[String:Any], replace:String?=nil) {
        let action=Action(method:method,args:args,replace:replace)
        // Preserve the first explicit pick even when another write is in flight.
        if method != "mark", let key=replace, actions.count>1, actions.last?.replace==key { actions[actions.count-1]=action }
        else { actions.append(action) }
        pump()
    }
    // Keep a failed conversion at its FIFO position. Never send a fabricated
    // empty drawing. Only an explicit retry can start this conversion again.
    func holdInk(_ error:StudyError,edit:FailedInkEdit?=nil,retry:@escaping @MainActor () async throws -> [String:Any]?) {
        actions.append(Action(method:"ink",args:[:],replace:nil,retryInk:retry,inkEdit:edit))
        if failure==nil {failure=error;recordIssue(.conversion)}
        changed?()
    }
    // Only an unsent conversion can be reversed. Never remove a pinned
    // payload after a transport error, a batch, a pick or an in-flight write.
    var failedEdit:FailedInkEdit? {
        guard failure != nil,!discarding,!sending,task==nil,
              let head=actions.first,head.method=="ink",head.retryInk != nil else {return nil}
        return head.inkEdit
    }
    func isUnwrittenRevision(_ edit:FailedInkEdit)->Bool {
        guard edit.forward,edit.startsBlank else {return false}
        if edit.version==1 {return true}
        guard let blank=unchangedBlank[edit.page] else {return false}
        return blank.session==edit.session && blank.nextVersion==edit.version
    }
    func reverseConversion(_ edit:FailedInkEdit,restoring args:[String:Any]?)->Bool {
        guard failedEdit==edit else {return false}
        if let args {
            guard args["scope"] as? String == edit.scope,args["page"] as? Int == edit.page,
                  let pk=args["pencilKit"] as? String,!pk.isEmpty,
                  let lines=args["strokes"] as? [[String:Any]] else {return false}
            if lines.isEmpty {
                guard InkResidue.matchesRestore(args,page:edit.page,pk:pk) else {return false}
            } else if (args["inkBrush"] as? [String:Any])?["v"] as? Int == 3 {return false}
            actions[0]=Action(method:"ink",args:args,replace:nil)
        } else {
            // No earlier write exists and this page was absent on opening.
            guard isUnwrittenRevision(edit) else {return false}
            actions.removeFirst()
            // Returning to the original blank consumes one display revision.
            // A redo can fail again without an intervening write on this page.
            unchangedBlank[edit.page]=(edit.session,edit.version+2)
        }
        return true
    }
    var nextBatchSequence:Int {batchSequence+1}
    func enqueueBatch(_ json:String,sequence:Int) throws {
        guard sequence==nextBatchSequence,failure==nil else {throw StudyError("저장 순서를 확인해 주세요.")}
        batchSequence=sequence
        send("inkBatch",["batchJSON":json])
    }
    func ownsBoard(_ board:BoardController)->Bool {
        guard let host=bridge as? StudyController else {return false}
        return host.activeTicket==ticket && host.presentedViewController === board
    }
    // Only after the destructive confirmation. The caller returns true only
    // when the original board is actually leaving. Never drain or replay the tail.
    func settleForDiscard(deadline:DispatchTime = .now()+6,_ finish:@escaping (Bool)->Bool) {
        guard failure != nil,!discarding else {return}
        discarding=true
        let id=UUID()
        discardWait=(id,deadline,finish)
        if let h=inkHandoff {
            // Authorize leaving only the old, explicitly declined tail.
            // Keep the canvas and the normal retry path on any lost reply.
            guard !sending else {finishDiscardWait(false);return}
            Task { [weak self] in
                guard let self,self.discardWait?.id==id,DispatchTime.now()<deadline else {return}
                let reply=try? await self.invoke("declineTail",["scope":h.scope,"permit":h.permit,
                                                              "action":"close","discard":true])
                guard self.discardWait?.id==id else {return}
                self.finishDiscardWait(reply=="ok" && self.inkHandoff?.permit==h.permit)
            }
        } else if !sending {finishDiscardWait(true);return}
        DispatchQueue.main.asyncAfter(deadline:deadline) { [weak self] in
            guard let self,self.discardWait?.id==id else {return}
            self.finishDiscardWait(false)
        }
    }
    private func finishDiscardWait(_ settled:Bool) {
        guard let wait=discardWait else {return}
        discardWait=nil
        // The main queue may resume after the deadline with the reply first.
        let ready=settled && DispatchTime.now()<wait.deadline
        let leaving=wait.finish(ready)
        if !ready || !leaving {discarding=false}
    }
    private func pump() {
        guard !changingRound,task==nil, failure==nil, !discarding, !actions.isEmpty else { return }
        task=Task { [weak self] in
            guard let self else { return }
            var settled=true
            while !self.discarding,self.failure==nil,self.drainLimit != 0,let next=self.actions.first {
                do {
                    if let prepare=next.retryInk {
                        if let args=try await prepare() {
                            // Pin the exact payload before invoking the bridge.
                            self.actions[0]=Action(method:"ink",args:args,replace:nil)
                        } else {
                            // Superseded by a newer local version of the same page.
                            self.actions.removeFirst()
                            if let left=self.drainLimit {self.drainLimit=left-1}
                        }
                        continue
                    }
                    self.sending=true
                    defer {self.sending=false}
                    let reply=try await self.invoke(next.method,next.args)
                    if next.method=="inkBatch" && reply != "ok" {
                        throw StudyError("필기 묶음의 저장을 확인하지 못했어요.")
                    }
                    if (next.method=="ink" || next.method=="releaseTail") && reply != "ok" {
                        throw StudyError("필기 저장을 확인하지 못했어요.")
                    }
                    self.acknowledged &+= 1
                    self.actions.removeFirst()
                    if let left=self.drainLimit {self.drainLimit=left-1}
                } catch {
                    self.failure=error
                    self.recordIssue(next.retryInk==nil ? .write:.conversion)
                    // JS rejections arrive as StudyError. A WebKit exception
                    // cannot confirm that the writer ran its finally block.
                    settled=error is StudyError
                    break
                }
            }
            self.drainLimit=nil
            self.task=nil
            self.finishDiscardWait(settled)
            if self.failure==nil && !self.actions.isEmpty {self.pump()}
            else {self.changed?()}
        }
        changed?()
    }
    func retry() {
        guard !discarding else {return}
        retainedFailure=false
        failure=nil;pump()
    }
    // A retry may deliver the last write, yet fail its final flush. Keep
    // recovery available without replaying an already acknowledged action.
    func retainRetryFailure(_ error:Error) {
        guard failure==nil,!discarding else {return}
        retainedFailure=true
        recordIssue(.confirmation)
        failure=error
        changed?()
    }
    @discardableResult func flush(_ scope:String,current: @MainActor ()->Bool = {true},
                                  deferred: (SaveStatus.Reason)->Void = {_ in}) async throws ->UInt64? {
        guard !changingRound else {deferred(.transition);return nil}
        while let task {
            // Only a waiting save splits the pump. Later arrivals stay in
            // FIFO order but cannot extend this wait indefinitely.
            if drainLimit==nil {drainLimit=actions.count}
            await task.value
            if self.task != nil {deferred(.queue);return nil}
        }
        if let failure { throw failure }
        try Task.checkCancellation()
        guard current() else {deferred(.ownership);return nil}
        let stamp=acknowledged
        guard try await invoke("flush",["scope":scope])=="ok" else {
            throw StudyError("저장을 확인하지 못했어요. 다시 시도해 주세요.")
        }
        if let failure {throw failure}
        return stamp
    }
}

// Geometry in page space; tolerances in *on-screen* points. Short checks are
// accepted only when the vertex or the start really hits one number.
enum AnswerGesture {
    static func target(_ anchors:[OptionAnchor], _ point:CGPoint, size:CGSize, scale:CGFloat, loose:Bool=false) -> OptionAnchor? {
        var best: OptionAnchor?
        var first=CGFloat.infinity, next=CGFloat.infinity
        for a in anchors {
            let c=a.center(size)
            let x=abs(point.x-c.x)*scale, y=abs(point.y-c.y)*scale
            let rx=a.w*size.width*0.5*scale, ry=a.h*size.height*0.5*scale
            let d=hypot(max(0,x-(a.choice==0 ? max(0,rx-ry) : 0)),y)
            let r=max(7.5,min(rx,ry)*1.1+2.2)
            if d > r+(loose && a.choice>0 ? min(9,r*0.88) : 0) { continue }
            if d < first { next=first;first=d;best=a } else if d<next { next=d }
        }
        return next-first>1.35 ? best : nil
    }
    static func match(_ anchors:[OptionAnchor], points:[CGPoint], duration:Double, size:CGSize, scale:CGFloat) -> OptionAnchor? {
        guard let a=points.first,let b=points.last,duration<0.54,scale>0 else { return nil }
        let direct=target(anchors,a,size:size,scale:scale)
        let dist: (CGPoint,CGPoint)->CGFloat = { hypot($1.x-$0.x,$1.y-$0.y)*scale }
        let span=points.reduce(CGFloat(0)) { max($0,dist(a,$1)) }
        if span<5.2,let direct,target(anchors,b,size:size,scale:scale)==direct { return direct }
        guard points.count>=3,let i=points.indices.max(by:{points[$0].y<points[$1].y}),i>0,i<points.count-1 else { return nil }
        let v=points[i]
        guard let m=target(anchors,v,size:size,scale:scale) ?? direct,m.choice>0,
              direct==nil || direct==m, target(anchors,a,size:size,scale:scale,loose:true)==m else { return nil }
        let edge=max(11,m.w*size.width*scale)
        guard span<min(65,edge*1.9+9), (v.y-a.y)*scale>=2.4,(v.x-a.x)*scale >= -0.8,
              (v.y-b.y)*scale>=4.2, (b.x-v.x)*scale>=3, (b.x-a.x)*scale>=5,
              dist(a,v)<edge*1.15+4, dist(a,v)+dist(v,b)<edge*2.8+10 else { return nil }
        let length=zip(points,points.dropFirst()).reduce(CGFloat(0)) { $0+dist($1.0,$1.1) }
        guard length<1.42*(dist(a,v)+dist(v,b)), (b.y-v.y)<(-0.25*abs(b.x-v.x)) else { return nil }
        // A small tick on a tightly set paper often ends in the enlarged
        // hit area of the previous line. Accept the tail only when both the
        // start and vertex identify this number and the stroke never enters
        // the ink of another number. Ties are left as writing.
        let decisive=direct==m && target(anchors,v,size:size,scale:scale)==m
        for (j,p) in points.enumerated() {
            guard let other=target(anchors,p,size:size,scale:scale),other != m else {continue}
            guard decisive,j>i,other.choice>0 else {return nil}
            let avoid=max(2.4,min(other.w*size.width,other.h*size.height)*scale*0.35)
            if dist(p,other.center(size))<avoid {return nil}
        }
        return m
    }
}

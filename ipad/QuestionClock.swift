import UIKit

// A focus interval is an estimate, never a claim that the student was reading.
// No polling, network traffic, raw touch trail or wall-clock time is retained.
struct PencilZone: Codable {
    let page, n: Int
    let x,y,w,h: CGFloat
    static func number(_ regions:[PencilZone],page:Int,point:CGPoint,size:CGSize)->Int? {
        guard size.width>0,size.height>0 else {return nil}
        let p=CGPoint(x:point.x/size.width,y:point.y/size.height)
        var matched:Int?
        for z in regions where z.page==page && CGRect(x:z.x,y:z.y,width:z.w,height:z.h).contains(p) {
            if let matched,matched != z.n {return nil}
            matched=z.n
        }
        return matched
    }
}
struct SavedPace: Codable {
    struct Item: Codable {
        let seconds:Int
        let quality:String
        let assisted:Bool?
    }
    let seconds:Int
    let items:[String:Item]
}

struct QuestionClock {
    private struct Row {
        var seconds:Double=0
        var quality="low"
        var assisted=false
        var interrupted=false
    }
    private var total:Double=0
    private var rows=[Int:Row]()
    private var last:TimeInterval?
    private var focus:Int?
    private var strength="low"
    private var dirty=false
    private var only:Int?
    private var count=0
    private var enabled=false
    private func valid(_ n:Int)->Bool { enabled && n>=1 && n<=count && (only==nil || only==n) }

    mutating func reset(_ saved:SavedPace?,count:Int,only:Int?,enabled:Bool) {
        self=QuestionClock()
        self.enabled=enabled
        self.only=only
        self.count=count
        guard let saved,enabled else {return}
        total=Double(saved.seconds)
        for (key,v) in saved.items {
            guard let n=Int(key),valid(n) else {continue}
            rows[n]=Row(seconds:Double(v.seconds),quality:v.quality,assisted:v.assisted==true,
                        interrupted:v.quality=="low" && v.seconds>0)
        }
    }
    mutating func start(at now:TimeInterval=ProcessInfo.processInfo.systemUptime) {
        guard enabled,last==nil else {return}
        last=now
    }
    var hasAnswerHelp:Bool {rows.values.contains{$0.assisted}}
    private mutating func settle(at now:TimeInterval) {
        guard let previous=last else {return}
        let delta=now-previous
        last=now
        guard delta>0 else {return}
        // After a long pause the split between thinking and idle is unknown.
        // Discard the interval and keep the sample out of speed comparisons.
        if delta>150 {
            if let n=focus {
                rows[n,default:Row()].interrupted=true
                dirty=true
            }
            return
        }
        total=min(86400,total+delta)
        guard let n=focus else {return}
        var r=rows[n] ?? Row()
        r.seconds=min(7200,r.seconds+delta)
        if r.quality=="low" || strength=="estimate" {r.quality=strength}
        rows[n]=r
        dirty=true
    }
    mutating func pause(at now:TimeInterval=ProcessInfo.processInfo.systemUptime) {
        settle(at:now)
        last=nil
    }
    mutating func select(_ n:Int?,exact:Bool=false,at now:TimeInterval=ProcessInfo.processInfo.systemUptime) {
        guard enabled else {return}
        settle(at:now)
        guard let n,valid(n) else {focus=nil;return}
        if focus != n || exact {strength=exact ? "focus":"estimate"}
        focus=n
    }
    mutating func mark(_ n:Int,choice:Int,at now:TimeInterval=ProcessInfo.processInfo.systemUptime) {
        guard enabled else {return}
        let before=last
        settle(at:now)
        guard valid(n) else {return}
        var r=rows[n] ?? Row()
        if focus==nil && r.seconds==0,let before,now-before<150 {
            // An isolated OMR mark is only a coarse interval. Never promote it
            // to strong evidence even if the student subsequently edits it.
            r.seconds=max(0,now-before)
            r.interrupted=true
        } else if let other=focus,other != n {
            rows[other,default:Row()].interrupted=true
            r.interrupted=true
        }
        rows[n]=r
        dirty=true
        if choice>0 {focus=nil}
        else {select(n,exact:only==n,at:now)}
    }
    mutating func explained(_ n:Int) {
        guard valid(n) else {return}
        rows[n,default:Row()].assisted=true
        dirty=true
    }
    mutating func snapshot()->[String:Any]? {
        guard enabled,dirty else {return nil}
        dirty=false
        var items=[String:Any]()
        for (n,r) in rows {
            items[String(n)]=["seconds":Int(r.seconds.rounded()),"quality":r.interrupted ? "low":r.quality,
                              "doubt":false,"assisted":r.assisted] as [String:Any]
        }
        return ["v":1,"seconds":Int(total.rounded()),"items":items]
    }
}

extension BoardController {
    func resumeClock(){
        guard canMark,!dock.shown,UIApplication.shared.applicationState == .active else {return}
        questionClock.start()
    }
    func queueClock(){
        guard let s=paper,!s.locked,!disconnected,let snap=questionClock.snapshot() else {return}
        connection.send("pace",["scope":s.scope,"pace":snap],replace:"pace")
    }
    func pencilActivity(_ tile:PaperTile,point:CGPoint) {
        guard canMark,!dock.shown,let s=paper else {return}
        resumeClock()
        if s.topic || s.count==1 {
            questionClock.select(s.position+1,exact:true)
        }else if let n=PencilZone.number(s.zones ?? [],page:tile.page,point:point,size:tile.size) {
            questionClock.select(n)
        }else if let a=AnswerGesture.target(tile.anchors,point,size:tile.size,scale:effectiveScale) {
            questionClock.select(a.n)
        }else {
            questionClock.select(nil)
        }
    }
}

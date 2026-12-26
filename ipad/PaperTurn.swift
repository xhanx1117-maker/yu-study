import UIKit

// Distinguish a pair travelling horizontally from a changing finger span.
// Once a pinch wins, even returning to the initial span cannot flip a page.
struct PageMotion {
    private let a:CGPoint
    private let b:CGPoint
    private let span:CGFloat
    init(_ a:CGPoint,_ b:CGPoint) {
        self.a=a;self.b=b
        span=hypot(b.x-a.x,b.y-a.y)
    }
    func stillParallel(_ p:CGPoint,_ q:CGPoint)->Bool {
        let distance=hypot(q.x-p.x,q.y-p.y)
        let drift=hypot((q.x-p.x)-(b.x-a.x),(q.y-p.y)-(b.y-a.y))
        return abs(distance-span)<=max(9,min(24,span*0.12)) && drift<=max(21,min(42,span*0.18))
    }
    func direction(_ p:CGPoint,_ q:CGPoint)->Int {
        guard stillParallel(p,q) else {return 0}
        let dx=p.x-a.x,ex=q.x-b.x,dy=p.y-a.y,ey=q.y-b.y
        guard dx*ex>0,min(abs(dx),abs(ex))>=35,abs(dx+ex)>=92,
              abs(dx)>1.6*abs(dy),abs(ex)>1.6*abs(ey) else {return 0}
        return dx<0 ? 1:-1
    }
}

final class PaperTurn:UIGestureRecognizer {
    private var fingers=[UITouch]()
    private var motion:PageMotion?
    weak var scroll:UIScrollView?
    private weak var suspendedPan:UIPanGestureRecognizer?

    // A scroll view may change its pan limits when zoom is reconfigured.
    // Pause only its own drag recognizer for the life of the two contacts.
    // A separate pinch recognizer on the stage retains both touches.
    func beginPair(_ a:CGPoint,_ b:CGPoint) {
        motion=PageMotion(a,b)
        guard let scroll,scroll.panGestureRecognizer.isEnabled else {return}
        let pan=scroll.panGestureRecognizer
        suspendedPan=pan
        pan.isEnabled=false
        scroll.setContentOffset(scroll.contentOffset,animated:false)
    }
    func releasePair() {
        motion=nil
        suspendedPan?.isEnabled=true
        suspendedPan=nil
    }
    private(set) var direction=0
    override func canBePrevented(by other:UIGestureRecognizer)->Bool {false}
    override func canPrevent(_ other:UIGestureRecognizer)->Bool {false}
    override func touchesBegan(_ touches:Set<UITouch>,with event:UIEvent) {
        fingers.append(contentsOf:touches)
        if fingers.count>2 {state = .failed;return}
        if fingers.count==2 {
            beginPair(fingers[0].location(in:view),fingers[1].location(in:view))
        }
    }
    override func touchesMoved(_ touches:Set<UITouch>,with event:UIEvent) {
        guard let motion,fingers.count==2 else {return}
        if !motion.stillParallel(fingers[0].location(in:view),fingers[1].location(in:view)) {state = .failed}
    }
    override func touchesEnded(_ touches:Set<UITouch>,with event:UIEvent) {
        guard state == .possible,let motion,fingers.count==2 else {state = .failed;return}
        direction=motion.direction(fingers[0].location(in:view),fingers[1].location(in:view))
        state=direction==0 ? .failed:.ended
    }
    override func touchesCancelled(_ touches:Set<UITouch>,with event:UIEvent){state = .failed}
    override func reset(){
        releasePair()
        fingers.removeAll();direction=0
        super.reset()
    }
}

import UIKit
import PencilKit

// Observe only. It must always fail so PencilKit can continue synchronously
// processing the original touch, pressure, predictions and correction events.
final class StrokeClock:UIGestureRecognizer {
    weak var tile:PaperTile?
    private var last=CGPoint.zero
    private var changed:TimeInterval=0
    var stopped=false
    override func canPrevent(_ other:UIGestureRecognizer)->Bool {false}
    override func canBePrevented(by other:UIGestureRecognizer)->Bool {false}
    override func touchesBegan(_ touches:Set<UITouch>,with event:UIEvent) {
        stopped=false
        guard let t=touches.first else {state = .failed;return}
        if let tile {tile.owner?.pencilActivity(tile,point:tile.pagePoint(t))}
        last=t.preciseLocation(in:nil)
        changed=t.timestamp
    }
    private func update(_ t:UITouch) {
        let p=t.preciseLocation(in:nil)
        if hypot(p.x-last.x,p.y-last.y)>3.4 {changed=t.timestamp;last=p}
        stopped=t.timestamp-changed >= 0.36
    }
    override func touchesMoved(_ touches:Set<UITouch>,with event:UIEvent) {
        if let t=touches.first {update(t)}
    }
    override func touchesEnded(_ touches:Set<UITouch>,with event:UIEvent){
        if let t=touches.first {update(t)}
        state = .failed
    }
    override func touchesCancelled(_ touches:Set<UITouch>,with event:UIEvent) {stopped=false;state = .failed}
}

enum StraightInk {
    // Reject handwritten loops, short ticks, erased/edited paths and retraces.
    // Preserve the ink and endpoints. Snap only a shallow underline to level.
    static func finish(_ stroke:PKStroke, width:CGFloat, zoom:CGFloat, held:Bool, marker:Bool)->PKStroke? {
        guard held || marker,stroke.mask==nil,stroke.transform.isIdentity,
              stroke.path.count>2,let start=stroke.path.first?.location,
              let end=stroke.path.last?.location else {return nil}
        let dx=end.x-start.x,dy=end.y-start.y
        let distance=hypot(dx,dy)
        guard distance*zoom>=30,distance>max(width*1.25,6) else {return nil}
        let limit=min(14/zoom,max(4/zoom,0.059*distance))
        var last=start,length:CGFloat=0
        for dot in stroke.path {
            let p=dot.location
            guard abs(dy*(p.x-start.x)-dx*(p.y-start.y))<=distance*limit else {return nil}
            length+=hypot(p.x-last.x,p.y-last.y)
            last=p
        }
        guard length<=distance*1.33 else {return nil}
        let level=abs(dy)<min(9/zoom,abs(dx)*0.062)
        let y=(start.y+end.y)/2
        let a=level ? CGPoint(x:start.x,y:y):start
        let b=level ? CGPoint(x:end.x,y:y):end
        return InkCodec.stroke([a,b],pen:Pen(stroke.ink),width:width,ink:stroke.ink)
    }
}

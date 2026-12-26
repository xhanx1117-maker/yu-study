#if SIM_CHECK
import UIKit
import PencilKit

// Only the simulator target contains this local, synthetic-input trace.
final class ProbeWindow:UIWindow {
    private let enabled=ProcessInfo.processInfo.arguments.contains("-FingerTests") && !ProcessInfo.processInfo.arguments.contains("-RouteProbe")
    private var last=Date.distantPast
    private var lastState=""
    private var log=""
    private var snaps=0
    private let folder=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
    override func sendEvent(_ event:UIEvent) {
        super.sendEvent(event)
        guard enabled,event.type == .touches,let touches=event.allTouches,!touches.isEmpty,
              let b=rootViewController?.presentedViewController as? BoardController else {return}
        let moving=touches.allSatisfy{$0.phase == .moved || $0.phase == .stationary}
        let area=b.paperArea
        let state="\(area.pinchGestureRecognizer?.state.rawValue ?? -1)/\(area.panGestureRecognizer.state.rawValue)"
        if moving && lastState==state && Date().timeIntervalSince(last)<0.085 {return}
        last=Date();lastState=state
        let pts=touches.map{ t->String in
            let p=t.location(in:self)
            return "\(t.type.rawValue).\(t.phase.rawValue)@\(Int(p.x)),\(Int(p.y))(\(t.view.map{String(describing:type(of:$0))} ?? "-"))"
        }
        let zoom=String(format:"%.2f / %.2f ... %.2f",area.zoomScale,area.minimumZoomScale,area.maximumZoomScale)
        let scale=String(format:"%.3f",area.pinchGestureRecognizer?.scale ?? -1)
        log+=pts.joined(separator:" ")+" pinch/pan "+state+" scale "+scale+" zoom "+zoom+"\n"
        if !moving {
            let gestures=Set(touches.flatMap{$0.gestureRecognizers ?? []})
            log+=gestures.map{"\(type(of:$0))=\($0.state.rawValue)"}.sorted().joined(separator:" ")+"\n"
            try? log.write(to:folder.appendingPathComponent("touch.txt"),atomically:true,encoding:.utf8)
        }
        if touches.contains(where:{$0.phase == .ended}) && snaps<8 && (touches.count==2 || snaps<4){
            snaps+=1
            let url=folder.appendingPathComponent("pad-\(snaps).png")
            DispatchQueue.main.asyncAfter(deadline:.now()+0.22) { [weak self] in
                guard let self else {return}
                let image=UIGraphicsImageRenderer(bounds:self.bounds).image{_ in
                    _=self.drawHierarchy(in:self.bounds,afterScreenUpdates:false)
                }
                DispatchQueue.global(qos:.utility).async{try? image.pngData()?.write(to:url)}
            }
        }
    }
}
#endif

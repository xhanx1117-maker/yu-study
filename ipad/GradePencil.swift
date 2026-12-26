import UIKit

// A transient correction, deliberately separate from editable PencilKit ink.
// One image and one rectangle per question, shared by the live page and PDF.
// The brush textures are produced offline in scripts/pencil-grades.mjs.
struct GradePencil {
    let number:Int
    let correct:Bool
    let rect:CGRect
    let pigment:UIImage

    @MainActor private static let root=StudyAssets.findRoot()?.appendingPathComponent("grade-ink")
    @MainActor private static var brushes=[String:UIImage]()

    @MainActor private static func brush(_ correct:Bool, _ n:Int)->UIImage? {
        let name=(correct ? "ring":"slash")+String((n-1)%8)+".png"
        if let stored=brushes[name] {return stored}
        guard let path=root?.appendingPathComponent(name).path,
              let image=UIImage(contentsOfFile:path),image.cgImage != nil else {return nil}
        brushes[name]=image
        return image
    }
    @MainActor init?(_ n:Int, _ mark:Pick, _ p:CGPoint, width w:CGFloat, height h:CGFloat,
                     bounds:CGRect, margin:Bool, firstChoice:CGRect?=nil) {
        // A blank answer is a slash only when it has actually been graded.
        // Old manual records without a confirmed selection must not get a pass.
        guard mark.wrong || (mark.choice>0 && mark.omitted != true && mark.keys.contains(mark.choice)),
              let ink=Self.brush(!mark.wrong,n) else {return nil}
        // Some originals label the start as "문 12.". Avoid a stretched
        // ellipse across the prompt. Leave the hit rectangle untouched.
        let ratio=w/h
        let prefix=ratio>2.43 || (ratio>1.93 && w<32)
        let space=prefix && ratio>2.6 && ratio<2.93
        let offset:CGFloat=prefix ? (space ? 0.84:0.31) : -0.11
        let height=max(19,min(37,h*(prefix ? 1.83:2.06)))
        let width=height*(mark.wrong ? 0.85:prefix ? 0.94:ratio>1.2 ? 1.08:0.95)
        var sw=width/0.76,sh=height/0.76
        var x=p.x+h*offset
        var y=p.y-h*0.038
        if margin {
            // Some extracts start at choice 1. Never paint its disk or move
            // the result onto another page when a question spans two columns.
            let room=p.x-bounds.minX-max(w,h)*0.56-2
            guard room>=10 else {return nil}
            sw=min(room,max(w,h)*1.83)
            sh=sw;x=bounds.minX+room-sw*0.5;y=p.y
        }
        // A few very tight layouts start the first choice one line below
        // the number. Reserve the complete disk plus a fine white gutter,
        // including the tapered end of the largest of the eight brushes.
        if !margin && !mark.wrong,let disk=firstChoice {
            let distance=hypot(disk.midX-x,disk.midY-y)
            let free=distance-max(disk.width,disk.height)*0.56-1.4
            let radius=max(sw,sh)*0.49
            if free<radius {
                let pull=min(radius-free,h*0.15)
                guard distance>0,free+pull>0 else {return nil}
                x+=(x-disk.midX)*pull/distance
                y+=(y-disk.midY)*pull/distance
                sw*=(free+pull)/radius
                sh*=(free+pull)/radius
            }
        }
        let fit=min(1,2.14*min(x-bounds.minX,bounds.maxX-x)/sw,
                    2.07*min(y-bounds.minY,bounds.maxY-y)/sh)
        guard fit>0 else {return nil}
        sw*=fit;sh*=fit
        number=n;correct = !mark.wrong;pigment=ink
        rect=CGRect(x:x-sw/2,y:y-sh/2,width:sw,height:sh)
    }
    var leftEdge:CGFloat {rect.minX+rect.width*0.066}
}

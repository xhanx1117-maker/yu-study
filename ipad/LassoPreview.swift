import UIKit
import PencilKit

// The canvas keeps its unmodified drawing throughout the drag. Cover just the
// source with the unselected ink + corrections, then move the selected ink
// below the PDF and marks. Both layers are in *tile* units, not screen pixels.
@MainActor final class LassoPreview {
    private weak var tile:PaperTile?
    private weak var pad:PKCanvasView?
    private let overlay=UIView()
    private let origin=UIImageView()
    private let lifted=UIImageView()
    private let window:InkWindow
    private let source:CGRect
    private let density:CGFloat
    private let limit:CGFloat
    var page:Int {window.page}
    private(set) var landed=false
    var attached:Bool {
        guard let tile,let pad else {return false}
        return tile.canvas === pad && overlay.superview === tile && !pad.isHidden
    }

    init?(tile:PaperTile,page:LassoPage,scale:CGFloat,budget:CGFloat) {
        guard let pad=tile.canvas,!pad.isHidden else {return nil}
        let w=InkWindow(tile)
        var selected=[PKStroke](),remaining=[PKStroke]()
        var bounds=CGRect.null
        for row in page.rows {
            if let placement=row.placement,placement.offset==w.offset,placement.region==w.region {
                selected.append(row.stroke)
                bounds=bounds.union(row.stroke.lassoBounds.intersection(w.region))
            }else{remaining.append(row.stroke)}
        }
        guard !selected.isEmpty,!bounds.isEmpty else {return nil}
        self.tile=tile
        self.pad=pad
        window=w
        density=max(1,scale*max(1,tile.traitCollection.displayScale))
        limit=budget
        source=bounds.insetBy(dx:-2,dy:-2).intersection(w.region)
        let pixels=sample(source)
        // A gesture callback can inherit a dark tool palette's traits.
        // Use the same light appearance as the actual paper, including black
        // ink copied from a different page. Never use a template image.
        tile.traitCollection.performAsCurrent {
            let image=PKDrawing(strokes:selected).image(from:source,scale:pixels)
            lifted.image=image.withRenderingMode(.alwaysOriginal)
            origin.image=tile.restingInk(PKDrawing(strokes:remaining),area:source,scale:pixels)
        }
        guard let image=lifted.image,image.size.width>0,image.size.height>0 else {return nil}
        overlay.isUserInteractionEnabled=false
        overlay.frame=tile.bounds
        origin.backgroundColor=tile.backgroundColor
        origin.frame=local(source)
        lifted.frame=origin.frame
        overlay.addSubview(origin)
        overlay.addSubview(lifted)
    }

    private func local(_ rect:CGRect)->CGRect {
        rect.offsetBy(dx:-window.region.minX,dy:-window.region.minY)
    }
    private func sample(_ rect:CGRect)->CGFloat {
        min(density,sqrt(limit/max(1,rect.width*rect.height)),4096/max(rect.width,rect.height))
    }
    func mount() {
        guard let tile,let pad,tile.canvas === pad else {return}
        // A zoom hand-off may already have an opaque paper patch directly
        // above the canvas. Mount above it but never above transparent PDF type.
        var anchor:UIView=pad
        if let index=tile.subviews.firstIndex(of:pad),
           let patch=tile.subviews.dropFirst(index+1).first as? UIImageView,
           patch.backgroundColor==tile.backgroundColor,tile.backgroundColor != nil {
            anchor=patch
        }
        tile.insertSubview(overlay,aboveSubview:anchor)
    }
    func move(_ transform:CGAffineTransform) {
        guard !landed else {return}
        let column=source.applying(window.shift).applying(transform)
        lifted.frame=column.offsetBy(dx:-window.frame.minX,dy:-window.frame.minY)
    }

    // Both opaque patches contain corrections below the ink. Never keep the
    // old source image when the new background is empty (nil means paper).
    func refreshCorrections(_ page:LassoPage) {
        guard attached,let tile else {remove();return}
        let stationary:PKDrawing
        if landed {
            stationary=page.base.drawing
        } else {
            // During drag or batch preparation the source still contains
            // the selected strokes. They belong only to the transparent lift.
            stationary=PKDrawing(strokes:page.rows.compactMap { row in
                if row.placement?.offset==window.offset && row.placement?.region==window.region {return nil}
                return row.stroke
            })
        }
        tile.traitCollection.performAsCurrent {
            origin.image=tile.restingInk(stationary,area:source,scale:sample(source))
        }
        if landed {land(page)}
    }

    // Acceptance is a storage boundary, not a PencilKit display callback.
    // In the same transaction replace the translucent lift with one opaque
    // composition of the accepted destination (including layer order). This
    // also shields the overlapping part of a short move against double tint.
    func land(_ page:LassoPage) {
        guard attached,let tile else {remove();return}
        var area=lifted.frame.offsetBy(dx:window.region.minX,dy:window.region.minY)
        for row in page.rows where row.placement?.offset==window.offset && row.placement?.region==window.region {
            area=area.union(row.stroke.lassoBounds.insetBy(dx:-2,dy:-2))
        }
        area=area.intersection(window.region)
        guard !area.isEmpty else {remove();return}
        var composite:UIImage?
        tile.traitCollection.performAsCurrent {
            composite=tile.restingInk(page.base.drawing,area:area,scale:sample(area))
        }
        // A failed cover must never leave a second translucent marker on
        // top of the native result or an obsolete patch over the source.
        guard let composite else {remove();return}
        lifted.backgroundColor=tile.backgroundColor
        lifted.image=composite.withRenderingMode(.alwaysOriginal)
        lifted.frame=local(area)
        landed=true
    }
    func remove(){overlay.removeFromSuperview()}
}

// All crops must admit the same transform. Compute their intersection once
// at lift, so coalesced pencil moves never enumerate paths or re-render ink.
struct LassoMotion {
    private let pivot:CGPoint?
    private var lower=CGPoint(x:-CGFloat.infinity,y:-CGFloat.infinity)
    private var upper=CGPoint(x:CGFloat.infinity,y:CGFloat.infinity)
    private var minimum:CGFloat=0.1,maximum:CGFloat=8
    init(_ pages:[Int:LassoPage],pivot:CGPoint?) {
        self.pivot=pivot
        for page in pages.values {for entry in page.rows {
            guard let w=entry.placement else {continue}
            let r=entry.stroke.lassoBounds.intersection(w.region).applying(w.shift)
            guard !r.isEmpty else {continue}
            let frame=w.frame
            lower.x=max(lower.x,frame.minX-r.minX)
            lower.y=max(lower.y,frame.minY-r.minY)
            upper.x=min(upper.x,frame.maxX-r.maxX)
            upper.y=min(upper.y,frame.maxY-r.maxY)
            if let pivot {
                for (pos,center,lo,hi) in [(r.minX,pivot.x,frame.minX,frame.maxX),
                                           (r.maxX,pivot.x,frame.minX,frame.maxX),
                                           (r.minY,pivot.y,frame.minY,frame.maxY),
                                           (r.maxY,pivot.y,frame.minY,frame.maxY)] {
                    let delta=pos-center
                    if abs(delta)<0.001 {continue}
                    let a=(lo-center)/delta,b=(hi-center)/delta
                    minimum=max(minimum,min(a,b))
                    maximum=min(maximum,max(a,b))
                }
            }
        }}
    }
    func transform(from start:CGPoint,to end:CGPoint)->CGAffineTransform {
        guard let p=pivot else {
            return CGAffineTransform(translationX:max(lower.x,min(end.x-start.x,upper.x)),
                                     y:max(lower.y,min(end.y-start.y,upper.y)))
        }
        let x=start.x-p.x,y=start.y-p.y
        let scale=max(minimum,min(maximum,((end.x-p.x)*x+(end.y-p.y)*y)/max(0.01,x*x+y*y)))
        return CGAffineTransform(a:scale,b:0,c:0,d:scale,tx:p.x*(1-scale),ty:p.y*(1-scale))
    }
}

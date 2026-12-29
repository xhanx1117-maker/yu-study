import UIKit
import PencilKit

struct LassoOptions:Codable,Equatable {
    var rectangle=false
    var writing=true
    var marker=true
    func accepts(_ stroke:PKStroke)->Bool {stroke.ink.inkType == .marker ? marker:writing}
    static let key="yu.lasso.options.1"
    static func read(_ store:UserDefaults = .standard)->Self {
        guard let data=store.data(forKey:key),let options=try? JSONDecoder().decode(Self.self,from:data),
              options.writing || options.marker else {return Self()}
        return options
    }
    func save(_ store:UserDefaults = .standard){
        if let data=try? JSONEncoder().encode(self){store.set(data,forKey:Self.key)}
    }
}

// A sheet can display several clipped regions of one original page. Points
// on the column stay fixed in paper units during scrolling, fitting and zoom.
struct InkWindow {
    let page:Int
    let region:CGRect
    let offset:CGPoint
    init(page:Int,region:CGRect,origin:CGPoint){
        self.page=page;self.region=region
        offset=CGPoint(x:origin.x-region.minX,y:origin.y-region.minY)
    }
    @MainActor init(_ tile:PaperTile){
        self.init(page:tile.page,region:tile.region,origin:tile.frame.origin)
    }
    var shift:CGAffineTransform {CGAffineTransform(translationX:offset.x,y:offset.y)}
    var frame:CGRect {region.applying(shift)}
}

extension InkStack {
    // The v1 projection is per native stroke. A nonempty unmasked path
    // always emits a run. Only consult the real projector for masked rows,
    // stopping at the first run. No PK archive or page-wide vector copy.
    func hasLassoLine(size:CGSize)->Bool {
        let strokes=drawing.strokes
        if strokes.contains(where:{$0.mask==nil && !$0.path.isEmpty}) {return true}
        return strokes.enumerated().contains { i,s in
            s.hasLassoLine(size:size,tag:tags[i])
        }
    }
}

extension PKStroke {
    fileprivate func hasLassoLine(size:CGSize,tag:InkTag?)->Bool {
        var one=InkStack(PKDrawing(strokes:[self]))
        one.tags[0]=tag
        return !InkCodec.project(one,size:size).lines.isEmpty
    }

    // A missing portable segment is NOT evidence of empty ink. For an
    // otherwise unselectable straight side remnant prove containment of
    // the *entire* original fill. Never clip it, widen it or invent an axis.
    fileprivate func enclosedSideInk(_ outline:CGPath,in region:CGRect)->Bool {
        guard let mask,path.count>=2,let a=path.first,let b=path.last,
              ink.inkType == .marker || ink.inkType == .monoline,
              (ink.color.inkComponents?.alpha ?? 0)>0,a.opacity>0,b.opacity>0,
              a.size==b.size,a.size.width==a.size.height,a.size.width>0 else {return false}
        let t=transform,sx=hypot(t.a,t.b),sy=hypot(t.c,t.d)
        let width=InkBrush.width(self)
        guard sx.isFinite,sy.isFinite,t.tx.isFinite,t.ty.isFinite,sx>0,sy>0,
              t.a*t.d-t.b*t.c>0.000001,abs(t.a*t.c+t.b*t.d)<0.0001*sx*sy,
              abs(sy/sx-(ink.inkType == .marker ? 1.55:1))<0.001,
              Pen(ink).limits.contains(width) else {return false}
        let start=a.location.applying(t),end=b.location.applying(t)
        let length=hypot(end.x-start.x,end.y-start.y)
        guard length.isFinite,length>1 else {return false}
        let c=(end.x-start.x)/length,s=(end.y-start.y)/length
        var axis=CGAffineTransform(a:c,b:-s,c:s,d:c,tx:-c*start.x-s*start.y,ty:s*start.x-c*start.y)
        // HeldLine also inserts intermediate controls along the ruler.
        // Endpoints alone must never certify a bend or a backtrack.
        var previous = -CGFloat.infinity
        for point in path {
            let p=point.location.applying(t).applying(axis)
            guard point.size==a.size,point.opacity>0,p.x.isFinite,p.x>previous,abs(p.y)<0.001 else {return false}
            previous=p.x
        }
        var matrix=t
        guard let paper=mask.cgPath.copy(using:&matrix),let aligned=paper.copy(using:&axis) else {return false}
        // Both ends and the entire width must be in the straight body.
        // Uncertain edge contact is deliberately not a new hit.
        let body=aligned.boundingBoxOfPath,box=paper.boundingBoxOfPath
        guard !body.isEmpty,body.minX>0,body.maxX<length,
              max(abs(body.minY),abs(body.maxY))<width/2,
              region.contains(box),outline.boundingBoxOfPath.contains(box) else {return false}
        let rule:CGPathFillRule=mask.usesEvenOddFillRule ? .evenOdd:.winding
        let filled=paper.normalized(using:rule)
        let centre=CGPath(rect:CGRect(x:0,y:-0.01,width:length,height:0.02),transform:nil)
        guard !filled.isEmpty,!filled.boundingBoxOfPath.isEmpty,
              aligned.normalized(using:rule).intersection(centre,using:.winding).isEmpty else {return false}
        let loop=outline.normalized(using:.evenOdd)
        let edge=outline.copy(strokingWithWidth:0.02,lineCap:.round,lineJoin:.round,miterLimit:1)
        guard !loop.isEmpty,filled.subtracting(loop,using:.winding).isEmpty,
              filled.intersection(edge,using:.winding).isEmpty else {return false}
        // Check raw contour starts too. A minute detached island must not
        // disappear outside the loop through Boolean path normalization.
        var enclosed=true
        paper.applyWithBlock { element in
            if element.pointee.type == .moveToPoint,
               !outline.contains(element.pointee.points[0],using:.evenOdd) {enclosed=false}
        }
        return enclosed
    }

    var lassoBounds:CGRect {
        if let mask {return renderBounds.intersection(mask.cgPath.boundingBoxOfPath.applying(transform))}
        return renderBounds
    }
    func lassoCopy(_ move:CGAffineTransform)->PKStroke {
        // New identity for a duplicate, preserving the path, pressure,
        // partial erasures and the original nib's grain.
        let copy=PKStrokePath(controlPoints:Array(path),creationDate:Date())
        return PKStroke(ink:ink,path:copy,transform:transform.concatenating(move),mask:mask,randomSeed:randomSeed)
    }
    // A longitudinal erase can remove the entire centre of a ruled marker.
    // Admit only a nonempty side mask inside the constant-width body. Use
    // the full mask envelope, not its intersection with the visible crop.
    private func enclosesMarkerRemnant(_ prior:UIBezierPath,outline:CGPath,region:CGRect)->Bool {
        guard ink.inkType == .marker,(ink.color.inkComponents?.alpha ?? 0)>0,
              let first=path.first,let last=path.last,last.location.x>first.location.x else {return false}
        let sx=hypot(transform.a,transform.b),sy=hypot(transform.c,transform.d)
        let width=InkCodec.paperWidth(first.size.width,kind:.marker)*sx
        let maskBox=prior.cgPath.boundingBoxOfPath
        guard sx>0,sy>0,width.isFinite,abs(transform.a*transform.c+transform.b*transform.d)<0.0001*sx*sy,
              !maskBox.isEmpty,maskBox.minY>0 || maskBox.maxY<0,
              maskBox.minX>=first.location.x,maskBox.maxX<=last.location.x,
              max(abs(maskBox.minY),abs(maskBox.maxY))*sy<=width/2,
              maskBox.height*sy>=Pen.yellow.limits.lowerBound,
              path.allSatisfy({abs($0.location.y)<0.0001 && $0.opacity>0 &&
                  abs($0.size.width-first.size.width)<0.0001 && abs($0.size.height-first.size.width)<0.0001})
        else {return false}
        let full=maskBox.applying(transform)
        guard region.contains(full),outline.boundingBoxOfPath.contains(full) else {return false}
        let filled=prior.cgPath.normalized(using:prior.usesEvenOddFillRule ? .evenOdd:.winding)
        guard !filled.isEmpty,!filled.boundingBoxOfPath.isEmpty else {return false}
        // Bounding boxes alone cannot rule out a notch, hole or gap-only loop.
        let cover=CGPath(rect:full,transform:nil)
        return cover.subtracting(outline,using:.evenOdd).isEmpty
    }
    // A stroke can cross the outline. Keep the outside portion in place,
    // including any holes made by the pixel eraser. Masks live before the
    // stroke transform, even for a ruler line that has been rotated.
    func split(at outline:CGPath,in region:CGRect,allowRemnant:Bool=false)->(inside:PKStroke,outside:PKStroke?)? {
        let box=lassoBounds
        guard !path.isEmpty,!box.isNull,region.intersects(box),outline.boundingBoxOfPath.intersects(box),
              abs(transform.a*transform.d-transform.b*transform.c)>0.000001 else {return nil}
        let prior=mask
        var inside=false,outside=false
        let length=CGFloat(path.count-1)
        let scale=max(0.1,hypot(transform.a,transform.b))
        func test(_ p:CGPoint) {
            if let prior,!prior.contains(p){return}
            let q=p.applying(transform)
            if region.contains(q) && outline.contains(q,using:.evenOdd) {inside=true}
            else {outside=true}
        }
        test(path[0].location)
        if length>0 {
            test(path[path.count-1].location)
            for dot in path.interpolatedPoints(in:0...length,by:.distance(max(0.25,1.35/scale))) {
                if inside && outside {break}
                test(dot.location)
            }
        }
        guard inside else {
            guard allowRemnant,!outside,let prior,
                  enclosesMarkerRemnant(prior,outline:outline,region:region) else {return nil}
            return (self,nil)
        }
        if !outside {return (self,nil)}
        var inverse=transform.inverted()
        let clip=outline.intersection(CGPath(rect:region,transform:nil),using:.evenOdd)
        guard let local=clip.copy(using:&inverse) else {return nil}
        let source=prior?.cgPath.normalized(using:prior?.usesEvenOddFillRule==true ? .evenOdd:.winding)
            ?? CGPath(rect:box.insetBy(dx:-2,dy:-2).applying(inverse),transform:nil)
        let a=source.intersection(local,using:.winding),b=source.subtracting(local,using:.winding)
        guard !a.isEmpty,!b.isEmpty else {return nil}
        var part=lassoCopy(.identity),rest=self
        part.mask=UIBezierPath(cgPath:a)
        rest.mask=UIBezierPath(cgPath:b)
        return (part,rest)
    }
}

struct LassoPage {
    var base:InkStack
    var rows:[InkStack.Entry]
    init(_ source:InkStack){base=source;rows=source.entries()}
    var hasSelection:Bool {rows.contains(where:{$0.picked})}
    mutating func select(_ shape:CGPath,window:InkWindow,options:LassoOptions,tap:Bool,mixedSize:CGSize?=nil){
        var inverse=window.shift.inverted()
        guard let local=shape.copy(using:&inverse) else {return}
        var next=[InkStack.Entry]()
        next.reserveCapacity(rows.count)
        var hitGroup=0
        var hasLine:Bool?
        let intact=mixedSize != nil && rows.count==base.drawing.strokes.count
        let bounds=local.boundingBoxOfPath
        for var row in rows {
            guard !row.picked,options.accepts(row.stroke) else {next.append(row);continue}
            if let pieces=row.stroke.split(at:local,in:window.region,allowRemnant:!tap) {
                if !tap {
                    if let rest=pieces.outside {
                        var kept=row;kept.stroke=rest
                        next.append(kept)
                    }
                    row.stroke=pieces.inside
                }
                row.placement=window
                if tap {hitGroup=row.tag.group}
            } else if intact,!tap,let size=mixedSize,row.tag.legacyWidth==nil,
                      (0...Int(Int32.max)).contains(row.tag.group),(-1...1).contains(row.tag.layer),
                      row.stroke.mask != nil,bounds.intersects(row.stroke.lassoBounds),
                      row.stroke.enclosedSideInk(local,in:window.region),
                      !row.stroke.hasLassoLine(size:size,tag:row.tag) {
                if hasLine==nil {hasLine=base.hasLassoLine(size:size)}
                if hasLine==true {row.placement=window}
            }
            next.append(row)
        }
        // Tapping an explicitly grouped item selects the group. Outlining a
        // region always respects its border and the two target switches.
        if tap,let last=next.lastIndex(where:{$0.picked}) {
            for i in next.indices {
                let row=next[i]
                let same=hitGroup>0 && row.tag.group==hitGroup
                let match=(i==last || same) && options.accepts(row.stroke) &&
                    window.region.contains(row.stroke.lassoBounds)
                // A group tap is not an outline around its side remnants.
                if match,same,!row.picked,let size=mixedSize,row.stroke.mask != nil,
                   !row.stroke.hasLassoLine(size:size,tag:row.tag) {
                    next[i].placement=nil
                } else {next[i].placement=match ? window:nil}
            }
        }
        rows=next
    }

    // Check the staged result, including pages no longer on screen. Empty
    // means an explicit clear. Nonempty PK with zero lines cannot be v1.
    static func canProject(_ staged:[Int:LassoPage],sizes:[CGSize])->Bool {
        staged.allSatisfy { page,slice in
            guard page>0,sizes.indices.contains(page),
                  slice.rows.count==slice.base.drawing.strokes.count else {return false}
            if slice.rows.isEmpty {return slice.base.tags.isEmpty}
            let size=sizes[page]
            return size.width.isFinite && size.height.isFinite && size.width>0 && size.height>0 &&
                slice.base.hasLassoLine(size:size)
        }
    }

    enum Edit {
        case remove,duplicate(CGAffineTransform),move(CGAffineTransform)
        case tint(Int),opacity(CGFloat),layer(Int),front,back,group,ungroup
    }
    @discardableResult mutating func apply(_ edit:Edit)->Bool {
        // A colour change must not turn a legacy brush into a pressure pen.
        if case .tint = edit,rows.contains(where:{$0.picked && $0.tag.legacyWidth != nil}) {return false}
        var copies=[InkStack.Entry]()
        let group:Int,used:Set<Int>,top:Int,bottom:Int
        if case .move = edit {
            // Translation preserves every group and layer, including split rows.
            group=0;used=[];top=0;bottom=0
        }else{
            group=base.nextGroup
            used=Set(base.tags.values.map(\.group))
            top=rows.map{$0.tag.layer}.max() ?? 0
            bottom=rows.map{$0.tag.layer}.min() ?? 0
        }
        var newGroups=[Int:Int]()
        var next=group
        for i in rows.indices {
            guard let w=rows[i].placement else {continue}
            let s=rows[i].stroke
            switch edit {
            case .remove:break
            case .move(let t):
                rows[i].stroke.transform=s.transform.concatenating(w.shift).concatenating(t).concatenating(w.shift.inverted())
            case .duplicate(let t):
                var clone=rows[i]
                clone.stroke=s.lassoCopy(w.shift.concatenating(t).concatenating(w.shift.inverted()))
                let g=clone.tag.group
                if g>0 {
                    if newGroups[g]==nil {
                        while used.contains(next) {next+=1}
                        newGroups[g]=next;next+=1
                    }
                    clone.tag.group=newGroups[g] ?? 0
                }
                rows[i].placement=nil
                copies.append(clone)
            case .tint(let rgb):
                let kind=s.ink.inkType
                let alpha=s.ink.color.inkComponents?.alpha ?? 1
                rows[i].stroke.ink=PKInk(kind,color:UIColor(rgb:rgb).withAlphaComponent(alpha))
            case .opacity(let value):
                if s.ink.inkType == .marker {
                    rows[i].stroke.ink=PKInk(.marker,color:s.ink.color.withAlphaComponent(value))
                }
            case .layer(let value):rows[i].tag.layer=value
            case .front:rows[i].tag.layer=top
            case .back:rows[i].tag.layer=bottom
            case .group:rows[i].tag.group=group
            case .ungroup:rows[i].tag.group=0
            }
        }
        switch edit {
        case .remove:rows.removeAll{$0.picked}
        case .front:rows=rows.filter{!$0.picked}+rows.filter{$0.picked}
        case .back:rows=rows.filter{$0.picked}+rows.filter{!$0.picked}
        case .duplicate:
            // A copy of a clipped stroke must not split or re-mask its source.
            rows=base.entries()+copies
        default:break
        }
        rows.sort{$0.tag.layer<$1.tag.layer}
        base=InkStack.assembled(rows)
        return true
    }
}

// Only the selected ink enters the clip. There is no rendered page, OMR,
// score, answer key or PDF data to accidentally include on copy or save.
struct InkFragment {
    var drawing:PKDrawing
    var bounds:CGRect
    private var oldWidths=[Int:CGFloat]()
    init?(_ pages:[Int:LassoPage]){
        var strokes=[PKStroke]()
        var box=CGRect.null
        for p in pages.keys.sorted() {
            guard let selection=pages[p] else {continue}
            for row in selection.rows {
                guard let w=row.placement else {continue}
                let clipped=row.stroke.lassoBounds.intersection(w.region)
                guard !clipped.isEmpty else {continue}
                let area=clipped.applying(w.shift)
                box=box.union(area)
                var s=row.stroke
                s.transform=s.transform.concatenating(w.shift)
                oldWidths[strokes.count]=row.tag.legacyWidth
                strokes.append(s)
            }
        }
        guard !strokes.isEmpty,!box.isNull,box.width>0,box.height>0 else {return nil}
        drawing=PKDrawing(strokes:strokes)
        bounds=box
    }
    func image(scale:CGFloat)->UIImage {
        let box=bounds.insetBy(dx:-1,dy:-1)
        let safe=min(scale,sqrt(6_000_000/max(1,box.width*box.height)),4096/max(box.width,box.height))
        return drawing.image(from:box,scale:safe)
    }
    func placed(at point:CGPoint,within w:InkWindow)->[InkStack.Entry] {
        let room=w.frame.insetBy(dx:1,dy:1)
        let scale=min(1,room.width/bounds.width,room.height/bounds.height)
        guard scale>0 else {return []}
        let size=CGSize(width:bounds.width*scale,height:bounds.height*scale)
        let x=max(room.minX,min(point.x-size.width/2,room.maxX-size.width))
        let y=max(room.minY,min(point.y-size.height/2,room.maxY-size.height))
        let t=CGAffineTransform(a:scale,b:0,c:0,d:scale,tx:x-bounds.minX*scale-w.offset.x,ty:y-bounds.minY*scale-w.offset.y)
        return drawing.strokes.enumerated().map { i,s in
            InkStack.Entry(stroke:s.lassoCopy(t),tag:InkTag(legacyWidth:oldWidths[i]),placement:w)
        }
    }
}

extension InkCodec {
    // PencilKit may supply no maskedPathRanges for manually constructed
    // two-point paths. Preserve only visible runs in the portable backup.
    static func visibleRanges(_ stroke:PKStroke)->[ClosedRange<CGFloat>] {
        let path=stroke.path
        guard !path.isEmpty else {return []}
        let last=CGFloat(path.count-1)
        guard let mask=stroke.mask else {return [0...last]}
        let known=stroke.maskedPathRanges
        if !known.isEmpty && path.count>2 {return known}
        let region=mask.cgPath,rule:CGPathFillRule=mask.usesEvenOddFillRule ? .evenOdd:.winding
        func contains(_ t:CGFloat)->Bool {
            region.contains(path.interpolatedPoint(at:t).location,using:rule)
        }
        let factor=max(1,hypot(stroke.transform.a,stroke.transform.b))
        var start:CGFloat?=contains(0) ? 0:nil
        var previous:CGFloat=0
        var result=[ClosedRange<CGFloat>]()
        for i in 1..<path.count {
            let a=path[i-1].location,b=path[i].location
            let steps=Int(min(20000,max(1,ceil(hypot(a.x-b.x,a.y-b.y)*factor*1.5))))
            for j in 1...steps {
                let t=CGFloat(i-1)+CGFloat(j)/CGFloat(steps)
                if contains(t) {
                    if start==nil {start=t}
                }else if let first=start {
                    result.append(first...previous)
                    start=nil
                }
                previous=t
            }
        }
        if let first=start {result.append(first...last)}
        return result
    }
}

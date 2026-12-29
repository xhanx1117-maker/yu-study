import UIKit
import PencilKit

enum Pen: String, CaseIterable {
    case black, sky, red, yellow, eraser, custom
    var name: String {
        switch self { case .black:return "검정"; case .sky:return "하늘색"; case .red:return "빨강"; case .yellow:return "노란 형광펜"; case .eraser:return "지우개";case .custom:return "사용자 색상" }
    }
    var color: UIColor {
        switch self {
        case .black:return UIColor(rgb:0x101113)
        case .sky:return UIColor(rgb:0x239edb)
        case .red:return UIColor(rgb:0xdf343a)
        case .yellow:return UIColor(rgb:0xffd922)
        case .eraser:return UIColor(rgb:0x56585d)
        case .custom:return UIColor(rgb:InkPalette.navy)
        }
    }
    var limits: ClosedRange<CGFloat> {
        switch self { case .yellow:return 5...32; case .eraser:return 4...58; default:return 0.6...6 }
    }
    var normal: CGFloat {
        switch self { case .yellow:return 3.3/0.21;case .eraser:return 18;default:return 0.35/0.21 }
    }
    var canAnswer: Bool { self == .black || self == .sky }
    var kind: PKInkingTool.InkType { self == .yellow ? .marker : .monoline }
    var pigment: UIColor { self == .yellow ? color.withAlphaComponent(0.42) : color }
    init(_ ink:PKInk) {
        if ink.inkType == .marker { self = .yellow;return }
        var r:CGFloat=0,g:CGFloat=0,b:CGFloat=0,a:CGFloat=0
        ink.color.resolvedColor(with: UITraitCollection(userInterfaceStyle:.light)).getRed(&r,green:&g,blue:&b,alpha:&a)
        self = r>b+0.18 ? .red : b>r+0.18 ? .sky : .black
    }
}

extension UIColor {
    convenience init(rgb:Int) {
        self.init(red:CGFloat((rgb>>16)&255)/255,green:CGFloat((rgb>>8)&255)/255,blue:CGFloat(rgb&255)/255,alpha:1)
    }
}

enum BoardMode {case write,lasso,pan}

@MainActor
final class PenSettings {
    private let defaults:UserDefaults
    static let base="yu.pen.v1."
    var mode:BoardMode = .write
    var writers:InkPalette {didSet{if writers != oldValue {save(writers)}}}
    var markers:InkPalette {didSet{if markers != oldValue {save(markers)}}}
    private func save(_ bank:InkPalette){
        if let data=try? JSONEncoder().encode(bank) {
            defaults.set(data,forKey:Self.base+(bank.marker ? "markers":"writers"))
        }
    }
    var lastColor:Pen = .black
    var previous:Pen = .black
    var tool:Pen = .black {
        didSet {
            mode = .write
            if oldValue != .eraser {previous=oldValue}
            if tool != .eraser {
                defaults.set(tool.rawValue,forKey:Self.base+"pen")
                if tool != .yellow {
                    writers.use(tool)
                    lastColor=tool
                    defaults.set(tool.rawValue,forKey:Self.base+"writer")
                }
            }
        }
    }
    var pressure=false {didSet{defaults.set(pressure,forKey:Self.base+"pressure")}}
    var holdLine=true {didSet{defaults.set(holdLine,forKey:Self.base+"holdLine")}}
    var markerLine=true {didSet{defaults.set(markerLine,forKey:Self.base+"markerLine")}}
    static let defaultMarkerOpacity:CGFloat=0.32
    var opacity:CGFloat=PenSettings.defaultMarkerOpacity {didSet{defaults.set(Double(opacity),forKey:Self.base+"opacity")}}
    var markerOnly=false {didSet{defaults.set(markerOnly,forKey:Self.base+"markerOnly")}}
    var returnAfterErasing=false {didSet{defaults.set(returnAfterErasing,forKey:Self.base+"return")}}
    var isolateMarker:Bool {mode == .write && tool == .eraser && markerOnly}
    var color:UIColor {
        if tool == .eraser {return tool.color}
        return UIColor(rgb:bank.selected).withAlphaComponent(isMarker ? opacity:1)
    }
    // Ink is persisted per thousandth of the page. Presets are in mm
    // relative to a 210 mm A4 study sheet, regardless of zoom or orientation.
    var millimetres:CGFloat {
        get {width*0.21}
        set {width=newValue/0.21}
    }
    var widthLabel:String {
        tool == .eraser ? String(format:"%.0f",width) : Self.measure(millimetres)
    }
    static func measure(_ value:CGFloat)->String {
        let small=abs((value*10).rounded()-value*10)>0.001
        return String(format:small ? "%.2f mm":"%.1f mm",Double(value))
    }
    var part=false { didSet { defaults.set(part,forKey:Self.base+"part") } }
    var automatic=true { didSet { defaults.set(automatic,forKey:Self.base+"auto") } }
    var width:CGFloat {
        get {
            let group=tool == .eraser || tool == .yellow ? tool.rawValue:"writer"
            var key=Self.base+"size."+group
            if defaults.object(forKey:key)==nil {key=Self.base+"size."+tool.rawValue}
            guard defaults.object(forKey:key) != nil else { return tool.normal }
            return min(tool.limits.upperBound,max(tool.limits.lowerBound,CGFloat(defaults.double(forKey:key))))
        }
        set {
            let group=tool == .eraser || tool == .yellow ? tool.rawValue:"writer"
            defaults.set(Double(min(tool.limits.upperBound,max(tool.limits.lowerBound,newValue))),forKey:Self.base+"size."+group)
        }
    }
    init(_ defaults:UserDefaults = .standard) {
        self.defaults=defaults
        let writer=Pen(rawValue:defaults.string(forKey:Self.base+"writer") ?? "") ?? .black
        writers=InkPalette.load(defaults,key:Self.base+"writers",marker:false,initial:writer)
        markers=InkPalette.load(defaults,key:Self.base+"markers",marker:true,initial:.yellow)
        self.lastColor=writers.pen
        // Keep the previous writing width when upgrading from per-colour settings.
        if defaults.object(forKey:Self.base+"size.writer")==nil,
           let previous=defaults.object(forKey:Self.base+"size."+writer.rawValue) as? NSNumber {
            defaults.set(previous,forKey:Self.base+"size.writer")
        }
        self.pressure=defaults.bool(forKey:Self.base+"pressure")
        self.holdLine=defaults.object(forKey:Self.base+"holdLine") as? Bool ?? true
        self.markerLine=defaults.object(forKey:Self.base+"markerLine") as? Bool ?? true
        self.markerOnly=defaults.bool(forKey:Self.base+"markerOnly")
        self.returnAfterErasing=defaults.bool(forKey:Self.base+"return")
        if defaults.object(forKey:Self.base+"opacity") != nil {self.opacity=min(0.7,max(0.15,CGFloat(defaults.double(forKey:Self.base+"opacity"))))}
        self.part=defaults.object(forKey:Self.base+"part") as? Bool ?? true
        self.automatic=defaults.object(forKey:Self.base+"auto") as? Bool ?? true
        self.tool=defaults.string(forKey:Self.base+"pen")==Pen.yellow.rawValue ? .yellow:writers.pen
    }
    var pencil: PKTool {
        if mode == .lasso {return PKLassoTool()}
        if tool == .eraser { return part ? PKEraserTool(.bitmap,width:width) : PKEraserTool(.vector) }
        let kind:PKInkingTool.InkType = pressure && tool != .yellow ? .pen:tool.kind
        // The monoline tool takes a radius. The UI, number-region trail,
        // held lines, and portable representation all specify the diameter.
        return PKInkingTool(kind,color:color,width:kind == .monoline ? width/2:width)
    }
    // The eraser is temporary. Selecting a tool restores its own palette
    // and width, without treating it as a tap on a specific colour.
    func toggleEraser() { tool = tool == .eraser ? previous : .eraser }
}

enum InkCodec {
    // PencilKit control point sizes are nib-specific. They are not the
    // width shown on paper. Use paper units at the editor/backup boundary.
    // Marker edges feather inwards at fine widths and slightly outwards at
    // heavy widths. The two endpoints come from measuring a transparent
    // PencilKit sheet on iPadOS 26 and 27. Invert the same ramp when making
    // portable strokes so repeating a backup never accumulates a width error.
    private static func markerScale(_ value:CGFloat,intoNib:Bool)->CGFloat {
        let paper:ClosedRange<CGFloat> = 9...16
        let nib:ClosedRange<CGFloat> = 9.34...15.82
        let from=intoNib ? paper:nib, to=intoNib ? nib:paper
        let t=min(1,max(0,(value-from.lowerBound)/(from.upperBound-from.lowerBound)))
        let fine=to.lowerBound-from.lowerBound, thick=to.upperBound-from.upperBound
        return max(0,value+fine+(thick-fine)*t)
    }
    static func pointSize(_ width:CGFloat,kind:PKInkingTool.InkType)->CGFloat {
        switch kind {
        case .monoline:return 2+width*0.5
        case .marker:return 2*markerScale(width,intoNib:true)
        default:return width
        }
    }
    static func paperWidth(_ size:CGFloat,kind:PKInkingTool.InkType)->CGFloat {
        switch kind {
        case .monoline:return max(0,(size-2)*2)
        case .marker:return markerScale(size*0.5,intoNib:false)
        default:return size
        }
    }
    static func stroke(_ points:[CGPoint], pen:Pen,width:CGFloat,ink:PKInk?=nil) -> PKStroke {
        let source=points.count == 1 ? [points[0],CGPoint(x:points[0].x+0.02,y:points[0].y)] : points
        let brush=ink ?? PKInk(pen.kind,color:pen.pigment)
        let diameter=pointSize(width,kind:brush.inkType)
        // The system marker feathers outside its endpoints and its nib has
        // a different footprint when turned. On a corrected line rotate the
        // nib with the stroke, then trim the soft fringe to the same round
        // outline shown while the user holds and pivots the straightedge.
        // A real PKStroke retains native lasso, partial erasing and undo.
        var frame=CGAffineTransform.identity
        var mask:UIBezierPath?
        if brush.inkType == .marker,let start=source.first,let end=source.last {
            let dx=end.x-start.x,dy=end.y-start.y,length=hypot(dx,dy)
            if length>1,width>0 {
                let c=dx/length,s=dy/length
                // Allow rounding of archived vector points. Never trim
                // freehand ink that curves or travels past either end.
                let fits=source.allSatisfy { p in
                    let x=p.x-start.x,y=p.y-start.y,u=x*c+y*s
                    return abs(y*c-x*s)<0.3 && u >= -0.01 && u<=length+0.01
                }
                if fits {
                    // Extend only the transverse coverage behind the mask.
                    // The x axis stays unit length so a lasso resize and
                    // portable stroke width both continue to scale once.
                    let bleed:CGFloat=1.55,r=width/2
                    frame=CGAffineTransform(a:c,b:s,c:-s*bleed,d:c*bleed,tx:start.x,ty:start.y)
                    let strip=CGRect(x:-r,y:-r,width:length+width,height:width)
                    var localMask=CGAffineTransform(scaleX:1,y:1/bleed)
                    mask=UIBezierPath(cgPath:CGPath(roundedRect:strip,cornerWidth:r,cornerHeight:r,transform:&localMask))
                }
            }
        }
        let local=frame.inverted()
        let dots=source.enumerated().map { i,p in
            PKStrokePoint(location:p.applying(local),timeOffset:TimeInterval(i)/120,size:CGSize(width:diameter,height:diameter),
                          opacity:1,force:1,azimuth:0,altitude:.pi/2)
        }
        return PKStroke(ink:brush,path:PKStrokePath(controlPoints:dots,creationDate:Date()),transform:frame,mask:mask)
    }
    static func decode(_ page:InkPage?,size:CGSize,legacy:CGAffineTransform = .identity) -> PKDrawing {
        guard let page else {return PKDrawing()}
        return (try? openPage(page,size:size,legacy:legacy).drawing) ?? displayOnly(page,size:size,legacy:legacy)
    }

    // Only for rendering a protected page. This fallback never grants write access.
    static func displayOnly(_ page:InkPage,size:CGSize,legacy:CGAffineTransform)->PKDrawing {
        if page.inkMask==nil,page.inkBrush==nil || page.inkBrush?.v==1,
           let value=page.pencilKit,!value.isEmpty,value.utf8.count<=48*1024*1024,
           let data=Data(base64Encoded:value),!InkMaskEnvelope.recognizes(data),
           let pk=try? PKDrawing(data:data),!pk.strokes.isEmpty {
            return page.projection != 2 && !legacy.isIdentity ? pk.transformed(using:legacy):pk
        }
        let strokes:[PKStroke]=page.strokes.compactMap { s in
            guard let pen=Pen(rawValue:s.tool),pen != .eraser,pen.limits.contains(s.width),
                  !s.points.isEmpty,s.points.count%2==0 else {return nil}
            let pts=stride(from:0,to:s.points.count,by:2).map { i in
                CGPoint(x:CGFloat(s.points[i])*size.width/10000,y:CGFloat(s.points[i+1])*size.height/10000)
            }
            let tint=s.rgb.flatMap { rgb ->PKInk? in
                guard (0...0xffffff).contains(rgb) else {return nil}
                let a:CGFloat=pen == .yellow ? min(1,max(0,s.alpha ?? 0.42)):1
                return PKInk(pen.kind,color:UIColor(rgb:rgb).withAlphaComponent(a))
            }
            return stroke(pts,pen:pen,width:s.width,ink:tint)
        }
        return PKDrawing(strokes:strokes)
    }
    // On a constructed two-point ruler stroke the system can return no
    // maskedPathRanges even though the round strip is fully visible. Test
    // its centre line in the same local coordinates as the mask. A pixel
    // eraser may have split it into several pieces. Never join across a gap.
    private static func rulerPieces(_ s:PKStroke, radius:CGFloat)->[(CGPoint,CGPoint)]? {
        guard s.ink.inkType == .marker,let mask=s.mask,
              let a=s.path.first?.location,let b=s.path.last?.location,
              abs(a.x)<0.35,abs(a.y)<0.35,abs(b.y)<0.35,b.x>1,b.x<10000,
              s.path.allSatisfy({abs($0.location.y)<0.35}) else {return nil}
        let shape=mask.cgPath,rule:CGPathFillRule=mask.usesEvenOddFillRule ? .evenOdd:.winding
        let steps=Int(ceil(b.x*1.5))
        var start:CGFloat?
        var result=[(CGPoint,CGPoint)]()
        func visible(_ x:CGFloat)->Bool {shape.contains(CGPoint(x:x,y:0),using:rule)}
        for i in 0...steps {
            let x=CGFloat(i)*b.x/CGFloat(steps)
            let inside=visible(x)
            if inside,start==nil {start=x}
            if let first=start,(!inside || i==steps) {
                // Leave room for the round caps of the portable stroke on
                // newly cut sides. Do not shorten untouched endpoints.
                let last=inside ? b.x:max(first,x-b.x/CGFloat(steps))
                let inset=min(radius,(last-first)/2)
                let left=first+(first>0 ? inset:0)
                let right=last-(last<b.x ? inset:0)
                result.append((CGPoint(x:left,y:0),CGPoint(x:right,y:0)))
                start=nil
            }
        }
        return result
    }
    static func lines(_ drawing:PKDrawing,size:CGSize) -> [StrokeLine] {
        project(InkStack(drawing),size:size).lines
    }
    static func project(_ state:InkStack,size:CGSize)->(lines:[StrokeLine],parts:[Int]) {
        // Web backups and PDF export keep visible vector segments, including
        // cuts from the pixel eraser. The PencilKit archive preserves pressure.
        func unit(_ n:CGFloat)->Int { Int(min(10000,max(0,(n*10000).rounded()))) }
        var out=[StrokeLine]()
        var parts=[Int]()
        for (i,s) in state.drawing.strokes.enumerated() {
            let start=out.count
            defer {parts.append(out.count-start)}
            let path=s.path
            guard !path.isEmpty else {continue}
            let pen=Pen(s.ink)
            let pigment=s.ink.color.inkComponents
            let alpha=pen == .yellow ? pigment?.alpha:nil
            let ratio=hypot(s.transform.a,s.transform.b)
            let w=InkBrush.width(s,legacy:state.tags[i]?.legacyWidth)
            let width=min(pen.limits.upperBound,max(pen.limits.lowerBound,(w*100).rounded()/100))
            if let pieces=rulerPieces(s,radius:width/(2*max(0.01,ratio))) {
                // A centre-line segment at one end does not prove that an
                // isolated side strip at the other end was represented.
                if pieces.count != 1 || pieces[0].0.x>0.35 || pieces[0].1.x<path[path.count-1].location.x-0.35 {
                    out.append(contentsOf:remainingMarkerBands(s,size:size,diameter:w,centre:pieces,width:width))
                }
                for (first,last) in pieces {
                    let points=[first,last].flatMap { dot -> [Int] in
                        let p=dot.applying(s.transform)
                        return [unit(p.x/size.width),unit(p.y/size.height)]
                    }
                    out.append(StrokeLine(tool:pen.rawValue,width:width,points:points,rgb:pigment?.rgb,alpha:alpha))
                }
                continue
            }
            let ranges=visibleRanges(s)
            for range in ranges {
                var points=[Int]()
                func add(_ dot:PKStrokePoint) {
                    let p=dot.location.applying(s.transform)
                    let x=unit(p.x/size.width), y=unit(p.y/size.height)
                    if points.count>=2 && points[points.count-2]==x && points.last==y {return}
                    if points.count>=99998 {
                        out.append(StrokeLine(tool:pen.rawValue,width:width,points:points,rgb:pigment?.rgb,alpha:alpha))
                        points=Array(points.suffix(2))
                    }
                    points.append(x);points.append(y)
                }
                if range.lowerBound==range.upperBound { add(path.interpolatedPoint(at:range.lowerBound)) }
                else {
                    for p in path.interpolatedPoints(in:range,by:.distance(pen == .yellow ? 2.0 : 1.25)) { add(p) }
                    add(path.interpolatedPoint(at:range.upperBound))
                }
                if !points.isEmpty { out.append(StrokeLine(tool:pen.rawValue,width:width,points:points,rgb:pigment?.rgb,alpha:alpha)) }
            }
        }
        return (out,parts)
    }
    static func encode(_ drawing:PKDrawing,size:CGSize) -> (String,[StrokeLine]) {
        let lines=lines(drawing,size:size)
        let bytes=lines.isEmpty ? "" : drawing.dataRepresentation().base64EncodedString()
        return (bytes,lines)
    }
}

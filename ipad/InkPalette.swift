import UIKit

extension UIColor {
    var inkComponents:(rgb:Int,alpha:CGFloat)? {
        var r:CGFloat=0,g:CGFloat=0,b:CGFloat=0,a:CGFloat=1
        let color=resolvedColor(with:UITraitCollection(userInterfaceStyle:.light))
        guard color.getRed(&r,green:&g,blue:&b,alpha:&a),r.isFinite,g.isFinite,b.isFinite,a.isFinite else {return nil}
        func byte(_ v:CGFloat)->Int {Int((min(1,max(0,v))*255).rounded())}
        return ((byte(r)<<16)|(byte(g)<<8)|byte(b),min(1,max(0,a)))
    }
}

// An RGB value never grants answer input. Only the two original writing
// colours in the pen bank have that role. Markers always remain annotations.
struct InkPalette:Codable,Equatable {
    static let black=0x000000, sky=0x76a5ff, red=0xff4524, navy=0x1d1154
    static let yellow=0xfff65e, green=0x679a35, violet=0x602fe6
    static let slots=8
    static func base(_ marker:Bool)->[Int]{marker ? [yellow,green,violet]:[black,sky,red,navy]}
    static func name(_ rgb:Int)->String {
        switch rgb {
        case black:return "검정"
        case sky:return "하늘색"
        case red:return "빨강"
        case navy:return "남색"
        case yellow:return "노랑"
        case green:return "초록"
        case violet:return "보라"
        default:return hex(rgb)
        }
    }
    static func hex(_ rgb:Int)->String {String(format:"#%06X",rgb)}
    static func parse(_ value:String)->Int? {
        var digits=value.trimmingCharacters(in:.whitespacesAndNewlines)
        if digits.hasPrefix("#"){digits.removeFirst()}
        guard digits.count==6,digits.allSatisfy({$0.isHexDigit}) else {return nil}
        return Int(digits,radix:16)
    }
    struct Style:Codable,Equatable {
        var rgb:Int
        var width:CGFloat
        var pressure:Bool
        var straight:Bool
        var opacity:CGFloat
    }
    var marker:Bool
    var selected:Int
    private(set) var saved=[Int]()
    private(set) var styles=[Style]()
    var builtins:[Int]{Self.base(marker)}
    var favorites:[Int]{builtins+saved}
    // A free selection is always available until the next colour is chosen.
    // It never evicts a pinned colour or a protected answer swatch.
    var visible:[Int]{favorites.contains(selected) ? favorites:favorites+[selected]}
    var pen:Pen {
        if marker {return .yellow}
        switch selected {
        case Self.black:return .black
        case Self.sky:return .sky
        case Self.red:return .red
        default:return .custom
        }
    }
    init(marker:Bool,initial:Pen = .black) {
        self.marker=marker
        selected=marker ? Self.yellow:Self.black
        if !marker {use(initial)}
    }
    mutating func use(_ p:Pen){
        guard !marker else {return}
        switch p {
        case .sky:selected=Self.sky
        case .red:selected=Self.red
        case .black:selected=Self.black
        default:break
        }
    }
    @discardableResult mutating func pin(_ rgb:Int)->Bool {
        guard (0...0xffffff).contains(rgb),!favorites.contains(rgb),favorites.count<Self.slots else {return false}
        saved.append(rgb);return true
    }
    mutating func remove(_ rgb:Int){
        saved.removeAll{$0==rgb}
        if rgb==selected && !builtins.contains(rgb){selected=builtins[0]}
    }
    mutating func store(_ value:Style){
        guard (0...0xffffff).contains(value.rgb),pen.limits.contains(value.width),
              (0.15...0.7).contains(value.opacity),styles.count<8,!styles.contains(value) else {return}
        styles.append(value)
    }
    mutating func removeStyle(_ style:Style){styles.removeAll{$0==style}}
    static func load(_ defaults:UserDefaults,key:String,marker:Bool,initial:Pen)->Self {
        var value=Self(marker:marker,initial:initial)
        if let data=defaults.data(forKey:key),data.count<=8192,
           let last=try? JSONDecoder().decode(Self.self,from:data),last.marker==marker {
            for rgb in last.saved {value.pin(rgb)}
            for style in last.styles {value.store(style)}
            if (0...0xffffff).contains(last.selected) {value.selected=last.selected}
        }
        return value
    }
}

extension PenSettings {
    var isMarker:Bool {tool == .yellow || (tool == .eraser && previous == .yellow)}
    var bank:InkPalette {isMarker ? markers:writers}
    var style:InkPalette.Style {
        InkPalette.Style(rgb:bank.selected,width:width,pressure:!isMarker && pressure,
                         straight:isMarker ? markerLine:holdLine,opacity:isMarker ? opacity:0.42)
    }
    func updateBank(_ edit:(inout InkPalette)->Void) {
        var updated=bank
        edit(&updated)
        if updated.marker {markers=updated} else {writers=updated}
    }
    func pick(_ rgb:Int,marker:Bool) {
        guard (0...0xffffff).contains(rgb) else {return}
        if marker {
            markers.selected=rgb
            tool = .yellow
        } else {
            writers.selected=rgb
            tool=writers.pen
        }
    }
    func restoreStyle(_ style:InkPalette.Style) {
        let highlighter=isMarker
        pick(style.rgb,marker:highlighter)
        width=style.width
        if highlighter {opacity=style.opacity;markerLine=style.straight}
        else {pressure=style.pressure;holdLine=style.straight}
    }
}

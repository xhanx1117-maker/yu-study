import CoreGraphics

/// Convert native PDF user space (bottom left, possibly rotated or offset)
/// to the same top-left page space as the persisted ink, picks and topic cuts.
/// Always fit *both* smaller and larger sources; no implicit centering.
struct SheetProjection {
    let box: CGRect
    let turns: Int
    var paperWidth: CGFloat { turns % 2 == 0 ? box.width : box.height }
    var paperHeight: CGFloat { turns % 2 == 0 ? box.height : box.width }
    var pageSize: CGSize { CGSize(width:1000,height:1000*paperHeight/paperWidth) }
    init?(_ page: CGPDFPage) {
        let box = page.getBoxRect(.cropBox).intersection(page.getBoxRect(.mediaBox))
        guard !box.isNull, !box.isEmpty, box.width.isFinite, box.height.isFinite,
              box.width > 0, box.height > 0 else { return nil }
        self.box = box
        turns = ((Int(page.rotationAngle)/90)%4+4)%4
    }
    func topLeft(_ size: CGSize) -> CGAffineTransform {
        let sx = size.width/paperWidth, sy = size.height/paperHeight
        switch turns {
        case 1: return CGAffineTransform(a:0,b:sy,c:sx,d:0,tx:-box.minY*sx,ty:-box.minX*sy)
        case 2: return CGAffineTransform(a:-sx,b:0,c:0,d:sy,tx:box.maxX*sx,ty:-box.minY*sy)
        case 3: return CGAffineTransform(a:0,b:-sy,c:-sx,d:0,tx:box.maxY*sx,ty:box.maxX*sy)
        default:return CGAffineTransform(a:sx,b:0,c:0,d:-sy,tx:-box.minX*sx,ty:box.maxY*sy)
        }
    }
    // Version 1.0.x centered an undersized PDF inside the 1000-point canvas.
    // Map only old native ink, never OMR positions or web-only vector rows.
    func legacyInkTransform(_ page:CGPDFPage)->CGAffineTransform {
        let target=CGRect(origin:.zero,size:pageSize)
        let old=box.applying(page.getDrawingTransform(.cropBox,rect:target,rotate:0,preserveAspectRatio:true))
        guard !old.isEmpty,old.width>0,old.height>0,abs(old.width-target.width)>0.01 else {return .identity}
        let x=target.width/old.width,y=target.height/old.height
        return CGAffineTransform(a:x,b:0,c:0,d:y,tx:-old.minX*x,ty:-(target.height-old.maxY)*y)
    }
    static func paint(_ page: CGPDFPage, in c: CGContext, size: CGSize, rect: CGRect, crop: CGRect) {
        guard let source = SheetProjection(page) else { return }
        c.saveGState()
        defer { c.restoreGState() }
        c.translateBy(x:-rect.minX,y:-rect.minY)
        c.clip(to:crop.intersection(CGRect(origin:.zero,size:size)))
        c.concatenate(source.topLeft(size))
        c.interpolationQuality = .high
        c.drawPDFPage(page)
    }
}

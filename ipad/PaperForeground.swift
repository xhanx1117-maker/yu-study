import UIKit

/// The canvas can stay live under the page if the paper, rather than its
/// printed ink, is transparent. Flatten on white first: a scan, a PDF with
/// an opaque background and a page with no background then behave alike.
enum PaperForeground {
    static func render(_ pdf:CGPDFPage,size:CGSize,rect:CGRect,crop:CGRect,scale:CGFloat,
                       cancelled:()->Bool)->UIImage? {
        let w=Int(ceil(rect.width*scale)), h=Int(ceil(rect.height*scale))
        let info=CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue
        guard !cancelled(),w>0,h>0,let space=CGColorSpace(name:CGColorSpace.sRGB),
              let c=CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:0,
                              space:space,bitmapInfo:info) else {return nil}
        c.setFillColor(red:1,green:1,blue:1,alpha:1)
        c.fill(CGRect(x:0,y:0,width:w,height:h))
        c.translateBy(x:0,y:CGFloat(h))
        // Match the exact bounds of the image view, including fractional
        // page crops. Do not round the clipping origin or answer positions.
        c.scaleBy(x:CGFloat(w)/rect.width,y:-CGFloat(h)/rect.height)
        SheetProjection.paint(pdf,in:c,size:size,rect:rect,crop:crop)
        guard !cancelled() else {return nil}
        c.flush()
        guard let buffer=c.data else {return nil}
        removePaper(buffer.assumingMemoryBound(to:UInt32.self),stride:c.bytesPerRow/4,width:w,height:h,cancelled:cancelled)
        guard !cancelled(),let cg=c.makeImage() else {return nil}
        return UIImage(cgImage:cg,scale:scale,orientation:.up)
    }

    // A white-backed pixel p is (p-m) of printed pigment and m of paper,
    // where m=min(R,G,B). Subtracting m from *all four* channels yields
    // valid premultiplied BGRA. On white this recovers the original exactly.
    // On a highlight H, grey type becomes p*H, including its antialiased
    // edges. No thresholds or halos. This runs once per tile, off the main
    // thread, never on Pencil moves, undo or changes to the drawing.
    private static func removePaper(_ pixels:UnsafeMutablePointer<UInt32>,stride:Int,width:Int,height:Int,
                                    cancelled:()->Bool) {
        for y in 0..<height {
            if y%64==0 && cancelled() {return}
            let row=pixels.advanced(by:y*stride)
            for x in 0..<width {
                let p=row[x]
                if p == UInt32.max {row[x]=0;continue}
                let m=min(p & 255,min((p >> 8) & 255,(p >> 16) & 255))
                row[x]=p &- (m &* 0x01010101)
            }
        }
    }
}

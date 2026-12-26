#if SIM_CHECK
import UIKit

extension StudyController {
    // Read the marks drawn by the PDF renderer in device pixels, independently
    // from the coordinates returned by the answer gesture recognizer.
    func projectionProof() async throws {
        guard let url=StudyAssets.findRoot()?.appendingPathComponent("projection.pdf"),
              let pdf=CGPDFDocument(url as CFURL),pdf.numberOfPages==9 else {throw StudyError("missing geometry test input")}
        let source=try Data(contentsOf:url)
        let renderer=PaperRenderer(source)
        let labels:[(CGFloat,CGFloat)]=[(0.062,0.149),(0.148,0.283),(0.36,0.23),(0.48,0.666),(0.563,0.129),(0.564,0.932),(0.936,0.845),(0.066,0.835)]
        var tested=0
        for n in 1...pdf.numberOfPages {
            guard let page=pdf.page(at:n),let s=SheetProjection(page) else {throw StudyError("invalid geometry test page")}
            let size=s.pageSize,full=CGRect(origin:.zero,size:size)
            let old=page.getDrawingTransform(.cropBox,rect:full,rotate:0,preserveAspectRatio:true)
            let oldRect=s.box.applying(old)
            note("projection","Page \(n) PDF \(s.box) rotation \(page.rotationAngle), old \(oldRect), board \(size)")
            let points=labels.map{ x,y -> CGPoint in
                let uv:(CGFloat,CGFloat)
                switch page.rotationAngle {
                case 90:uv=(1-y,x)
                case 180:uv=(1-x,1-y)
                case 270:uv=(y,1-x)
                default:uv=(x,y)
                }
                return CGPoint(x:uv.0*size.width,y:uv.1*size.height)
            }
            for pass in 0...2 {
                let pick=points[pass==1 ? 1:6]
                let rect=pass==0 ? full : CGRect(x:pick.x-31.25,y:pick.y-24.75,width:58.5,height:54.25)
                let crop=pass==2 ? rect.insetBy(dx:4,dy:6):full
                let scale:CGFloat=pass==0 ? 1:4
                let image:UIImage?=await withCheckedContinuation { continuation in
                    _=renderer.render(page:n,size:size,rect:rect,crop:crop,scale:scale,foreground:true){ image in continuation.resume(returning:image) }
                }
                guard let cg=image?.cgImage else { throw StudyError("projection image") }
                let w=cg.width,h=cg.height
                guard let c=CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:w,space:CGColorSpaceCreateDeviceGray(),bitmapInfo:0),let data=c.data else {throw StudyError("projection buffer")}
                c.setFillColor(gray:1,alpha:1)
                c.fill(CGRect(x:0,y:0,width:w,height:h))
                c.draw(cg,in:CGRect(x:0,y:0,width:w,height:h))
                let pix=data.assumingMemoryBound(to:UInt8.self)
                for p in points where rect.contains(p) {
                    let expected=CGPoint(x:(p.x-rect.minX)*scale,y:(p.y-rect.minY)*scale)
                    let side=Int(11*scale)
                    var total=0.0,sx=0.0,sy=0.0
                    for y in max(0,Int(expected.y)-side)..<min(h,Int(expected.y)+side) {
                        for x in max(0,Int(expected.x)-side)..<min(w,Int(expected.x)+side) {
                            let v=Double(255-pix[y*w+x])
                            sx+=(Double(x)+0.5)*v;sy+=(Double(y)+0.5)*v;total+=v
                        }
                    }
                    guard total>100,hypot(sx/total-expected.x,sy/total-expected.y)<1.15 else {
                        throw StudyError("PDF projected mark \(n) \(pass): \(expected), observed \(sx/total), \(sy/total)")
                    }
                    tested+=1
                }
                withExtendedLifetime(c){}
            }
        }
        guard tested==90 else {throw StudyError("missing projection cases")}
        note("trace","90 printed marks matched in full pages, zoom tiles and crops, including rotated PDFs")
    }
}
#endif

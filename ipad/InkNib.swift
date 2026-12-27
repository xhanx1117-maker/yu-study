import UIKit
import PencilKit

// PKDrawing(data:) can report .pen while retaining the monoline renderer.
// A control-point diameter, pressure sample, colour or portable stroke index
// cannot disambiguate the two. Test the native ink on fixed synthetic paths.
// Never draw the user's page here, and never rewrite the native ink.
struct InkNib {
    var mono=IndexSet()
    var uncertain=IndexSet()
    var probes=0
    #if SIM_CHECK
    var sample="none"
    #endif

    init(_ strokes:[PKStroke],cancellable:Bool=false) {
        // Only share by immutable native identity, never Swift inkType/color
        // equality. Keep the identities alive until the last lookup.
        var seen=[ObjectIdentifier:Int]()
        var keys=[AnyObject](),inks=[PKInk](),indices=[(Int,Int)]()
        for (i,stroke) in strokes.enumerated() {
            let ink=stroke.ink
            guard ink.inkType == .pen else {continue}
            let key=ink as AnyObject
            let id=ObjectIdentifier(key)
            let index=seen[id] ?? inks.count
            if index==inks.count {
                seen[id]=index
                keys.append(key)
                inks.append(ink)
            }
            indices.append((i,index))
        }
        withExtendedLifetime(keys) {}
        probes=inks.count
        guard probes>0 else {return}
        var styles=[Style]()
        for start in stride(from:0,to:inks.count,by:32) {
            // Only the throwing save verifier opts in and immediately
            // propagates cancellation. Never project a partial result.
            if cancellable && Task.isCancelled {return}
            let end=min(start+32,inks.count)
            let batch=inks[start..<end]
            var detail=""
            let measured=autoreleasepool {Self.measure(batch,detail:&detail)}
            #if SIM_CHECK
            if start==0 {sample=detail.isEmpty ? "unavailable":detail}
            #endif
            styles.append(contentsOf:measured ?? Array(repeating:.unknown,count:batch.count))
        }
        for (i,index) in indices {
            switch styles[index] {
            case .monoline:mono.insert(i)
            case .unknown:uncertain.insert(i)
            case .pen:break
            }
        }
    }

    func kind(_ stroke:PKStroke,at i:Int)->PKInkingTool.InkType {
        mono.contains(i) ? .monoline:stroke.ink.inkType
    }

    private enum Style {case pen,monoline,unknown}

    // Each row contains the candidate and two reference brushes of the
    // same colour. Two nib diameters avoid the crossing at 4 paper units.
    // Compare transverse alpha profiles, not just total pigment.
    private static func measure(_ inks:ArraySlice<PKInk>,detail:inout String)->[Style]? {
        let scale=3,pitch=12,span=36
        var samples=[PKStroke]()
        samples.reserveCapacity(inks.count*6)
        for (row,ink) in inks.enumerated() {
            let tools=[ink,PKInk(.monoline,color:ink.color),PKInk(.pen,color:ink.color)]
            for (column,tool) in tools.enumerated() {
                for band in 0..<2 {
                    let diameter:CGFloat=band==0 ? 2.5:4.75
                    let x=span*column+band*18+2,y=pitch*row+6
                    let path=(0...4).map { j in
                        PKStrokePoint(location:CGPoint(x:x+j*3,y:y),timeOffset:Double(j)/120,
                                      size:CGSize(width:diameter,height:diameter),opacity:1,
                                      force:1,azimuth:0,altitude:.pi/2)
                    }
                    let curve=PKStrokePath(controlPoints:path,creationDate:Date(timeIntervalSinceReferenceDate:Double(samples.count)))
                    samples.append(PKStroke(ink:tool,path:curve,transform:.identity,mask:nil,randomSeed:17))
                }
            }
        }
        // The empty trailing row also makes bitmap orientation observable.
        let rect=CGRect(x:0,y:0,width:3*span,height:(inks.count+1)*pitch)
        let w=3*span*scale,h=(inks.count+1)*pitch*scale
        guard let image=PKDrawing(strokes:samples).image(from:rect,scale:CGFloat(scale)).cgImage,
              image.width==w,image.height==h,
              let ctx=CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:4*w,
                                space:CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo:CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue),
              let data=ctx.data else {return nil}
        let frame=CGRect(x:0,y:0,width:w,height:h)
        ctx.clear(frame)
        ctx.draw(image,in:frame)
        let pixels=data.assumingMemoryBound(to:UInt8.self)
        func opacity(_ x:Int,_ y:Int)->Int {
            let p=(w*y+x*scale)*4+3
            return Int(pixels[p])+Int(pixels[p+4])+Int(pixels[p+8])
        }
        func occupied(_ y:Int)->Bool {
            (0..<(pitch*scale)).contains {opacity(span+8,y+$0)>0}
        }
        let flipped=occupied(h-pitch*scale)
        guard flipped != occupied(0) else {return nil}
        var result=[Style]()
        for index in inks.indices {
            let row=index-inks.startIndex
            var mono=0,pen=0,gap=0
            var complete=true
            for band in 0..<2 {
                let x=8+band*18
                var a=0,b=0,separation=0
                var measured=0,monoAlpha=0,penAlpha=0
                for dy in 0..<(pitch*scale) {
                    let offset=row*pitch*scale+dy
                    let y=flipped ? h-1-offset:offset
                    let actual=opacity(x,y),m=opacity(x+span,y),p=opacity(x+2*span,y)
                    measured+=actual
                    monoAlpha+=m
                    penAlpha+=p
                    a+=abs(actual-m)
                    b+=abs(actual-p)
                    separation+=abs(m-p)
                }
                if min(measured,monoAlpha,penAlpha)==0 {complete=false}
                mono=max(mono,a)
                pen=max(pen,b)
                gap=max(gap,separation)
            }
            // At 3x with three columns a full paper unit is 2295 alpha
            // counts. Refuse indistinguishable controls or a third style.
            #if SIM_CHECK
            if row==0 {detail="monoDiff=\(mono) penDiff=\(pen) controlGap=\(gap)"}
            #endif
            if complete && gap>573 && mono<=90 && pen>450 {result.append(.monoline)}
            else if complete && gap>573 && pen<=90 && mono>450 {result.append(.pen)}
            else {result.append(.unknown)}
        }
        return result
    }
}

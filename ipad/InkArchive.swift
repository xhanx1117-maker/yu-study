import UIKit
import PencilKit

// Project the source with the same nib interpretation used to check the
// outgoing bytes. One archive, one readback, no shared encoder lock.
enum InkArchive {
    enum Fault:Error {
        case decode,count,path,mask,geometry,brush
        case kind(PKInkingTool.InkType,PKInkingTool.InkType)
    }

    static func encode(_ state:InkStack,parts:[Int],size:CGSize,remaining:Int,reverse:Bool?) throws ->(Data,InkBrush) {
        #if SIM_CHECK
        let start=ProcessInfo.processInfo.systemUptime
        #endif
        let source=state.drawing.strokes
        let snapshot=PKDrawing(strokes:source)
        let bytes=snapshot.dataRepresentation()
        guard !bytes.isEmpty else {throw InkSaveFailure.archive}
        guard bytes.count<=remaining/4*3 else {throw InkSaveFailure.limit}
        try Task.checkCancellation()
        do {
            // Capture the typed source before reading the outgoing bytes. Only
            // this read of these bytes can use the associated interpretation.
            let (brush,read)=try InkBrush.bind(state,parts:parts,bytes:bytes)
            try verify(source,read.drawing.strokes)
            if parts.contains(where:{$0 != 1}),InkCodec.project(read,size:size).parts != parts {
                throw Fault.count
            }
            #if SIM_CHECK
            let elapsed=(ProcessInfo.processInfo.systemUptime-start)*1000
            let timing=String(format:" totalMs=%.3f",elapsed)
            record(reverse,"verified source \(summary(source)) bound \(summary(read.drawing.strokes)) v1"+timing)
            #endif
            return (bytes,brush)
        } catch let fault as Fault {
            #if SIM_CHECK
            let raw=(try? PKDrawing(data:bytes)).map{summary($0.strokes)} ?? "unreadable"
            record(reverse,"\(label(fault)) source \(summary(source)) snapshot \(summary(snapshot.strokes)) read \(raw)")
            #endif
            throw InkSaveFailure.restore
        }
    }

    // A caller-supplied replacement never acquires the right to change a
    // brush. Compare the actual editable result after the bound PK read.
    static func verify(_ source:[PKStroke],_ restored:[PKStroke]) throws {
        guard restored.count==source.count else {throw Fault.count}
        for i in source.indices {
            if i.isMultiple(of:64) {try Task.checkCancellation()}
            let input=source[i],output=restored[i]
            guard !input.path.isEmpty,!output.path.isEmpty else {throw Fault.path}
            let a=input.ink.inkType,b=output.ink.inkType
            guard a==b else {throw Fault.kind(a,b)}
            guard (input.mask==nil)==(output.mask==nil) else {throw Fault.mask}
            guard equivalentLine(input,output,kind:a) else {throw Fault.geometry}
            if let original=input.mask,let copy=output.mask {
                guard sameMask(original,copy) ||
                      (a == .marker && sameMarkerCommands(original,copy,transform:input.transform)) else {throw Fault.mask}
            }
        }
    }

    // Normalization handles reversed winding and subpath order. A cut, hole
    // or displaced island must not disappear behind an equal bounding box.
    private static func sameMask(_ a:UIBezierPath,_ b:UIBezierPath)->Bool {
        if a.usesEvenOddFillRule==b.usesEvenOddFillRule,a.cgPath==b.cgPath {return true}
        let left=a.cgPath.normalized(using:a.usesEvenOddFillRule ? .evenOdd:.winding)
        let right=b.cgPath.normalized(using:b.usesEvenOddFillRule ? .evenOdd:.winding)
        return left.subtracting(right,using:.winding).isEmpty &&
               right.subtracting(left,using:.winding).isEmpty
    }

    // Marker ruler paths have fractional radii and transforms. If the two
    // areas differ only at binary32 precision, require the very same path
    // commands and endpoints, including every island and hole. This extra
    // check never substitutes a rectangle or raster overlap for the mask.
    private static func sameMarkerCommands(_ a:UIBezierPath,_ b:UIBezierPath,
                                           transform:CGAffineTransform)->Bool {
        guard a.usesEvenOddFillRule==b.usesEvenOddFillRule else {return false}
        func commands(_ path:CGPath)->[UInt32]? {
            var result=[UInt32](),valid=true
            path.applyWithBlock { element in
                let e=element.pointee
                let count:Int
                switch e.type {
                case .moveToPoint,.addLineToPoint:count=1
                case .addQuadCurveToPoint:count=2
                case .addCurveToPoint:count=3
                case .closeSubpath:count=0
                @unknown default:valid=false;return
                }
                result.append(UInt32(e.type.rawValue))
                for i in 0..<count {
                    let p=e.points[i],x=Float(p.x),y=Float(p.y)
                    let rounded=CGPoint(x:CGFloat(x),y:CGFloat(y)).applying(transform)
                    let paper=p.applying(transform)
                    guard hypot(rounded.x-paper.x,rounded.y-paper.y)<=0.0005 else {valid=false;return}
                    result.append(x.bitPattern)
                    result.append(y.bitPattern)
                }
            }
            return valid && !result.isEmpty ? result:nil
        }
        guard let original=commands(a.cgPath),let copy=commands(b.cgPath) else {return false}
        return original==copy
    }

    // Compare in paper space with the original tolerances for native rounding.
    private static func equivalentLine(_ a:PKStroke,_ b:PKStroke,kind:PKInkingTool.InkType)->Bool {
        guard let u=a.ink.color.inkComponents,let v=b.ink.color.inkComponents,
              u.rgb==v.rgb,abs(u.alpha-v.alpha)<0.005,a.path.count==b.path.count else {return false}
        let ta=a.transform,tb=b.transform
        guard abs(ta.a-tb.a)<0.0001,abs(ta.b-tb.b)<0.0001,
              abs(ta.c-tb.c)<0.0001,abs(ta.d-tb.d)<0.0001,
              abs(ta.tx-tb.tx)<0.05,abs(ta.ty-tb.ty)<0.05 else {return false}
        let sa=hypot(ta.a,ta.b),sb=hypot(tb.a,tb.b)
        for (p,q) in zip(a.path,b.path) {
            let x=p.location.applying(ta),y=q.location.applying(tb)
            let w=InkCodec.paperWidth(p.size.width,kind:kind)*sa
            let z=InkCodec.paperWidth(q.size.width,kind:kind)*sb
            guard hypot(x.x-y.x,x.y-y.y)<=0.18,abs(w-z)<=0.05,
                  abs(p.size.height-q.size.height)<=0.05,abs(p.opacity-q.opacity)<=0.005,
                  abs(p.force-q.force)<=0.01 else {return false}
        }
        return true
    }

    #if SIM_CHECK
    private static func name(_ kind:PKInkingTool.InkType)->String {
        switch kind {
        case .monoline:return "monoline"
        case .pen:return "pen"
        case .marker:return "marker"
        default:return "other"
        }
    }
    static func summary(_ strokes:[PKStroke])->String {
        let first=strokes.prefix(3).map { s in
            let mask=s.mask==nil ? "0":"1"
            return "\(name(s.ink.inkType))/path=\(s.path.count)/mask=\(mask)"
        }
        return "n=\(strokes.count) "+first.joined(separator:",")
    }
    static func label(_ fault:Fault)->String {
        switch fault {
        case .decode:return "decode"
        case .count:return "count"
        case .path:return "empty-path"
        case .kind(let a,let b):return "type "+name(a)+"->"+name(b)
        case .mask:return "mask-lost"
        case .geometry:return "line-geometry"
        case .brush:return "brush-binding"
        }
    }
    private static let logLock=NSLock()
    // Only simulator diagnostics need serialization. Keep the first evidence even when a later
    // UI action surfaces only a generic preflight error. No ink or identifiers.
    private static func record(_ reverse:Bool?,_ stage:String) {
        logLock.lock()
        defer {logLock.unlock()}
        let lane=reverse.map{$0 ? "inverse":"forward"} ?? "single"
        let url=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
            .appendingPathComponent("ink-archive.txt")
        let log=(try? String(contentsOf:url,encoding:.utf8)) ?? ""
        if log.utf8.count < (stage.hasPrefix("verified") ? 2048:8192) {
            try? (log+lane+" "+stage+"\n").write(to:url,atomically:true,encoding:.utf8)
        }
    }
    #endif
}

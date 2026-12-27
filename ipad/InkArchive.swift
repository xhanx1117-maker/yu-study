import UIKit
import PencilKit

// Project the source with the same nib interpretation used to check the
// outgoing bytes. One archive, one readback, no shared encoder lock.
enum InkArchive {
    enum Fault:Error {
        case decode,count,path,mask,geometry,brush
        case kind(PKInkingTool.InkType,PKInkingTool.InkType)
    }

    static func encode(_ source:[PKStroke],remaining:Int,reverse:Bool?) throws ->(Data,InkNib) {
        #if SIM_CHECK
        let start=ProcessInfo.processInfo.systemUptime
        #endif
        let snapshot=PKDrawing(strokes:source)
        let bytes=snapshot.dataRepresentation()
        guard !bytes.isEmpty else {throw InkSaveFailure.archive}
        guard bytes.count<=remaining/4*3 else {throw InkSaveFailure.limit}
        try Task.checkCancellation()
        let restored=try? PKDrawing(data:bytes)
        do {
            guard let restored else {throw Fault.decode}
            let strokes=restored.strokes
            #if SIM_CHECK
            let read=ProcessInfo.processInfo.systemUptime
            #endif
            let nibs=try verify(source,strokes)
            #if SIM_CHECK
            let verified=ProcessInfo.processInfo.systemUptime
            if nibs.probes>0 || zip(source,strokes).contains(where:{$0.0.ink.inkType != $0.1.ink.inkType}) {
                let timing=String(format:" archiveMs=%.3f verifyMs=%.3f",(read-start)*1000,(verified-read)*1000)
                record(reverse,"verified source \(summary(source)) read \(summary(strokes))"+timing)
            }
            #endif
            return (bytes,nibs)
        } catch let fault as Fault {
            #if SIM_CHECK
            let end=restored.map{summary($0.strokes)} ?? "unreadable"
            record(reverse,"\(label(fault)) source \(summary(source)) snapshot \(summary(snapshot.strokes)) read \(end)")
            #endif
            throw InkSaveFailure.restore
        }
    }

    // The one raw type transition we can prove is a monoline read as a
    // pen. Even for two .pen values compare the native brush behaviour.
    @discardableResult
    static func verify(_ source:[PKStroke],_ restored:[PKStroke]) throws ->InkNib {
        guard restored.count==source.count else {throw Fault.count}
        let before=InkNib(source,cancellable:true)
        try Task.checkCancellation()
        let after=InkNib(restored,cancellable:true)
        try Task.checkCancellation()
        for i in source.indices {
            if i.isMultiple(of:64) {try Task.checkCancellation()}
            let input=source[i],output=restored[i]
            guard !input.path.isEmpty,!output.path.isEmpty else {throw Fault.path}
            let a=input.ink.inkType,b=output.ink.inkType
            guard a==b || (a == .monoline && b == .pen) else {throw Fault.kind(a,b)}
            guard !before.uncertain.contains(i),!after.uncertain.contains(i) else {throw Fault.brush}
            let kind=before.kind(input,at:i)
            guard kind==after.kind(output,at:i) else {throw Fault.kind(a,b)}
            guard (input.mask==nil)==(output.mask==nil) else {throw Fault.mask}
            if kind == .monoline || kind == .pen {
                guard equivalentLine(input,output,kind:kind) else {throw Fault.geometry}
                if let original=input.mask,let copy=output.mask {
                    guard sameMask(original,copy) else {throw Fault.mask}
                }
            }
        }
        return before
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
        case .brush:return "unresolved-brush"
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

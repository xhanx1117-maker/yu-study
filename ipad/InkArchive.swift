import UIKit
import PencilKit

// Single saves on adjacent pages can arrive at once. Keep only the native
// write/read pair exclusive. Projection, JSON and the FIFO stay independent.
enum InkArchive {
    private static let archiveLock=NSLock()

    enum Fault:Error {
        case decode,count,path,mask,geometry
        case kind(PKInkingTool.InkType,PKInkingTool.InkType)
    }

    static func encode(_ source:[PKStroke],remaining:Int,reverse:Bool?) throws ->Data {
        archiveLock.lock()
        defer {archiveLock.unlock()}
        for rebuild in [false,true] {
            try Task.checkCancellation()
            do {
                // Drain even a rejected, large native archive before trying again.
                let data=try autoreleasepool {
                    let snapshot=snapshotOf(source,rebuild:rebuild)
                    let bytes=snapshot.dataRepresentation()
                    guard !bytes.isEmpty else {throw InkSaveFailure.archive}
                    guard bytes.count<=remaining/4*3 else {throw InkSaveFailure.limit}
                    try Task.checkCancellation()
                    let restored=try? PKDrawing(data:bytes)
                    do {
                        guard let restored else {throw Fault.decode}
                        try verify(source,restored.strokes,rebuilt:rebuild)
                    } catch {
                        #if SIM_CHECK
                        let start=summary(source),middle=summary(snapshot.strokes)
                        let end=restored.map{summary($0.strokes)} ?? "unreadable"
                        record(reverse,"source \(start) snapshot \(middle) read \(end)")
                        #endif
                        throw error
                    }
                    return bytes
                }
                #if SIM_CHECK
                if rebuild {record(reverse,"rebuilt verified")}
                #endif
                return data
            } catch let fault as Fault {
                #if SIM_CHECK
                record(reverse,(rebuild ? "rebuilt ":"snapshot ")+label(fault))
                #endif
                if rebuild {throw InkSaveFailure.restore}
            }
        }
        throw InkSaveFailure.restore
    }

    static func snapshotOf(_ source:[PKStroke],rebuild:Bool)->PKDrawing {
        if !rebuild {return PKDrawing(strokes:source)}
        var clean=PKDrawing()
        clean.strokes=source.map(detached)
        return clean
    }

    // A fresh identity, never a portable reconstruction or a deleted canvas
    // revision. Only a plain monoline can be rebuilt from its control points.
    // Keep opaque brush state and every erasure mask on their native strokes.
    private static func detached(_ stroke:PKStroke)->PKStroke {
        guard stroke.ink.inkType == .monoline,stroke.mask==nil,!stroke.path.isEmpty else {return stroke}
        let width=InkCodec.paperWidth(stroke.path[stroke.path.count/2].size.width,kind:.monoline)
        guard Pen.black.limits.contains(width) else {return stroke}
        let path=PKStrokePath(controlPoints:Array(stroke.path),creationDate:stroke.path.creationDate)
        let nib=PKInkingTool(.monoline,color:stroke.ink.color,width:width/2)
        return PKStroke(ink:nib.ink,path:path,transform:stroke.transform,mask:nil,randomSeed:stroke.randomSeed)
    }

    // Compare the bytes that will actually be sent with the original list,
    // never with an intermediate copy or a neighbouring portable segment.
    static func verify(_ source:[PKStroke],_ restored:[PKStroke],rebuilt:Bool) throws {
        guard restored.count==source.count else {throw Fault.count}
        for (input,output) in zip(source,restored) {
            guard !output.path.isEmpty else {throw Fault.path}
            guard input.ink.inkType==output.ink.inkType else {
                throw Fault.kind(input.ink.inkType,output.ink.inkType)
            }
            guard input.mask==nil || output.mask != nil else {throw Fault.mask}
            if rebuilt,input.ink.inkType == .monoline,input.mask==nil {
                guard output.mask==nil,equivalentLine(input,output) else {throw Fault.geometry}
            }
        }
    }

    // Rebuilding must not change the paper width, colour or path. Allow
    // PencilKit's archive rounding, not a pen/monoline substitution.
    private static func equivalentLine(_ a:PKStroke,_ b:PKStroke)->Bool {
        guard let u=a.ink.color.inkComponents,let v=b.ink.color.inkComponents,
              u.rgb==v.rgb,abs(u.alpha-v.alpha)<0.005,a.path.count==b.path.count else {return false}
        let ta=a.transform,tb=b.transform
        guard abs(ta.a-tb.a)<0.0001,abs(ta.b-tb.b)<0.0001,
              abs(ta.c-tb.c)<0.0001,abs(ta.d-tb.d)<0.0001,
              abs(ta.tx-tb.tx)<0.05,abs(ta.ty-tb.ty)<0.05 else {return false}
        let sa=hypot(ta.a,ta.b),sb=hypot(tb.a,tb.b)
        for (p,q) in zip(a.path,b.path) {
            let x=p.location.applying(ta),y=q.location.applying(tb)
            let w=InkCodec.paperWidth(p.size.width,kind:.monoline)*sa
            let z=InkCodec.paperWidth(q.size.width,kind:.monoline)*sb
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
        case .geometry:return "rebuilt-line"
        }
    }
    // Serialized with the readback. Keep the first evidence even when a later
    // UI action surfaces only a generic preflight error. No ink or identifiers.
    private static func record(_ reverse:Bool?,_ stage:String) {
        let lane=reverse.map{$0 ? "inverse":"forward"} ?? "single"
        let url=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
            .appendingPathComponent("ink-archive.txt")
        let log=(try? String(contentsOf:url,encoding:.utf8)) ?? ""
        if log.utf8.count<8192 {
            try? (log+lane+" "+stage+"\n").write(to:url,atomically:true,encoding:.utf8)
        }
    }
    #endif
}

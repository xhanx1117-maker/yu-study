import UIKit
import PencilKit
import CryptoKit

// A real masked drawing can have no portable centre line. Only the single
// live writer can create this record. Empty drawings still use a real clear.
enum InkResidue {
    static func digest(_ inner:String,_ tags:[[Int]]?) throws ->String {
        var hash=SHA256()
        hash.update(data:Data("inkResidue-v3\n\(inner)\n".utf8))
        hash.update(data:try JSONEncoder().encode(tags ?? []))
        return hash.finalize().map{String(format:"%02x",Int($0))}.joined()
    }

    // Check the transmitted row/attachment pair before taking a PK reader
    // path. The inner reader also validates the v2 seal and regenerated PK.
    static func inner(_ page:InkPage,pk:Data,mask:Data?) throws ->InkBrush {
        guard (1...100000).contains(page.page),page.projection==2,page.strokes.isEmpty,
              let brush=page.inkBrush,brush.v==3,brush.sha256.utf8.count==64,
              (1...30000).contains(brush.rows.count),
              brush.rows.allSatisfy({$0.count==3 && (0...3).contains($0[0]) &&
                  (1...1_000_000_000).contains($0[1]) && $0[2]==0}),
              (page.inkStack?.count ?? 0)<=brush.rows.count,
              pk.count>8,!InkMaskEnvelope.recognizes(pk),
              (mask != nil)==(page.inkMask != nil) else {throw InkArchive.Fault.brush}
        var last = -1
        for row in page.inkStack ?? [] {
            guard row.count==3,row[0]>last,brush.rows.indices.contains(row[0]),
                  (0...Int(Int32.max)).contains(row[1]),(-1...1).contains(row[2]) else {throw InkArchive.Fault.count}
            last=row[0]
        }
        try Task.checkCancellation()
        let hex:String
        if let mask {
            guard InkMaskEnvelope.recognizes(mask) else {throw InkArchive.Fault.decode}
            hex=try InkBrush.maskDigest(brush.rows,pk:pk,mask:mask)
        } else {hex=try InkBrush.digest(brush.rows,pk)}
        guard try digest(hex,page.inkStack)==brush.sha256 else {throw InkArchive.Fault.brush}
        return InkBrush(v:mask==nil ? 1:2,sha256:hex,rows:brush.rows)
    }

    static func requireNative(_ strokes:[PKStroke]) throws {
        guard (1...30000).contains(strokes.count) else {throw InkArchive.Fault.count}
        for (i,s) in strokes.enumerated() {
            if i.isMultiple(of:64) {try Task.checkCancellation()}
            guard !s.path.isEmpty,let pigment=s.ink.color.inkComponents,pigment.alpha>0,
                  let mask=s.mask,!mask.cgPath.isEmpty else {throw InkArchive.Fault.mask}
            let box=mask.cgPath.boundingBoxOfPath
            guard !box.isEmpty,!box.isInfinite,!box.isNull,
                  !mask.cgPath.normalized(using:mask.usesEvenOddFillRule ? .evenOdd:.winding).isEmpty
                else {throw InkArchive.Fault.mask}
        }
    }

    // Rebuilding a PKDrawing on open may give it a new revision. Compare the
    // editable content, not serialized drawing IDs or rounded portable points.
    static func unchanged(_ state:InkStack,_ opened:InkStack) throws ->Bool {
        let current=state.drawing.strokes,source=opened.drawing.strokes
        guard current.count==source.count,state.tags==opened.tags else {return false}
        for (a,b) in zip(current,source) {
            try Task.checkCancellation()
            guard a.randomSeed==b.randomSeed,a.path.creationDate==b.path.creationDate,
                  a.ink.inkType==b.ink.inkType,a.ink.color==b.ink.color,
                  a.transform==b.transform,a.path.count==b.path.count,
                  let x=a.mask,let y=b.mask,x.usesEvenOddFillRule==y.usesEvenOddFillRule,
                  x.cgPath==y.cgPath else {return false}
            for (p,q) in zip(a.path,b.path) {
                guard p.location==q.location,p.size==q.size,p.opacity==q.opacity,
                      p.force==q.force,p.azimuth==q.azimuth,p.altitude==q.altitude,
                      p.timeOffset==q.timeOffset else {return false}
            }
        }
        return true
    }

    // The only producer of reverseConversion arguments is the same checked
    // single writer. Reject incomplete/mistyped dictionaries at the FIFO too.
    static func matchesRestore(_ args:[String:Any],page:Int,pk:String)->Bool {
        guard let values=args["inkBrush"] as? [String:Any],values.count==3,
              values["v"] as? Int==3,let hash=values["sha256"] as? String,
              let rows=values["rows"] as? [[Int]],let tags=args["inkStack"] as? [[Int]],
              args["inkMask"]==nil || args["inkMask"] is String,
              args["projection"]==nil || args["projection"] as? Int==2 else {return false}
        let row=InkPage(page:page,strokes:[],pencilKit:pk,projection:2,inkStack:tags,
                        inkBrush:InkBrush(v:3,sha256:hash,rows:rows),inkMask:args["inkMask"] as? String)
        return InkCodec.verifiedPayload(row)
    }
}

extension InkCodec {
    static func verifiedPage(_ state:InkStack,page:Int,size:CGSize) throws ->InkPage {
        do {return try storagePage(state,page:page,size:size)}
        catch InkSaveFailure.projection {
            // storagePage has checked layers, paths, size and actual zero
            // projection. All other failures, including cancellation, propagate.
            try Task.checkCancellation()
            let source=state.drawing.strokes
            guard page>0,source.allSatisfy({$0.mask != nil}) else {throw InkSaveFailure.projection}
            do {
                try InkResidue.requireNative(source)
                let parts=Array(repeating:0,count:source.count)
                let (bytes,inner,mask)=try InkArchive.encode(state,parts:parts,size:size,
                    remaining:48*1024*1024,reverse:nil,exactMasks:true)
                try Task.checkCancellation()
                let tags=state.rows ?? []
                let brush=InkBrush(v:3,sha256:try InkResidue.digest(inner.sha256,tags),rows:inner.rows)
                let row=InkPage(page:page,strokes:[],pencilKit:bytes.base64EncodedString(),
                                projection:2,inkStack:tags,inkBrush:brush,inkMask:mask?.base64EncodedString())
                let opened=try openPage(row,size:size)
                guard opened.rows==state.rows else {throw InkArchive.Fault.count}
                try InkArchive.verify(source,opened.drawing.strokes)
                try InkArchive.requireMasks(source,opened.drawing.strokes)
                try Task.checkCancellation()
                return row
            } catch is InkArchive.Fault {throw InkSaveFailure.restore}
        }
    }

    // Transport check on the already reopened result, never a substitute for
    // openPage on received bytes. No second PK decode on a user-initiated undo.
    static func verifiedPayload(_ page:InkPage)->Bool {
        guard page.page>0,let pk=page.pencilKit else {return false}
        if pk.isEmpty {
            return page.strokes.isEmpty && page.inkBrush==nil && page.inkMask==nil && page.inkStack?.isEmpty != false
        }
        guard let brush=page.inkBrush else {return false}
        if brush.v != 3 {
            return !page.strokes.isEmpty && brush.v==(page.inkMask==nil ? 1:2)
        }
        return (try? residueBytes(page,pk)) != nil
    }

    static func residueBytes(_ page:InkPage,_ pk:String) throws ->(Data,Data?,InkBrush) {
        let limit=48*1024*1024
        guard pk.utf8.count<=limit,
              (page.inkMask?.utf8.count ?? 0)<=min(InkMaskEnvelope.maxMaskChars,limit-pk.utf8.count),
              let bytes=Data(base64Encoded:pk),canonical(pk,bytes) else {throw InkArchive.Fault.decode}
        var mask:Data?
        if let text=page.inkMask {
            guard let data=Data(base64Encoded:text),canonical(text,data) else {throw InkArchive.Fault.decode}
            mask=data
        }
        return (bytes,mask,try InkResidue.inner(page,pk:bytes,mask:mask))
    }
}

import UIKit
import PencilKit
import CryptoKit

// These rows index native strokes, not the portable segments or the tags.
// Zero is reserved for an old, unclassified pen with a known portable width.
struct InkBrush:Codable,Equatable {
    let v:Int
    let sha256:String
    let rows:[[Int]]

    var dictionary:[String:Any] {["v":v,"sha256":sha256,"rows":rows]}

    static func digest(_ rows:[[Int]],_ bytes:Data,continuation:(Data,Data)?=nil) throws ->String {
        var hash=SHA256()
        hash.update(data:Data("inkBrush-v1\n".utf8))
        hash.update(data:try JSONEncoder().encode(rows))
        hash.update(data:Data([10]))
        hash.update(data:bytes)
        if let (pk,entries)=continuation {
            hash.update(data:pk)
            hash.update(data:entries)
        }
        return hash.finalize().map{String(format:"%02x",Int($0))}.joined()
    }

    static func maskDigest(_ rows:[[Int]],pk:Data,mask:Data) throws ->String {
        var hash=SHA256()
        hash.update(data:Data("inkBrush-v2\n".utf8))
        hash.update(data:try JSONEncoder().encode(rows))
        hash.update(data:Data("\n\(pk.count)\n".utf8))
        hash.update(data:pk)
        hash.update(data:mask)
        return hash.finalize().map{String(format:"%02x",Int($0))}.joined()
    }

    static func code(_ stroke:PKStroke)->Int? {
        switch stroke.ink.inkType {
        case .monoline:return 1
        case .pen:return 2
        case .marker:return 3
        default:return nil
        }
    }

    static func width(_ s:PKStroke,legacy:CGFloat?=nil)->CGFloat {
        let scale=hypot(s.transform.a,s.transform.b)
        if let legacy {return legacy*scale}
        guard !s.path.isEmpty else {return 0}
        return InkCodec.paperWidth(s.path[s.path.count/2].size.width,kind:s.ink.inkType)*scale
    }

    static func bind(_ state:InkStack,parts:[Int],bytes:Data) throws ->(InkBrush,InkStack) {
        let strokes=state.drawing.strokes
        guard (1...30000).contains(strokes.count),strokes.count==parts.count else {throw InkArchive.Fault.count}
        var rows=[[Int]]()
        rows.reserveCapacity(strokes.count)
        for (i,s) in strokes.enumerated() {
            if i.isMultiple(of:64) {try Task.checkCancellation()}
            let old=state.tags[i]?.legacyWidth
            guard let kind=code(s),old==nil || kind==2 else {throw InkArchive.Fault.brush}
            let w=(width(s,legacy:old)*1000).rounded()
            guard w.isFinite,w>=1,w<=1_000_000_000,(0...30000).contains(parts[i]) else {throw InkArchive.Fault.geometry}
            rows.append([old==nil ? kind:0,Int(w),parts[i]])
        }
        let brush=InkBrush(v:1,sha256:try digest(rows,bytes),rows:rows)
        return (brush,try brush.readBound(bytes,segments:parts.reduce(0,+)))
    }

    // Only the exact bytes covered by this manifest may take the platform's
    // raw monoline -> pen transition. Never infer a nib from pixel coverage.
    func opening(_ bytes:Data,segments:Int,mask:Data?=nil) throws ->InkStack {
        guard sha256.utf8.count==64,(1...30000).contains(rows.count),
              rows.allSatisfy({$0.count==3}) else {throw InkArchive.Fault.brush}
        try Task.checkCancellation()
        if let mask {
            guard v==2,try Self.maskDigest(rows,pk:bytes,mask:mask)==sha256 else {throw InkArchive.Fault.brush}
        } else {
            guard v==1,try Self.digest(rows,bytes)==sha256 else {throw InkArchive.Fault.brush}
        }
        return try readBound(bytes,segments:segments,mask:mask)
    }

    fileprivate func readBound(_ bytes:Data,segments:Int,mask:Data?=nil) throws ->InkStack {
        guard v==(mask==nil ? 1:2),!bytes.isEmpty,!InkMaskEnvelope.recognizes(bytes),
              (1...30000).contains(rows.count),
              rows.allSatisfy({$0.count==3 && (0...3).contains($0[0]) &&
                    (1...1_000_000_000).contains($0[1]) && (0...30000).contains($0[2])}),
              rows.reduce(0,{$0+$1[2]})==segments,segments<=30000 else {throw InkArchive.Fault.count}
        let raw:PKDrawing,envelope:InkMaskEnvelope?
        if let mask {
            let (inside,attachment)=try InkMaskEnvelope.decode(mask,pk:bytes,rows:rows)
            raw=try attachment.restoring(inside,rows:rows)
            envelope=attachment
        } else {
            guard let drawing=try? PKDrawing(data:bytes) else {throw InkArchive.Fault.decode}
            raw=drawing
            envelope=nil
        }
        #if SIM_CHECK
        if MaskObservation.current?.at=="bind" {PartialMaskProbe.capture("raw",raw.strokes)}
        PartialEraseChecks.observeRaw(raw.strokes)
        #endif
        var strokes=raw.strokes
        guard strokes.count==rows.count else {throw InkArchive.Fault.count}
        var old=[Int:InkTag]()
        var changed=false
        for (i,r) in rows.enumerated() {
            if i.isMultiple(of:64) {try Task.checkCancellation()}
            var s=strokes[i]
            guard !s.path.isEmpty else {throw InkArchive.Fault.path}
            let w=CGFloat(r[1])/1000
            if r[0]==0 {
                let scale=hypot(s.transform.a,s.transform.b)
                guard s.ink.inkType == .pen,scale.isFinite,scale>0 else {throw InkArchive.Fault.brush}
                old[i]=InkTag(legacyWidth:w/scale)
                continue
            }
            if r[0]==1 && s.ink.inkType == .pen {
                // Work on an editable value copy. The archived PK bytes, path,
                // pressure samples, transform, masks and seed are not rewritten.
                s.ink=PKInk(.monoline,color:s.ink.color)
                strokes[i]=s
                changed=true
            }
            guard Self.code(s)==r[0],abs(Self.width(s)-w)<=0.05 else {throw InkArchive.Fault.brush}
        }
        if let envelope {
            // Changing .pen back to .monoline can quantize a second time.
            // Apply the saved contour last, without modifying the PK data.
            for item in envelope.entries {
                strokes[item.index]=try item.shape.restoring(strokes[item.index])
            }
        }
        var result=InkStack(changed ? PKDrawing(strokes:strokes):raw)
        if let envelope {
            let output=result.drawing.strokes
            guard output.count==rows.count else {throw InkArchive.Fault.count}
            try envelope.confirm(output)
            #if SIM_CHECK
            PartialEraseChecks.measureRestored(envelope,"finalBound",output)
            PartialEraseChecks.envelopeStep("bound")
            #endif
        }
        result.tags=old
        return result
    }
}

extension InkCodec {
    // Decode only canonical base64 for the new pair. Check the padding bits
    // without allocating a second copy of either potentially large string.
    static func canonical(_ text:String,_ data:Data)->Bool {
        guard !data.isEmpty,text.utf8.count==4*((data.count+2)/3) else {return false}
        let tail=(data.count-1)%3+1
        return text.utf8.suffix(4).elementsEqual(data.suffix(tail).base64EncodedString().utf8)
    }

    // A bad binding never falls back to a writable portable reconstruction.
    // Old archives are rendered as stored. Only carry a legacy pen's width
    // when its actual, ordered vector pieces identify the corresponding path.
    static func openPage(_ page:InkPage,size:CGSize,legacy:CGAffineTransform = .identity) throws ->InkStack {
        guard page.page>0,size.width.isFinite,size.height.isFinite,size.width>0,size.height>0 else {throw InkArchive.Fault.geometry}
        if page.inkBrush?.v==3 {
            guard let pk=page.pencilKit else {throw InkArchive.Fault.decode}
            let (bytes,mask,checked)=try residueBytes(page,pk)
            // residueBytes verified the exact inner digest as part of v3.
            let state=try checked.readBound(bytes,segments:0,mask:mask)
            try InkResidue.requireNative(state.drawing.strokes)
            return try checkingProjection(page,state,size:size)
        }
        guard (page.inkBrush?.v==2)==(page.inkMask != nil) else {throw InkArchive.Fault.brush}
        guard let value=page.pencilKit,!value.isEmpty else {
            guard page.inkBrush==nil,page.inkStack?.isEmpty != false else {throw InkArchive.Fault.brush}
            let flat=displayOnly(page,size:size,legacy:legacy)
            guard flat.strokes.count==page.strokes.count else {throw InkArchive.Fault.count}
            return InkStack(flat)
        }
        let limit=48*1024*1024
        guard value.utf8.count<=limit,
              (page.inkMask?.utf8.count ?? 0)<=min(InkMaskEnvelope.maxMaskChars,limit-value.utf8.count),
              let bytes=Data(base64Encoded:value),!InkMaskEnvelope.recognizes(bytes) else {
            throw InkArchive.Fault.decode
        }
        var state:InkStack
        if let brush=page.inkBrush {
            guard !page.strokes.isEmpty,page.projection==nil || page.projection==2 else {throw InkArchive.Fault.brush}
            var mask:Data?
            if let encoded=page.inkMask {
                guard canonical(value,bytes),let decoded=Data(base64Encoded:encoded),
                      canonical(encoded,decoded) else {throw InkArchive.Fault.decode}
                mask=decoded
            }
            state=try brush.opening(bytes,segments:page.strokes.count,mask:mask)
        } else {
            guard let raw=try? PKDrawing(data:bytes),
                  !raw.strokes.isEmpty else {throw InkArchive.Fault.decode}
            state=InkStack(page.projection != 2 && !legacy.isIdentity ? raw.transformed(using:legacy):raw)
        }
        return try checkingProjection(page,state,size:size)
    }

    private static func checkingProjection(_ page:InkPage,_ opened:InkStack,size:CGSize) throws ->InkStack {
        var state=opened
        let strokes=state.drawing.strokes
        guard strokes.count<=30000,strokes.allSatisfy({!$0.path.isEmpty}) else {throw InkArchive.Fault.path}
        var last = -1
        for row in page.inkStack ?? [] {
            guard row.count==3,row[0]>last,strokes.indices.contains(row[0]),
                  (0...Int(Int32.max)).contains(row[1]),(-1...1).contains(row[2]) else {
                throw InkArchive.Fault.count
            }
            last=row[0]
            state.tags[last,default:InkTag()].group=row[1]
            state.tags[last,default:InkTag()].layer=row[2]
        }

        // No redraw for the common bound one-line case. Recheck the split
        // when rows would otherwise allow a neighbour to donate a segment.
        let old=page.inkBrush==nil && strokes.contains(where:{$0.ink.inkType == .pen})
        let split=page.inkMask != nil || page.inkBrush?.rows.contains(where:{$0[2] != 1}) == true
        let projection=(old || split) ? project(state,size:size):nil
        if split,projection?.parts != page.inkBrush?.rows.map({$0[2]}) {throw InkArchive.Fault.count}
        var start=0
        for (i,s) in strokes.enumerated() {
            guard let count=page.inkBrush?.rows[i][2] ?? projection?.parts[i] else {continue}
            let end=start+count
            guard end<=page.strokes.count else {throw InkArchive.Fault.count}
            let lines=page.strokes[start..<end]
            if old,s.ink.inkType == .pen {
                let scale=hypot(s.transform.a,s.transform.b)
                guard let first=lines.first,scale.isFinite,scale>0,let projection,
                      Pen.black.limits.contains(first.width),
                      lines.allSatisfy({$0.width==first.width}),
                      zip(lines,projection.lines[start..<end]).allSatisfy({a,b in
                          a.tool==b.tool && a.rgb==b.rgb && a.points==b.points
                      }) else {throw InkArchive.Fault.brush}
                state.tags[i,default:InkTag()].legacyWidth=first.width/scale
            } else if let brush=page.inkBrush {
                let pen=Pen(s.ink)
                let width=CGFloat(brush.rows[i][1])/1000
                let visible=min(pen.limits.upperBound,max(pen.limits.lowerBound,width))
                guard lines.allSatisfy({line in
                    line.tool==pen.rawValue && pen.limits.contains(line.width) &&
                    (line.rgb==nil || line.rgb==s.ink.color.inkComponents?.rgb) &&
                    (pen == .yellow || abs(line.width-visible)<=0.05)
                }) else {throw InkArchive.Fault.brush}
            }
            start=end
        }
        if old && start != page.strokes.count {throw InkArchive.Fault.count}
        return state
    }
}

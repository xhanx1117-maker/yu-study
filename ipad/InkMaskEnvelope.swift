import UIKit
import PencilKit

// Only the failed boundary lane writes this payload. The existing v1 brush
// digest covers the entire payload. The inner seal ties the ordered rows,
// original PK data, stroke indices and exact commands together even if a
// damaged payload is subsequently rebound. Neither digest authenticates a user.
struct InkMaskEnvelope {
    private static let magic=Data([0,0x59,0x53,0x4d,0x41,0x53,0x4b,0xff])
    private static let limit=36*1024*1024
    private static let sealSize=64
    static func recognizes(_ data:Data)->Bool {data.starts(with:magic)}

    struct Writer {
        var data=Data()
        mutating func byte(_ x:UInt8) {data.append(x)}
        mutating func count(_ x:Int) {
            withUnsafeBytes(of:UInt32(x).bigEndian) {data.append(contentsOf:$0)}
        }
        mutating func scalar(_ v:CGFloat) {
            withUnsafeBytes(of:Double(v).bitPattern.bigEndian) {data.append(contentsOf:$0)}
        }
    }
    struct Reader {
        let data:Data
        var offset:Int
        mutating func byte() throws ->UInt8 {
            guard offset<data.endIndex else {throw InkArchive.Fault.decode}
            defer {offset+=1}
            return data[offset]
        }
        mutating func flag() throws ->Bool {
            let v=try byte()
            guard v<=1 else {throw InkArchive.Fault.decode}
            return v==1
        }
        mutating func count(_ range:ClosedRange<Int>) throws ->Int {
            var x=0
            for _ in 0..<4 {x=(x<<8) | Int(try byte())}
            guard range.contains(x) else {throw InkArchive.Fault.decode}
            return x
        }
        mutating func scalar() throws ->CGFloat {
            var bits:UInt64=0
            for _ in 0..<8 {bits=(bits<<8) | UInt64(try byte())}
            let v=Double(bitPattern:bits)
            guard v.isFinite,Float(v).isFinite else {throw InkArchive.Fault.mask}
            return CGFloat(v)
        }
    }

    struct Entry {
        let index:Int
        let shape:InkMaskAlignment
    }
    let entries:[Entry]

    // Big endian: magic / version / PK length / stroke count / entry count /
    // original PK / ordered (index, closed mask) pairs / independent seal.
    func encoded(_ pk:Data,rows:[[Int]],remaining:Int) throws ->Data {
        guard !pk.isEmpty,!Self.recognizes(pk),(1...30000).contains(rows.count),
              (1...64).contains(entries.count) else {throw InkArchive.Fault.mask}
        let maxBytes=min(Self.limit,max(0,remaining)/4*3)
        guard pk.count<=maxBytes else {throw InkSaveFailure.limit}
        var writer=Writer(data:Self.magic)
        writer.count(1);writer.count(pk.count);writer.count(rows.count);writer.count(entries.count)
        writer.data.append(pk)
        for item in entries {
            try Task.checkCancellation()
            writer.count(item.index)
            item.shape.write(to:&writer)
        }
        guard writer.data.count+Self.sealSize<=maxBytes else {throw InkSaveFailure.limit}
        let seal=try InkBrush.digest(rows,writer.data)
        writer.data.append(contentsOf:seal.utf8)
        return writer.data
    }

    // Only after the v1 manifest has been checked. No partial parse or
    // fallback to an editable drawing from a corrupt or unrecognized version.
    static func decode(_ data:Data,rows:[[Int]]) throws ->(PKDrawing,InkMaskEnvelope) {
        guard recognizes(data),data.count<=limit,data.count>magic.count+16+sealSize,
              (1...30000).contains(rows.count) else {throw InkArchive.Fault.decode}
        let body=data.dropLast(sealSize)
        let seal=try InkBrush.digest(rows,body)
        guard data.suffix(sealSize).elementsEqual(seal.utf8) else {throw InkArchive.Fault.brush}
        var reader=Reader(data:body,offset:body.startIndex+magic.count)
        _=try reader.count(1...1)
        let length=try reader.count(1...limit)
        _=try reader.count(rows.count...rows.count)
        let n=try reader.count(1...min(rows.count,64))
        guard length<body.endIndex-reader.offset else {throw InkArchive.Fault.decode}
        let start=reader.offset
        reader.offset+=length
        var entries=[Entry](),previous = -1,budget=16384
        for _ in 0..<n {
            try Task.checkCancellation()
            let i=try reader.count(0...(rows.count-1))
            guard i>previous else {throw InkArchive.Fault.count}
            let shape=try InkMaskAlignment(reading:&reader,remaining:&budget)
            entries.append(Entry(index:i,shape:shape))
            previous=i
        }
        guard reader.offset==body.endIndex else {throw InkArchive.Fault.decode}
        let pk=body.subdata(in:start..<(start+length))
        guard !recognizes(pk),let raw=try? PKDrawing(data:pk),
              raw.strokes.count==rows.count else {throw InkArchive.Fault.decode}
        return (raw,InkMaskEnvelope(entries:entries))
    }

    func confirm(_ strokes:[PKStroke]) throws {
        for item in entries {
            guard strokes.indices.contains(item.index),item.shape.matches(strokes[item.index])
                else {throw InkArchive.Fault.mask}
        }
    }

    // Recreate the native quantization from the restored strokes in a
    // separate, bounded drawing. A neighbouring or displaced outline is
    // insufficient: all regenerated commands must match the embedded PK.
    func restoring(_ raw:PKDrawing,rows:[[Int]]) throws ->PKDrawing {
        var strokes=raw.strokes,subset=[PKStroke](),expected=[InkMaskAlignment]()
        var pathBudget=65536
        for item in entries {
            try Task.checkCancellation()
            let s=strokes[item.index]
            guard !s.path.isEmpty,s.path.count<=pathBudget,let mask=s.mask,
                  let decoded=InkMaskAlignment(mask),
                  let aligned=item.shape.aligned(mask,exact:false) else {throw InkArchive.Fault.mask}
            #if SIM_CHECK
            PartialEraseChecks.measure(item.index,"innerRaw",item.shape.points,aligned)
            #endif
            pathBudget-=s.path.count
            let restored=try item.shape.restoring(s)
            strokes[item.index]=restored
            // Regenerate with the input nib, not the decoded .pen alias.
            // Changing the nib is itself a possible second mask rounding.
            var typed=restored
            if rows[item.index][0]==1,typed.ink.inkType == .pen {
                typed.ink=PKInk(.monoline,color:typed.ink.color)
                typed=try item.shape.restoring(typed)
            }
            subset.append(typed)
            expected.append(decoded)
        }
        let rebuilt=PKDrawing(strokes:strokes)
        guard rebuilt.strokes.count==strokes.count else {throw InkArchive.Fault.count}
        try confirm(rebuilt.strokes)
        #if SIM_CHECK
        PartialEraseChecks.measureRestored(self,"restoredRaw",rebuilt.strokes)
        PartialEraseChecks.envelopeStep("raw")
        #endif
        try Task.checkCancellation()
        let data=PKDrawing(strokes:subset).dataRepresentation()
        guard !data.isEmpty,let repeated=(try? PKDrawing(data:data))?.strokes,
              repeated.count==subset.count else {throw InkArchive.Fault.decode}
        for i in expected.indices {
            #if SIM_CHECK
            let check=repeated[i].mask.flatMap{expected[i].aligned($0,exact:true) ??
                expected[i].aligned($0,exact:false)}
            PartialEraseChecks.measure(entries[i].index,"regenerated",expected[i].points,check)
            #endif
            guard expected[i].matches(repeated[i]) else {throw InkArchive.Fault.mask}
        }
        #if SIM_CHECK
        PartialEraseChecks.envelopeStep("regenerated")
        #endif
        return rebuilt
    }
}

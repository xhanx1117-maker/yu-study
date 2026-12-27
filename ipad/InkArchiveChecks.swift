#if SIM_CHECK
import UIKit
import PencilKit

// Keep the previous reconstruction only as the independent #52 control.
extension InkArchive {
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
}

extension StudyController {
    // Only the known, synthetic pair. Compare alpha area per unit of the
    // original polyline length at 6x, including the same end caps each time.
    // This is measured PK output, independent of the paper-width conversion.
    private func diagonalWidth(_ drawing:PKDrawing,reference:PKDrawing)->CGFloat? {
        guard drawing.strokes.count==1,let stroke=drawing.strokes.first,!stroke.path.isEmpty,
              let original=reference.strokes.first else {return nil}
        let points=original.path.map{$0.location.applying(original.transform)}
        var length:CGFloat=0
        for (p,q) in zip(points,points.dropFirst()) {length+=hypot(p.x-q.x,p.y-q.y)}
        let box=reference.bounds.insetBy(dx:-8,dy:-8).integral
        guard length>0,box.width>0,box.height>0,box.width<=240,box.height<=180 else {return nil}
        let scale:CGFloat=6
        guard let cg=drawing.image(from:box,scale:scale).cgImage else {return nil}
        let w=cg.width,h=cg.height
        guard w==Int(box.width*scale),h==Int(box.height*scale),
              let ctx=CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:4*w,
                                space:CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo:CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue),
              let data=ctx.data else {return nil}
        let rect=CGRect(x:0,y:0,width:CGFloat(w),height:CGFloat(h))
        ctx.clear(rect)
        ctx.draw(cg,in:rect)
        let pixels=data.assumingMemoryBound(to:UInt8.self)
        var sum=0
        for i in stride(from:3,to:w*h*4,by:4) {sum+=Int(pixels[i])}
        return CGFloat(sum)/(255*scale*scale*length)
    }

    // No save, bridge call or session mutation. Record BOTH attempts even if
    // production rejected the first write. Never print coordinates or bytes.
    func inspectDiagonalArchives(_ pair:[InkStack],sizes:[CGSize]) {
        for (i,state) in pair.enumerated() {
            let reference=state.drawing,size=sizes[i]
            let original=reference.strokes
            let base=diagonalWidth(reference,reference:reference)
            func inspect(_ stage:String,_ value:PKDrawing) {
                let strokes=value.strokes
                var detail=InkArchive.summary(strokes)
                if let s=strokes.first,strokes.count==1,!s.path.isEmpty {
                    let diameter=s.path[s.path.count/2].size.width
                    let scale=hypot(s.transform.a,s.transform.b)
                    let raw=InkCodec.paperWidth(diameter,kind:s.ink.inkType)*scale
                    let w=InkBrush.width(s)
                    detail+=" rawPaper=\(raw) unbound"
                    let portable=InkCodec.lines(value,size:size)
                    detail+=" nib=\(diameter) paper=\(w) lines=\(portable.count) vector=\(portable.first?.width ?? -1)"
                }
                if let a=base,let b=diagonalWidth(value,reference:reference) {
                    detail+=" alphaWidth=\(b) delta=\(b-a)"
                } else {detail+=" alphaWidth=unavailable"}
                do {
                    try InkArchive.verify(original,strokes)
                    detail+=" match"
                } catch let fault as InkArchive.Fault {detail+=" "+InkArchive.label(fault)}
                catch {detail+=" unavailable"}
                self.note("ink-readback","fixture\(i+1) \(stage) "+detail)
            }
            inspect("source",reference)
            for rebuild in [false,true] {
                let lane=rebuild ? "fresh":"snapshot"
                let snapshot=InkArchive.snapshotOf(original,rebuild:rebuild)
                inspect(lane,snapshot)
                guard let first=try? PKDrawing(data:snapshot.dataRepresentation()) else {
                    note("ink-readback","fixture\(i+1) \(lane) decode failed")
                    continue
                }
                inspect(lane+" read1",first)
                // An isolated counterfactual, including rejected archives. Use
                // the same visible list as the next normal save, never the FIFO.
                let saved=InkArchive.snapshotOf(first.strokes,rebuild:false)
                guard let second=try? PKDrawing(data:saved.dataRepresentation()) else {
                    note("ink-readback","fixture\(i+1) \(lane) second decode failed")
                    continue
                }
                inspect(lane+" read2",second)
            }
        }
    }

    func verifyReopenedDiagonal(_ drawing:PKDrawing,prior:PKDrawing) throws {
        do {
            try InkArchive.verify(prior.strokes,drawing.strokes)
        } catch let fault as InkArchive.Fault {
            throw StudyError("diagonal archive "+InkArchive.label(fault))
        }
        guard let base=diagonalWidth(prior,reference:prior),base>0,
              let width=diagonalWidth(drawing,reference:prior),abs(width-base)<=0.1 else {
            throw StudyError("diagonal output coverage changed")
        }
        note("ink-readback","verified native alphaWidth=\(width) delta=\(width-base)")
    }

    func verifyDiagonalArchives(_ pair:[InkStack],sizes:[CGSize]) throws {
        for (i,state) in pair.enumerated() {
            let reference=state.drawing,size=sizes[i]
            guard let line=reference.strokes.first,reference.strokes.count==1,line.path.count==25,
                  line.ink.inkType == .monoline,line.mask==nil else {
                throw StudyError("diagonal input missing")
            }
            let first=try InkCodec.storagePage(state,page:i+1,size:size)
            let again=InkCodec.decode(first,size:size)
            let inverse=try InkCodec.batchPage(state,page:i+1,size:size,reverse:true,remaining:16*1024*1024)
            let forward=try InkCodec.batchPage(InkStack(again),page:i+1,size:size,reverse:false,remaining:16*1024*1024)
            for row in [first,inverse,forward] {
                guard let encoded=row.pencilKit,let data=Data(base64Encoded:encoded) else {
                    throw StudyError("missing diagonal bytes")
                }
                let drawing=try PKDrawing(data:data)
                guard let brush=row.inkBrush,brush.rows==[[1,1700,1]],
                      let a=diagonalWidth(reference,reference:reference),a>0,
                      let b=diagonalWidth(drawing,reference:reference),abs(a-b)<=0.1 else {
                    throw StudyError("raw diagonal coverage or binding changed")
                }
                let bound=try InkCodec.openPage(row,size:size)
                try verifyReopenedDiagonal(bound.drawing,prior:reference)
                note("ink-readback","diagonal \(i+1) raw \(InkArchive.summary(drawing.strokes)) delta=\(b-a) bound \(InkArchive.summary(bound.drawing.strokes)) kind=1 paper1000=1700")
                guard row.strokes.count==1,abs(row.strokes[0].width-1.7)<=0.05,
                      row.strokes[0].rgb==line.ink.color.inkComponents?.rgb else {
                    throw StudyError("diagonal output width or pigment changed")
                }
            }
            try rejectChangedArchive(line)
        }
        note("ink-readback","verified both diagonals, single, inverse, second save, coverage and rejection controls")
    }

    private func rejectChangedArchive(_ line:PKStroke) throws {
        var pressure=line,masked=line,moved=line
        pressure.ink=PKInk(.pen,color:line.ink.color)
        masked.mask=UIBezierPath(rect:line.renderBounds.insetBy(dx:1,dy:1))
        moved.transform=CGAffineTransform(translationX:2,y:0)
        for fresh in [false,true] {
            let control=InkArchive.snapshotOf([line],rebuild:fresh).strokes
            try InkArchive.verify([line],control)
            do {
                try InkArchive.verify(control,[])
                throw StudyError("accepted missing stroke")
            } catch InkArchive.Fault.count {}
            do {
                try InkArchive.verify(control,[pressure])
                throw StudyError("accepted changed pen type")
            } catch InkArchive.Fault.kind(_,_) {}
            do {
                try InkArchive.verify([masked],control)
                throw StudyError("accepted erased mask loss")
            } catch InkArchive.Fault.mask {}
        }
        do {
            try InkArchive.verify([line],[moved])
            throw StudyError("accepted a displaced reconstruction")
        } catch InkArchive.Fault.geometry {}
    }
}
#endif

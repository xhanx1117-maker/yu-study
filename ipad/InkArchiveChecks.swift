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

extension InkArchive {
    // Only counts and scalar differences for a fixed synthetic fixture.
    static func maskDetails(_ a:PKStroke,_ b:PKStroke,empty:UIBezierPath?=nil)->String {
        func commands(_ mask:UIBezierPath?)->String {
            guard let mask else {return "nil"}
            if mask.cgPath.isEmpty {return "empty"}
            var counts=[Int](repeating:0,count:5)
            mask.cgPath.applyWithBlock { e in
                let n=Int(e.pointee.type.rawValue)
                if counts.indices.contains(n) {counts[n]+=1}
            }
            return (mask.usesEvenOddFillRule ? "e":"w")+counts.map{String($0)}.joined(separator:",")
        }
        func decimal(_ x:CGFloat)->String {String(format:"%.8f",Double(x))}
        let target=empty ?? b.mask
        let test:MaskCheck
        if let empty,let original=a.mask {test=boundaries(a,b,original,empty,.next)}
        else {test=compareMask(a,b)}
        var delta="na"
        if let p=a.mask,let q=target {
            let l=p.cgPath.normalized(using:p.usesEvenOddFillRule ? .evenOdd:.winding)
            let r=q.cgPath.normalized(using:q.usesEvenOddFillRule ? .evenOdd:.winding)
            let loss=l.subtracting(r,using:.winding).isEmpty ? 0:1
            let gain=r.subtracting(l,using:.winding).isEmpty ? 0:1
            delta="\(loss),\(gain)"
        }
        let t=a.transform,u=b.transform
        let matrix=max(abs(t.a-u.a),abs(t.b-u.b),abs(t.c-u.c),abs(t.d-u.d),abs(t.tx-u.tx),abs(t.ty-u.ty))
        let drift=test.drift.map{decimal($0)} ?? "na"
        var sample="na"
        if !test.accepted,let pair=sampleGap(a,b) {sample=decimal(pair.0)+","+decimal(pair.1)}
        return "s=\(commands(a.mask)) b=\(commands(target)) check=\(test.reason) diff=\(delta) matrix=\(decimal(matrix)) dev=\(drift) samples=\(sample)"
    }
}

extension StudyController {
    // Keep PK rendering out of the application comparator. Compare the full
    // alpha plane on an identical, padded paper-space rect for each reading.
    private func maskAlpha(_ drawing:PKDrawing,_ rect:CGRect) throws ->[UInt8] {
        guard rect.width>0,rect.height>0,rect.width<600,rect.height<600,
              let image=drawing.image(from:rect,scale:4).cgImage else {throw StudyError("mask image")}
        let w=image.width,h=image.height
        guard w==Int(rect.width*4),h==Int(rect.height*4),
              let ctx=CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:w*4,
                                space:CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo:CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue),
              let data=ctx.data else {throw StudyError("mask image context")}
        let frame=CGRect(x:0,y:0,width:CGFloat(w),height:CGFloat(h))
        ctx.clear(frame)
        ctx.draw(image,in:frame)
        let bytes=data.assumingMemoryBound(to:UInt8.self)
        return withExtendedLifetime(ctx) {
            var plane=[UInt8](repeating:0,count:w*h)
            for i in plane.indices {plane[i]=bytes[4*i+3]}
            return plane
        }
    }

    private func maskFixtures()->[(String,InkStack)] {
        let a=CGPoint(x:50,y:135),b=CGPoint(x:205,y:135)
        let straight=InkCodec.stroke([a,b],pen:.yellow,width:12)
        let line=InkCodec.stroke([CGPoint(x:54,y:130),CGPoint(x:68,y:140)],pen:.black,width:2)
        let pen=InkCodec.stroke([CGPoint(x:70,y:140),CGPoint(x:190,y:140)],pen:.black,width:2.85,
                                ink:PKInk(.pen,color:Pen.black.color))
        func page(_ marker:PKStroke,_ other:PKStroke?=nil)->InkStack {
            if let other {return InkStack(PKDrawing(strokes:[marker,other]),rows:[[0,4,-1],[1,4,1]])}
            return InkStack(PKDrawing(strokes:[marker]),rows:[[0,4,-1]])
        }
        var cut=InkCodec.stroke([CGPoint(x:80,y:155),CGPoint(x:440,y:155)],pen:.yellow,width:16)
        var bands=InkCodec.stroke([CGPoint(x:100,y:130),CGPoint(x:360,y:130)],pen:.yellow,width:16)
        if let outline=cut.mask {
            var mask=outline.cgPath
            for rect in [CGRect(x:160,y:130,width:50,height:50),CGRect(x:285,y:130,width:48,height:50)] {
                let gap=rect.applying(cut.transform.inverted())
                mask=mask.subtracting(CGPath(rect:gap,transform:nil),using:.winding)
            }
            cut.mask=UIBezierPath(cgPath:mask)
        }
        let islands=UIBezierPath(rect:CGRect(x:16,y:0.65,width:76,height:4.25))
        islands.append(UIBezierPath(rect:CGRect(x:132,y:0.65,width:100,height:4.25)))
        bands.mask=islands
        let rotated=InkCodec.stroke([a,CGPoint(x:165.125,y:278.375)],pen:.yellow,width:3.3/0.21)
        let wide=InkCodec.stroke([b,CGPoint(x:50.375,y:136.25)],pen:.yellow,width:5.3/0.21)
        let topic=InkCodec.stroke([CGPoint(x:119,y:155),CGPoint(x:238,y:156)],pen:.yellow,width:14)
        let workbook=InkCodec.stroke([CGPoint(x:70,y:90),CGPoint(x:139,y:91)],pen:.yellow,width:6)
        return [("mixed",page(straight,line)),("single",page(straight)),("pressure",page(straight,pen)),
                ("rotate",page(rotated)),("wide",page(wide)),("gaps",page(cut)),("bands",page(bands)),
                ("topic",page(topic)),("workbook",page(workbook))]
    }

    private func maskRound(_ name:String,_ stage:String,_ source:InkStack,_ original:InkStack,
                           _ log:inout String) throws {
        let size=CGSize(width:1000,height:1414)
        let input=source.drawing.strokes
        let bytes:Data
        if name=="workbook" {
            let row=try InkCodec.batchPage(source,page:2,size:size,reverse:stage=="inverse",remaining:16*1024*1024)
            guard let pk=row.pencilKit,let data=Data(base64Encoded:pk),let binding=row.inkBrush,
                  row.inkStack==source.rows else {throw InkArchive.Fault.brush}
            _=try binding.opening(data,segments:row.strokes.count)
            bytes=data
        } else {bytes=PKDrawing(strokes:input).dataRepresentation()}
        let raw=try PKDrawing(data:bytes)
        guard let marker=input.first,let rawMarker=raw.strokes.first,let reference=original.drawing.strokes.first,
              marker.ink.inkType == .marker,marker.mask != nil else {throw StudyError("missing synthetic marker")}
        log+=" raw{"+InkArchive.maskDetails(marker,rawMarker)+"}"
        let projection=InkCodec.project(source,size:size)
        let (brush,read)=try InkBrush.bind(source,parts:projection.parts,bytes:bytes)
        guard let bound=read.drawing.strokes.first else {throw StudyError("missing bound marker")}
        log+=" bound{"+InkArchive.maskDetails(marker,bound)+"}"
        let referenceDrawing=PKDrawing(strokes:[reference])
        let rect=referenceDrawing.bounds.insetBy(dx:-8,dy:-8).integral
        let alpha=try maskAlpha(referenceDrawing,rect)
        let area=alpha.reduce(0){$0+Int($1)}
        guard area>0 else {throw StudyError("empty marker render")}
        func error(_ stroke:PKStroke)throws ->Double {
            let sample=try maskAlpha(PKDrawing(strokes:[stroke]),rect)
            guard sample.count==alpha.count else {throw StudyError("marker image scale")}
            var sum=0
            for i in alpha.indices {sum+=abs(Int(sample[i])-Int(alpha[i]))}
            return Double(sum)/Double(area)
        }
        let first=try error(rawMarker),second=try error(bound)
        log+=" parts=\(projection.parts.first ?? -1) alpha="+String(format:"%.8f,%.8f",first,second)
        let page=InkPage(page:2,strokes:projection.lines,pencilKit:bytes.base64EncodedString(),
                         inkStack:source.rows,inkBrush:brush)
        let encoded=try JSONEncoder().encode(page)
        let row=try JSONDecoder().decode(InkPage.self,from:encoded)
        let restored=try InkCodec.openPage(row,size:size)
        let expected=name=="gaps" ? 3:(name=="bands" ? 2:1)
        guard row.inkBrush==brush,!projection.lines.isEmpty,row.inkStack==original.rows,restored.rows==original.rows,
              projection.parts.first==expected,brush.rows.first?.first==3,
              InkCodec.project(restored,size:size).parts==projection.parts else {throw StudyError("marker segments")}
        if name=="mixed" || name=="pressure" {
            let neighbor=name=="mixed" ? [1,2000,1]:[2,2850,1]
            guard brush.rows==[[3,12000,1],neighbor] else {throw InkArchive.Fault.brush}
        }
        // A visually close image is an extra assertion, never permission to
        // bypass any geometry, mask, brush or actual byte-readback test.
        try InkArchive.verify(input,read.drawing.strokes)
        try InkArchive.verify(original.drawing.strokes,restored.drawing.strokes,step:.fromStart(stage=="resave" ? 2:1))
        guard InkArchive.compareMask(marker,rawMarker).accepted,first<=0.01,second<=0.01 else {
            throw StudyError("marker output changed")
        }
        if stage=="inverse" {
            // Verify the same prior page as the rollback target, including
            // the reverse boundary comparison. The live pair alone owns the FIFO.
            try InkArchive.verify(restored.drawing.strokes,original.drawing.strokes,step:.inverse)
        }
    }

    private func maskControls()->[(String,PKStroke,PKStroke,Bool)] {
        let line=InkCodec.stroke([CGPoint(x:50,y:135),CGPoint(x:205,y:135)],pen:.yellow,width:12)
        let box=CGRect(x:0,y:-3,width:155,height:6)
        func stroke(_ p:UIBezierPath?)->PKStroke {var s=line;s.mask=p;return s}
        let rect=stroke(UIBezierPath(rect:box))
        let round=line.mask?.cgPath
        func cut(_ r:CGRect)->PKStroke {
            guard let round else {return line}
            return stroke(UIBezierPath(cgPath:round.subtracting(CGPath(rect:r,transform:nil),using:.winding)))
        }
        let notch=cut(CGRect(x:70,y:-1,width:0.1,height:9))
        let slit=cut(CGRect(x:70,y:-9,width:0.1,height:18))
        let hole=cut(CGRect(x:70,y:0,width:0.1,height:0.1))
        let island=UIBezierPath(rect:box)
        island.append(UIBezierPath(rect:CGRect(x:70,y:3.35,width:0.1,height:0.1)))
        let stripe=UIBezierPath(rect:CGRect(x:11,y:0.65,width:40,height:3))
        let partial=stroke(stripe)
        let joined=UIBezierPath(rect:CGRect(x:11,y:0.65,width:123,height:3))
        let two=UIBezierPath(rect:CGRect(x:11,y:0.65,width:40,height:3))
        two.append(UIBezierPath(rect:CGRect(x:80,y:0.65,width:54,height:3)))
        let path=UIBezierPath(rect:box)
        let inner=UIBezierPath(rect:CGRect(x:70,y:0,width:2,height:1))
        path.append(inner.reversing())
        let closed=UIBezierPath(rect:box)
        closed.append(inner)
        var shifted=rect
        shifted.transform=rect.transform.concatenating(CGAffineTransform(translationX:0.01,y:0))
        let split=UIBezierPath()
        split.move(to:CGPoint(x:0,y:-3))
        split.addLine(to:CGPoint(x:79,y:-3))
        split.addLine(to:CGPoint(x:155,y:-3))
        split.addLine(to:CGPoint(x:155,y:3))
        split.addLine(to:CGPoint(x:0,y:3))
        split.close()
        let rounded=UIBezierPath(rect:CGRect(x:0,y:-3,width:CGFloat(Float(155).nextUp),height:6))
        func cap(_ split:Bool,_ moved:Bool=false)->PKStroke {
            let curve=UIBezierPath()
            curve.move(to:.zero)
            if split {
                curve.addCurve(to:CGPoint(x:4,y:3),controlPoint1:CGPoint(x:0,y:2),controlPoint2:CGPoint(x:2,y:3))
                curve.addCurve(to:CGPoint(x:8,y:0),controlPoint1:CGPoint(x:6,y:3),controlPoint2:CGPoint(x:8,y:2))
            } else {
                curve.addCurve(to:CGPoint(x:8,y:0),controlPoint1:CGPoint(x:moved ? 1:0,y:4),
                               controlPoint2:CGPoint(x:8,y:4))
            }
            curve.close()
            return stroke(curve)
        }
        return [("split",rect,stroke(split),true),("curve",cap(false),cap(true),true),
                ("precision",rect,stroke(rounded),true),("bend",cap(false),cap(false,true),false),
                ("missing",line,stroke(nil),false),
                ("empty",line,stroke(UIBezierPath()),false),("notch",line,notch,false),
                ("slit",line,slit,false),("hole",hole,line,false),("island",stroke(island),rect,false),
                ("band",stroke(two),partial,false),("bridge",stroke(two),stroke(joined),false),
                ("winding",stroke(path),stroke(closed),false),("shift",rect,shifted,false)]
    }

    // Disjoint from the live two-page FIFO. Read all four physical PK
    // generations and compare both the preceding and original boundaries.
    private func capsuleRound(_ root:InkStack,_ state:InkStack,_ generation:Int,
                              _ log:inout String) throws ->InkStack {
        let size=CGSize(width:1000,height:1414)
        let projection=InkCodec.project(state,size:size)
        let page=try InkCodec.storagePage(state,page:2,size:size)
        guard let pk=page.pencilKit,let bytes=Data(base64Encoded:pk) else {throw InkArchive.Fault.decode}
        let (brush,bound)=try InkBrush.bind(state,parts:projection.parts,bytes:bytes)
        guard page.inkBrush==brush else {throw InkArchive.Fault.brush}
        let encoded=try JSONEncoder().encode(page)
        let opened=try InkCodec.openPage(JSONDecoder().decode(InkPage.self,from:encoded),size:size)
        guard let a=state.drawing.strokes.first,let first=root.drawing.strokes.first,
              let b=opened.drawing.strokes.first,let x=InkArchive.Capsule.ring(a),
              let y=InkArchive.Capsule.ring(b),let z=InkArchive.Capsule.ring(first)
        else {throw InkArchive.Fault.mask}
        let step=InkArchive.Step.fromStart(generation)
        let link=InkArchive.compareMask(a,b),origin=InkArchive.compareMask(first,b,step:step)
        let d=InkArchive.Capsule.Delta(x,y,a.transform,b.transform)
        let start=InkArchive.Capsule.Delta(z,y,first.transform,b.transform)
        log+=" n=\(y.count) link=\(link.reason) root=\(origin.reason)"
        func decimal(_ v:CGFloat)->String {String(format:"%.8f",Double(v))}
        log+=" dx=\(decimal(d.x)) dy=\(decimal(d.y)) d=\(decimal(d.d))"
        log+=" x=\(decimal(start.x)) y=\(decimal(start.y)) start=\(decimal(start.d))"
        let reference=PKDrawing(strokes:[first]),current=PKDrawing(strokes:[b])
        let box=reference.bounds.insetBy(dx:-8,dy:-8).integral
        let base=try maskAlpha(reference,box),restored=try maskAlpha(current,box)
        guard base.count==restored.count else {throw StudyError("capsule render size")}
        var total=0,difference=0
        for i in base.indices {
            total+=Int(base[i])
            difference+=abs(Int(base[i])-Int(restored[i]))
        }
        guard total>0 else {throw StudyError("capsule empty")}
        let alpha=CGFloat(difference)/CGFloat(total)
        log+=" alpha="+decimal(alpha)
        try InkArchive.verify(state.drawing.strokes,bound.drawing.strokes)
        try InkArchive.verify(state.drawing.strokes,opened.drawing.strokes)
        try InkArchive.verify(root.drawing.strokes,opened.drawing.strokes,step:step)
        guard link.accepted,origin.accepted,alpha<=0.01,opened.rows==root.rows,
              ["identical","capsule"].contains(link.reason),["identical","capsule"].contains(origin.reason),
              brush.rows.first?.first==3,projection.parts.first==1,
              InkCodec.project(opened,size:size).parts==projection.parts,
              InkArchive.Capsule.proof(a,b,.next) != nil,InkArchive.Capsule.proof(first,b,step) != nil,
              generation<4 || (link.reason=="identical" && x==y)
        else {throw InkArchive.Fault.mask}
        return opened
    }

    private func rejectCapsuleChange(_ name:String,_ source:PKStroke) throws {
        guard var ring=InkArchive.Capsule.ring(source) else {throw StudyError("missing control ring")}
        // Keep a simple convex polygon with exactly the same number of
        // vertices. Accumulate challenges the already stabilized fourth read.
        if name=="translate" {
            for i in ring.indices {ring[i].x+=0.011}
        } else if name=="accumulate" {
            let i=ring.count/2
            ring[i].x+=0.011
        } else {
            ring[0].x-=0.011
        }
        let path=UIBezierPath()
        path.move(to:ring[0])
        for p in ring.dropFirst() {path.addLine(to:p)}
        path.close()
        var altered=source
        altered.mask=path
        let unpinned=try InkArchive.Capsule.prepare([altered])
        guard let copy=InkArchive.Capsule.ring(altered),copy.count==ring.count,
              unpinned.pinned.isEmpty,InkArchive.Capsule.proof(source,altered,.next)==nil
        else {throw StudyError("invalid capsule control")}
        do {
            try InkArchive.verify([source],[altered])
            throw StudyError("accepted capsule deformation")
        } catch InkArchive.Fault.mask {}
    }

    // Keep the uncorrected native control independent from the product run.
    // Even after a failed comparison, follow every decodable raw generation.
    private func precisionProof(_ original:InkStack) throws {
        var lines=["PRECISION-V1"],failure:Error?
        guard let root=original.drawing.strokes.first else {throw InkArchive.Fault.count}
        let reference=InkArchive.Capsule.reference(root)
        let seed=InkArchive.Capsule.ring(root)
        func position(_ ring:InkArchive.Capsule.Ring)->String {
            if reference?.first==ring {return "p0"}
            if reference?.last==ring {return "p1"}
            return "other"
        }
        func number(_ v:CGFloat)->String {String(format:"%.8f",Double(v))}
        var raw=root
        for n in 1...4 {
            var log="RAW \(n)",reason="decode"
            do {
                let before=raw
                let bytes=PKDrawing(strokes:[before]).dataRepresentation()
                let pk=try PKDrawing(data:bytes)
                guard pk.strokes.count==1,let next=pk.strokes.first else {throw InkArchive.Fault.count}
                raw=next
                reason="ring"
                guard let seed,let a=InkArchive.Capsule.ring(before),let b=InkArchive.Capsule.ring(next),
                      b.count==18 else {throw InkArchive.Fault.mask}
                let d=InkArchive.Capsule.Delta(a,b,before.transform,next.transform).d
                let start=InkArchive.Capsule.Delta(seed,b,root.transform,next.transform).d
                let src=position(a),dst=position(b)
                let check:String
                if src=="other" {check="unmatched"}
                else if dst=="other" {check="off-standard"}
                else if d>0.0105 {check="limit"}
                else if a==b {check="identical"}
                else if src=="p0" && dst=="p1" {check="capsule"}
                else {check="nonadjacent"}
                log+=" n=\(b.count) ref=\(dst) check=\(check) d="+number(d)+" start="+number(start)
                reason="standard"
                guard let reference,reference.count==2 else {throw InkArchive.Fault.mask}
                reason="seed"
                guard reference.first==seed else {throw InkArchive.Fault.mask}
                reason="first"
                if n==1 {
                    guard check=="capsule",InkArchive.Capsule.proof(root,next,.next) != nil else {
                        throw InkArchive.Fault.mask
                    }
                }
                // An off-standard generation cannot become a writable edge.
                if a != b && check != "capsule" {
                    reason="unverified-drift"
                    guard InkArchive.Capsule.proof(before,next,.next)==nil else {throw InkArchive.Fault.mask}
                    do {
                        try InkArchive.verify([before],[next])
                        throw StudyError("accepted uncorrected drift")
                    } catch InkArchive.Fault.mask {}
                }
                log+=" PASS"
            } catch {
                if failure==nil {failure=error}
                log+=" error="+reason+" FAIL"
            }
            lines.append(log)
        }
        var current=original,complete=true
        let size=CGSize(width:1000,height:1414)
        for n in 1...4 {
            var log="SAVE \(n)",reason="prior"
            do {
                guard complete,let input=current.drawing.strokes.first else {throw InkArchive.Fault.mask}
                reason="prepare"
                let expected=try InkArchive.Capsule.prepare(current.drawing.strokes)
                guard let a=InkArchive.Capsule.ring(input),let tmp=expected.strokes.first,
                      let t=InkArchive.Capsule.ring(tmp) else {throw InkArchive.Fault.mask}
                reason="encode"
                let row:InkPage
                do {row=try InkCodec.storagePage(current,page:2,size:size)}
                catch InkSaveFailure.restore {reason="readback";throw InkArchive.Fault.mask}
                reason="reopen"
                let data=try JSONEncoder().encode(row)
                let reopened=try InkCodec.openPage(JSONDecoder().decode(InkPage.self,from:data),size:size)
                guard let result=reopened.drawing.strokes.first,let b=InkArchive.Capsule.ring(result) else {
                    throw InkArchive.Fault.mask
                }
                let src=position(a),temp=position(t),out=position(b)
                log+=" n=\(b.count) src=\(src) temp=\(temp) out=\(out)"
                reason="membership"
                guard src==(n==1 ? "p0":"p1"),temp=="p0",out=="p1",b.count==18,
                      expected.pinned==(n==1 ? []:[0]),original.rows==reopened.rows,
                      InkArchive.Capsule.ring(input)==a,
                      row.inkBrush?.rows==[[3,6000,1]],row.strokes.count==1 else {throw InkArchive.Fault.mask}
                reason="actual"
                try InkArchive.verify(current.drawing.strokes,reopened.drawing.strokes)
                try InkArchive.Capsule.confirm([input],[result],expected.pinned)
                try InkArchive.verify(original.drawing.strokes,reopened.drawing.strokes,step:.fromStart(n))
                current=reopened
                log+=" vertices=\(b.count) exact=1 PASS"
            } catch {
                if failure==nil {failure=error}
                complete=false
                log+=" error="+reason+" FAIL"
            }
            lines.append(log)
        }
        lines.append(failure==nil ? "PRECISION-SUITE PASS":"PRECISION-SUITE FAIL")
        let url=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
            .appendingPathComponent("ink-precision.txt")
        try (lines.joined(separator:"\n")+"\n").write(to:url,atomically:true,encoding:.utf8)
        if let failure {throw failure}
    }

    private func verifyCapsuleSuite(preserving prior:Error?) throws {
        var failure=prior
        var lines=["CAPSULE-V1"]
        do {
            guard let workbook=maskFixtures().first(where:{$0.0=="workbook"}) else {throw InkArchive.Fault.count}
            try precisionProof(workbook.1)
        } catch {if failure==nil {failure=error}}
        var first:PKStroke?,stable:PKStroke?
        for (name,source) in maskFixtures() where ["mixed","single","pressure","wide","workbook"].contains(name) {
            var current=source
            var complete=true
            if name=="mixed" {first=source.drawing.strokes.first}
            for n in 1...4 {
                var log="ROUND \(name) \(n)"
                do {
                    guard complete else {throw StudyError("previous capsule rejected")}
                    current=try autoreleasepool {try capsuleRound(source,current,n,&log)}
                    log+=" PASS"
                } catch {
                    complete=false
                    if failure==nil {failure=error}
                    log+=" FAIL"
                }
                lines.append(log)
            }
            if name=="mixed",complete {stable=current.drawing.strokes.first}
        }
        for name in ["convex","translate","accumulate"] {
            var log="CONTROL "+name+" reject"
            do {
                guard let source=(name=="accumulate" ? stable:first) else {throw StudyError("missing capsule")}
                try rejectCapsuleChange(name,source)
                log+=" PASS"
            } catch {
                if failure==nil {failure=error}
                log+=" FAIL"
            }
            lines.append(log)
        }
        lines.append(failure==nil ? "CAPSULE-SUITE PASS":"CAPSULE-SUITE FAIL")
        let url=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
            .appendingPathComponent("ink-capsule.txt")
        try (lines.joined(separator:"\n")+"\n").write(to:url,atomically:true,encoding:.utf8)
        if let failure {throw failure}
    }

    func verifyMaskSuite(preserving primary:Error?) throws {
        var failure=primary
        var lines=[String]()
        for (name,source) in maskFixtures() {
            for stage in ["forward","inverse","resave"] {
                var log="CASE "+name+" "+stage
                do {
                    try autoreleasepool {
                        var state=source
                        if stage=="resave" {
                            // Prepare the second generation independently even
                            // if first-generation verification refused the edit.
                            let parts=InkCodec.project(source,size:CGSize(width:1000,height:1414)).parts
                            let data=PKDrawing(strokes:source.drawing.strokes).dataRepresentation()
                            let (brush,read)=try InkBrush.bind(source,parts:parts,bytes:data)
                            guard brush.rows.count==source.drawing.strokes.count else {throw InkArchive.Fault.count}
                            state=read
                            state.tags=source.tags
                        }
                        try maskRound(name,stage,state,source,&log)
                    }
                    log+=" PASS"
                } catch {
                    if failure==nil {failure=error}
                    let label=(error as? InkArchive.Fault).map{InkArchive.label($0)} ?? "roundtrip"
                    log+=" error="+label+" FAIL"
                }
                lines.append(log)
            }
        }
        for (name,a,b,expected) in maskControls() {
            var passed=false
            do {
                try InkArchive.verify([a],[b])
                passed=expected
            } catch InkArchive.Fault.mask {
                passed = !expected
            } catch {if failure==nil {failure=error}}
            // PencilKit may collapse an empty UIBezierPath to nil. Require
            // both the actual PK rejection above and the non-nil empty input
            // at the very same boundary comparator, independently of nil.
            let empty=name=="empty" ? UIBezierPath():nil
            if let empty {
                if let original=a.mask {
                    let check=InkArchive.boundaries(a,b,original,empty,.next)
                    passed=passed && !check.accepted && check.reason=="empty"
                } else {passed=false}
            }
            if !passed,failure==nil {failure=StudyError("mask control "+name)}
            let mode=expected ? "equivalent":"reject"
            let end=passed ? " PASS":" FAIL"
            lines.append("CONTROL "+name+" "+mode+" "+InkArchive.maskDetails(a,b,empty:empty)+end)
        }
        do {try verifyCapsuleSuite(preserving:failure)}
        catch {if failure==nil {failure=error}}
        lines.append(failure==nil ? "MASK-SUITE PASS":"MASK-SUITE FAIL")
        do {try InkArchive.maskLog(lines.joined(separator:"\n"))}
        catch {if failure==nil {failure=error}}
        if let failure {throw failure}
    }
}

#endif

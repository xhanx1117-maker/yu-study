#if SIM_CHECK
import UIKit
import PencilKit

// Observe the next two display callbacks, including a failing first sample.
// No polling for a good image and no substitute for a missed display tick.
@MainActor private final class LiftFrames:NSObject {
    var sample:(@MainActor (Int)throws->Void)?
    private(set) var count=0
    private(set) var failure:Error?
    @objc func frame(_ link:CADisplayLink) {
        guard count<2,let sample else {return}
        count+=1
        do {try sample(count)} catch {if failure==nil {failure=error}}
    }
}

extension StudyController {
    // The first synthetic question has an empty margin to the right of its
    // short answers. Inspect the composite scroll view, not a reference
    // drawing or the blue handles. Two samples precede release.
    private func sampleLift(_ b:BoardController,_ tile:PaperTile,_ name:String,
                            center:CGFloat,clearOld:Bool,extra:Bool=false) throws {
        let crop=CGRect(x:200,y:198,width:240,height:80)
        let sheet=b.paperArea,rect=tile.convert(crop,to:sheet)
        guard sheet.window != nil,sheet.bounds.contains(rect) else {throw StudyError("lift outside viewport "+name)}
        let format=UIGraphicsImageRendererFormat()
        format.scale=2;format.preferredRange = .standard;format.opaque=true
        var captured=false
        let shot=UIGraphicsImageRenderer(size:crop.size,format:format).image { renderer in
            let ctx=renderer.cgContext
            ctx.scaleBy(x:crop.width/rect.width,y:crop.height/rect.height)
            ctx.translateBy(x:sheet.bounds.minX-rect.minX,y:sheet.bounds.minY-rect.minY)
            captured=sheet.drawHierarchy(in:CGRect(origin:.zero,size:sheet.bounds.size),afterScreenUpdates:true)
        }
        let folder=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
        guard let png=shot.pngData() else {throw StudyError("no lift capture "+name)}
        let file=extra ? "lift-handoff":"lasso-lift"
        try png.write(to:folder.appendingPathComponent(file+"-"+name+".png"))
        guard captured,let cg=shot.cgImage,cg.width==480,cg.height==160,
              let ctx=CGContext(data:nil,width:480,height:160,bitsPerComponent:8,bytesPerRow:1920,
                                space:CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo:CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue),
              let data=ctx.data else {throw StudyError("lift capture "+name)}
        ctx.draw(cg,in:CGRect(x:0,y:0,width:480,height:160))
        let pixels=data.assumingMemoryBound(to:UInt8.self)
        func columns(_ x:CGFloat)->[Int] {
            var hits=[0,0,0]
            let middle=Int(((x-crop.minX)*2).rounded())
            for i in (middle-40)..<(middle+40) {
                var black=false,red=false,blue=false
                for j in 24..<136 {
                    let k=4*(j*480+i)
                    let r=Int(pixels[k]),g=Int(pixels[k+1]),b=Int(pixels[k+2])
                    if abs(j-80)<12 {
                        if max(r,g,b)<100 {black=true}
                    } else if abs(abs(j-80)-36)<12 {
                        if r>145 && r-g>70 && r-b>70 {red=true}
                        if b>145 && b-r>70 && g-r>35 {blue=true}
                    }
                }
                if black {hits[0]+=1}
                if red {hits[1]+=1}
                if blue {hits[2]+=1}
            }
            return hits
        }
        let target=columns(center),old=columns(260)
        // Read the full blank band. A wide stroke can pass a center swatch
        // even when it visibly trails the handle or leaves a second copy.
        var left=480,right = -1
        for i in 0..<480 {
            for j in 72..<88 {
                let k=4*(j*480+i)
                if max(pixels[k],pixels[k+1],pixels[k+2])<100 {
                    left=min(left,i);right=max(right,i);break
                }
            }
        }
        let observed=crop.minX+CGFloat(left+right+1)/4
        if center==260 {
            let other=columns(370)
            note("lift-handoff","\(name) old370=\(other)")
            guard other==[0,0,0] else {throw StudyError("old lift at 370 "+name)}
        }
        note(file,"\(name) zoom=\(b.effectiveScale) target K/R/B=\(target) old=\(old) blackX=\(observed) expected=\(center)")
        if extra {
            guard target.allSatisfy({$0>=72}),!clearOld || old==[0,0,0],
                  right>left,abs(observed-center)*b.effectiveScale<=2 else {throw StudyError("uncovered lift "+name)}
            return
        }
        try check(target.allSatisfy{$0>=72} && (!clearOld || old==[0,0,0]),"visible K/R/B lift "+name)
        try check(right>left && abs(observed-center)*b.effectiveScale<=2,"ink follows pointer within two screen points "+name)
    }

    // Six strokes exist both before and after the move. Check the two
    // endpoints and pigment of each, rather than relying on a count or UUID.
    private func liftCenters(_ drawing:PKDrawing,_ center:CGFloat,_ name:String) throws {
        let strokes=drawing.strokes
        let pens:[Pen]=[.red,.black,.sky]
        var valid=strokes.count==6,centers=[CGFloat]()
        for (i,s) in strokes.enumerated() {
            guard !s.path.isEmpty else {throw StudyError("empty lift path "+name)}
            let a=s.path[0].location.applying(s.transform)
            let z=s.path[s.path.count-1].location.applying(s.transform)
            let x:CGFloat=i<3 ? 120:center,y=CGFloat(220+18*(i%3))
            centers.append(((a.x+z.x)*50).rounded()/100)
            if Pen(s.ink) != pens[i%3] || abs(a.x-x+40)>1 || abs(z.x-x-40)>1 ||
                abs(a.y-y)>1 || abs(z.y-y)>1 {valid=false}
        }
        note("lift-handoff","\(name) centers=\(centers) valid=\(valid)")
        guard valid else {throw StudyError("lift endpoints or colors "+name)}
    }

    private func savedLift(_ b:BoardController,_ tile:PaperTile,_ moved:InkStack) async throws {
        guard let paper=b.paper else {throw StudyError("lift paper")}
        try await b.flush(paper.scope)
        let scope=String(decoding:try JSONEncoder().encode(paper.scope),as:UTF8.self)
        let json=try await script("""
            const {pencilSaved}=await import(new URL('proof-src/ink-store.js',document.baseURI).href);
            const rows=await pencilSaved(\(scope),'\(paper.hash)');
            const found=rows.filter(r=>r.page===\(tile.page));
            if(found.length!==1||!found[0].revision)throw Error('lift saved page');
            return JSON.stringify(found[0]);
            """)
        let row=try JSONDecoder().decode(InkPage.self,from:Data(json.utf8))
        guard b.paper?.scope==paper.scope,row.page==tile.page,row.projection==2,
              row.inkBrush?.rows.count==6,row.strokes.count==6 else {throw StudyError("lift DB metadata")}
        let restored=try InkCodec.openPage(row,size:tile.size)
        try liftCenters(restored.drawing,370,"DB")
        try InkArchive.verify(moved.drawing.strokes,restored.drawing.strokes)
        let expected=InkCodec.lines(moved.drawing,size:tile.size)
        guard restored.rows==moved.rows,expected.count==6 else {throw StudyError("lift DB stack")}
        for (line,ref) in zip(row.strokes,expected) {
            guard line.points==ref.points,line.tool==ref.tool,line.rgb==ref.rgb,
                  abs(line.width-ref.width)<0.01 else {throw StudyError("lift DB vectors")}
        }
        note("lift-handoff","DB confirmed native=6 vectors=6 stack=match")
    }

    private func uncoveredLift(_ b:BoardController,_ tile:PaperTile,_ name:String,_ x:CGFloat) throws {
        guard b.lasso.landedPages.isEmpty,b.lasso.movingPages.isEmpty,tile.renderProbe.preview==nil else {
            throw StudyError("covered lift "+name)
        }
        try sampleLift(b,tile,name,center:x,clearOld:x != 260,extra:true)
    }

    func proveLassoLift(_ b:BoardController,_ tile:PaperTile) async throws {
        guard let pad=tile.canvas else {throw StudyError("lasso lift canvas")}
        let editor=b.lasso,id=tile.page
        let before=b.sheetInk(id),count=b.recentEdits.count
        let zoom=b.effectiveScale,offset=b.paperArea.contentOffset
        @MainActor func focus(_ scale:CGFloat){
            b.paperArea.setZoomScale(scale,animated:false)
            let bounds=b.paperArea.bounds
            b.offset(CGPoint(x:320*b.effectiveScale-bounds.width/2,y:238*b.effectiveScale-bounds.height/2),animated:false)
            b.showVisible()
        }
        defer {
            editor.clear()
            b.paperArea.setZoomScale(zoom,animated:false)
            b.offset(offset,animated:false)
            b.showVisible()
        }
        focus(b.fitScale*1.5)
        @MainActor func select(_ x:CGFloat){
            let p=CGMutablePath()
            p.addRect(CGRect(x:x-53,y:200,width:106,height:76))
            editor.pick(p)
        }
        let sample:[(Pen,CGFloat)]=[(.red,220),(.black,238),(.sky,256)]
        let lines=sample.map { pen,y in
            InkCodec.stroke([CGFloat(80),120,160].map{CGPoint(x:$0,y:y)},pen:pen,width:5)
        }
        let source=InkStack(PKDrawing(strokes:lines))
        try check(b.commitInk([id:source]),"lift fixture ink")
        select(120)
        editor.copy(cutting:false)
        let point=CGPoint(x:260,y:238)
        try check(!editor.hasSelection && editor.start(point),"lift paste target")
        editor.end(point)
        editor.paste()
        let pasted=b.sheetInk(id),live=pad.drawing
        let base=b.paperArea.contentOffset,frame=tile.frame
        try check(pasted.drawing.strokes.count==6 && editor.fragment?.drawing.strokes.count==3,"editable three-color paste")
        try check(editor.start(point),"drag the pasted ink")
        let halfway=CGPoint(x:315,y:238),end=CGPoint(x:370,y:238)
        UITraitCollection(userInterfaceStyle:.dark).performAsCurrent {editor.track(halfway)}
        try check(editor.movingPages==[id] && pad.drawing==live,"one lift, original canvas still intact")
        try sampleLift(b,tile,"moving",center:315,clearOld:false)
        editor.track(end)
        try sampleLift(b,tile,"before-release",center:370,clearOld:true)
        try check(pad.drawing==live && b.sheetInk(id)==pasted && b.recentEdits.count==count+2,
                  "no transient canvas or history writes")
        let calls=tile.renderCalls,placement=tile.placementNumber,version=b.versions[id] ?? 0
        editor.end(end)
        let moved=b.sheetInk(id)
        try check(editor.landedPages==[id] && b.paperArea.contentOffset==base && tile.frame==frame,
                  "ink landing keeps the paper fixed")
        try sampleLift(b,tile,"released",center:370,clearOld:true)
        guard let bounds=editor.fragment?.bounds else {throw StudyError("lift bounds")}
        try check(abs(bounds.midX-370)<0.1 && abs(bounds.midY-238)<0.1,"landing matches the pointer")
        guard let strip=b.stage.subviews.compactMap({$0 as? LassoStrip}).first else {throw StudyError("lift strip")}
        let visible=b.column.convert(bounds,to:b.stage)
        try check(!strip.isHidden && b.stage.safeAreaLayoutGuide.layoutFrame.contains(strip.frame) &&
                  !strip.frame.intersects(visible),"menu outside moved ink and inside safe area")
        // Do not let the opaque landing composition prove its own result.
        // Require native rendering, then remove the selection before sampling.
        let stamp=version+1
        @MainActor func inspect(_ name:String) throws {
            note("lift-handoff","\(name) placement=\(tile.presentedPlacement)/\(tile.placementNumber) calls=\(tile.renderCalls) edits=\(b.recentEdits.count-count) version=\(b.versions[id] ?? -1)")
            try liftCenters(b.sheetInk(id).drawing,370,name+" model")
            try liftCenters(pad.drawing,370,name+" pad")
            guard tile.canvas === pad,!pad.isHidden,pad.window != nil,
                  b.sheetInk(id)==moved,stamp==b.versions[id],b.recentEdits.count==count+3,
                  editor.movingPages.isEmpty,editor.landedPages.isEmpty,
                  !tile.replacementPending,tile.renderProbe.preview==nil else {throw StudyError("lift changed "+name)}
        }
        @MainActor func confirmed(_ prior:Int,_ priorCalls:Int) ->Bool {
            tile.canvas === pad && tile.renderCalls>priorCalls && !tile.replacementPending &&
                tile.renderProbe.preview==nil && tile.placementNumber>prior &&
                tile.presentedPlacement==tile.placementNumber
        }
        note("lift-handoff","release prior=\(placement) placement=\(tile.placementNumber) calls=\(calls) version=\(version)->\(b.versions[id] ?? -1) edits=\(b.recentEdits.count-count)")
        try liftCenters(moved.drawing,370,"release model")
        try liftCenters(pad.drawing,370,"release pad")
        do {try await wait("lasso move native completion") {confirmed(placement,calls)}} catch {
            note("lift-handoff","incomplete placement=\(tile.presentedPlacement)/\(tile.placementNumber) calls=\(tile.renderCalls) pending=\(tile.replacementPending) samePad=\(tile.canvas === pad)")
            throw error
        }
        editor.clear()
        try check(editor.landedPages.isEmpty && pad.drawing.strokes.count==6,"native result uncovered")
        // The first frame is still decisive. Keep its failure while gathering
        // independent later frames and the real store receipt for diagnosis.
        var first:Error?
        do {
            try sampleLift(b,tile,"native",center:370,clearOld:true)
        } catch {first=error}
        do {try inspect("native")} catch {if first==nil {first=error}}
        let frames=LiftFrames()
        frames.sample={ [self] i in
            let name="next-\(i)"
            try uncoveredLift(b,tile,name,370)
            try inspect(name)
        }
        let link=CADisplayLink(target:frames,selector:#selector(LiftFrames.frame(_:)))
        link.add(to:.main,forMode:.common)
        do {
            defer {link.invalidate();frames.sample=nil}
            try await wait("lift display callbacks") {frames.count==2}
            if let failure=frames.failure {throw failure}
        } catch {if first==nil {first=error}}
        do {
            try await savedLift(b,tile,moved)
            try inspect("flushed")
        } catch {
            note("lift-handoff","DB or post-flush verification failed")
            if first==nil {first=error}
        }
        if let first {throw first}
        select(370)
        editor.showHandles()
        let grip=CGPoint(x:bounds.maxX+6/b.effectiveScale,y:bounds.maxY+6/b.effectiveScale)
        let grow=CGPoint(x:grip.x+22,y:grip.y+12)
        try check(editor.start(grip),"lift resize grip")
        editor.track(grow)
        try check(editor.movingPages==[id] && b.sheetInk(id)==moved,"resize preview before commit")
        editor.end(grow)
        let grown=b.sheetInk(id)
        try check(editor.landedPages==[id] && (editor.fragment?.bounds.width ?? 0)>bounds.width,"resize landing")
        b.travel(redo:false)
        try check(editor.landedPages.isEmpty && b.sheetInk(id)==moved,"undo lift resize")
        b.travel(redo:true)
        try check(b.sheetInk(id)==grown,"redo lift resize")
        b.travel(redo:false)
        let undoPlacement=tile.placementNumber,undoCalls=tile.renderCalls
        b.travel(redo:false)
        try check(b.sheetInk(id)==pasted,"undo three-color move")
        try await wait("lift restored paste") {confirmed(undoPlacement,undoCalls)}
        try liftCenters(pad.drawing,260,"undo pad")
        try uncoveredLift(b,tile,"undo",260)
        let redoPlacement=tile.placementNumber,redoCalls=tile.renderCalls
        b.travel(redo:true)
        try check(b.sheetInk(id)==moved,"redo three-color move")
        try await wait("lift settled replay") {confirmed(redoPlacement,redoCalls)}
        try liftCenters(pad.drawing,370,"redo pad")
        try uncoveredLift(b,tile,"redo",370)
        select(370)
        focus(b.fitScale)
        let stable=pad.drawing
        try check(editor.start(end),"re-enter selection at fit zoom")
        editor.track(point)
        try sampleLift(b,tile,"zoom-return",center:260,clearOld:false)
        editor.clear()
        try check(editor.movingPages.isEmpty && editor.landedPages.isEmpty && pad.drawing==stable &&
                  b.sheetInk(id)==moved && !b.penActive,"cancel lift after zoom")
        for _ in 0..<3 {b.travel(redo:false)}
        try check(b.sheetInk(id)==before && b.recentEdits.count==count,"lift proof leaves original ink and history")
        guard let paper=b.paper else {throw StudyError("lift restore scope")}
        try await b.flush(paper.scope)
        guard b.sheetInk(id)==before,b.recentEdits.count==count else {throw StudyError("lift restored flush")}
        note("lift-handoff","restored after cancel")
        note("lasso-lift","completed paste move resize undo redo zoom cancel")
        try proveLassoCorrections(b,tile)
    }

    // Only the local SIM_CHECK paper is marked. Exercise the real menu
    // action, including refresh() and the source with no remaining ink.
    private func proveLassoCorrections(_ b:BoardController,_ tile:PaperTile) throws {
        guard let saved=b.paper,let pad=tile.canvas else {throw StudyError("lasso results fixture")}
        let shown=b.showResults,editor=b.lasso,n=b.recentEdits.count,original=b.sheetInk(tile.page)
        var paper=saved
        paper.graded=true;paper.locked=true
        paper.marks=["1":Pick(choice:2,wrong:true,keys:[1]),"2":Pick(choice:2,keys:[2])]
        b.paper=paper;b.showResults=true;b.refresh()
        defer {editor.clear();b.paper=saved;b.showResults=shown;b.refresh()}
        let stamps=tile.symbols(paper,show:true).compactMap { symbol -> GradePencil? in
            if case let .pencil(s)=symbol {return s}
            return nil
        }
        guard let a=stamps.first(where:{$0.number==1})?.rect,
              let d=stamps.first(where:{$0.number==2})?.rect else {throw StudyError("missing grade pigments")}
        let start=CGPoint(x:a.midX,y:a.midY),end=CGPoint(x:d.midX,y:d.midY)
        let lines=[start.y-25,start.y+25].map { y in
            InkCodec.stroke([start.x-26,start.x,start.x+26].map{CGPoint(x:$0,y:y)},pen:.sky,width:5)
        }
        try check(b.commitInk([tile.page:InkStack(PKDrawing(strokes:lines))]),"lasso corrections fixture")
        let p=CGMutablePath()
        p.addRect(CGRect(x:start.x-34,y:start.y-34,width:68,height:68))
        editor.pick(p)
        try check(editor.start(start),"start lift at grade slash")
        editor.track(end)
        @MainActor func toggle() throws {
            guard let action=b.actions().children.first(where:{$0.title=="채점 표시"}) as? UIAction else {
                throw StudyError("missing results action")
            }
            let button=UIButton()
            button.addAction(action,for:.touchUpInside)
            button.sendActions(for:.touchUpInside)
        }
        @MainActor func sample(_ label:String,_ visible:Bool) throws {
            try check(b.showResults==visible && tile.renderProbe.graded==visible,"tile grading "+label)
            for (i,c) in [start,end].enumerated() {
                let crop=CGRect(x:c.x-32,y:c.y-32,width:64,height:64)
                let sheet=b.paperArea,rect=tile.convert(crop,to:sheet)
                guard sheet.bounds.contains(rect) else {throw StudyError("grading crop outside viewport")}
                let format=UIGraphicsImageRendererFormat()
                format.scale=2;format.opaque=true;format.preferredRange = .standard
                var drew=false
                let shot=UIGraphicsImageRenderer(size:crop.size,format:format).image { renderer in
                    let ctx=renderer.cgContext
                    ctx.scaleBy(x:crop.width/rect.width,y:crop.height/rect.height)
                    ctx.translateBy(x:sheet.bounds.minX-rect.minX,y:sheet.bounds.minY-rect.minY)
                    drew=sheet.drawHierarchy(in:CGRect(origin:.zero,size:sheet.bounds.size),afterScreenUpdates:true)
                }
                guard drew,let cg=shot.cgImage,
                      let ctx=CGContext(data:nil,width:128,height:128,bitsPerComponent:8,bytesPerRow:512,
                        space:CGColorSpaceCreateDeviceRGB(),
                        bitmapInfo:CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue),
                      let data=ctx.data else {throw StudyError("grading pixel capture")}
                ctx.draw(cg,in:CGRect(x:0,y:0,width:128,height:128))
                let px=data.assumingMemoryBound(to:UInt8.self)
                var red=0,sky=0
                for k in stride(from:0,to:128*128*4,by:4) {
                    let r=Int(px[k]),g=Int(px[k+1]),blue=Int(px[k+2])
                    if r>120 && r-g>32 && r-blue>24 {red+=1}
                    if blue>135 && blue-r>70 && g-r>35 {sky+=1}
                }
                note("lasso-lift","grade \(label) patch=\(i) red=\(red) sky=\(sky)")
                try check((visible ? red>10:red==0) && (i==0 ? sky==0:sky>100),
                          "grade and lifted ink pixels \(label) \(i)")
            }
        }
        try toggle()
        try sample("drag-hidden",false)
        try check(editor.movingPages==[tile.page],"toggle keeps lift moving")
        editor.end(end)
        let stamp=editor.revision,landed=b.sheetInk(tile.page),live=pad.drawing,versions=b.versions
        for (i,visible) in [true,false,true].enumerated() {
            try toggle()
            try sample("landed-\(i)",visible)
            try check(editor.landedPages==[tile.page] && editor.revision==stamp && editor.hasSelection &&
                      b.sheetInk(tile.page)==landed && pad.drawing==live && b.versions==versions &&
                      b.recentEdits.count==n+2 && b.paper?.marks==paper.marks,"grading toggle keeps selection, ink, marks and history")
        }
        b.travel(redo:false);b.travel(redo:false)
        try check(b.sheetInk(tile.page)==original && b.recentEdits.count==n,"restore after lasso correction proof")
    }
}
#endif

#if SIM_CHECK
import UIKit
import PencilKit

extension StudyController {
    // Page 2 of the first synthetic round. Start with a partially erased
    // marker. The lasso removes a *second* piece without filling the first.
    func prepareErasedMarker(_ board:BoardController) throws {
        guard let tile=board.tiles.first(where:{$0.page==2}) else {throw StudyError("marker page")}
        var marker=InkCodec.stroke([CGPoint(x:80,y:155),CGPoint(x:440,y:155)],pen:.yellow,width:16)
        guard let initial=marker.mask else {throw StudyError("marker outline")}
        let cut=CGRect(x:160,y:130,width:50,height:50).applying(marker.transform.inverted())
        marker.mask=UIBezierPath(cgPath:initial.cgPath.subtracting(CGPath(rect:cut,transform:nil),using:.winding))
        let previous=board.pens.mode,options=board.lasso.options
        defer {board.lasso.clear();board.lasso.options=options;board.useMode(previous)}
        board.useMode(.lasso)
        board.lasso.options=LassoOptions(rectangle:true,writing:false,marker:true)
        try check(board.commitInk([2:InkStack(PKDrawing(strokes:[marker]))]),"partially erased marker on page two")
        let path=CGMutablePath()
        path.addRect(CGRect(x:285,y:130,width:48,height:50).applying(InkWindow(tile).shift))
        board.lasso.pick(path)
        board.lasso.edit(.remove)
        try verifyMarkerGaps(board.sheetInk(2).drawing,"before close")
    }
    func verifyMarkerGaps(_ drawing:PKDrawing,_ label:String)throws {
        func visible(_ x:CGFloat)->Bool {
            drawing.strokes.contains { s in
                guard s.ink.inkType == .marker,let mask=s.mask else {return false}
                return mask.contains(CGPoint(x:x,y:155).applying(s.transform.inverted()))
            }
        }
        let points:[CGFloat]=[90,145,170,185,200,221,275,295,310,323,345,430]
        let state=points.map(visible)
        try check(state == [true,true,false,false,false,true,true,false,false,false,true,true],
                  "both erased gaps and all three marker sections survive "+label)
        let region=CGRect(x:60,y:135,width:400,height:40)
        guard let data=drawing.image(from:region,scale:3).pngData() else {throw StudyError("marker proof")}
        let url=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
            .appendingPathComponent("gaps-"+label.replacingOccurrences(of:" ",with:"-")+".png")
        try data.write(to:url)
    }
    func verifyRestartedInk() async throws {
        let json=try await script("""
            const {entries,state}=await import(new URL('proof-src/db.js',document.baseURI).href);
            const s=await state(),a=s.sessions.find(x=>x.grading?.confirmed && x.grading.wrong.length===1);
            const r=(await entries('pencil:1:')).find(x=>x.attempt===a?.id && x.page===2);
            return JSON.stringify(r || {});
            """)
        let row=try JSONDecoder().decode(InkPage.self,from:Data(json.utf8))
        try check(row.strokes.count==3 && row.pencilKit?.isEmpty==false,"relaunch restores native and portable records")
        let size=CGSize(width:1000,height:1414)
        let native=InkCodec.decode(row,size:size)
        try check(native.strokes.count==1,"native marker remains one masked stroke")
        try verifyMarkerGaps(native,"after restart")
        let flat=InkPage(page:2,strokes:row.strokes,pencilKit:nil,projection:2)
        try verifyMarkerGaps(InkCodec.decode(flat,size:size),"portable only")
        try await verifyRestartedNibs()
    }
    func exerciseLasso(_ b:BoardController,_ tile:PaperTile) async throws {
        let editor=b.lasso,id=tile.page
        let original=b.sheetInk(id),old=editor.options
        let count=b.recentEdits.count
        defer {editor.options=old;editor.clear()}
        func box(_ rect:CGRect)->CGMutablePath {
            let p=CGMutablePath();p.addRect(rect);return p
        }
        let whole=CGRect(x:36,y:115,width:386,height:112)
        editor.options=LassoOptions(rectangle:true,writing:false,marker:true)
        try check(LassoOptions.read()==editor.options,"lasso shape and target survive a new settings session")
        try check(editor.start(CGPoint(x:whole.maxX,y:whole.maxY)),"reverse rectangle starts")
        editor.end(whole.origin)
        try check(editor.fragment?.drawing.strokes.count==1 && editor.fragment?.drawing.strokes.first?.ink.inkType == .marker,"lasso marker filter")
        await snap("lasso-marker")
        editor.edit(.remove)
        let pen=b.sheetInk(id).drawing
        try check(pen.strokes.count==1 && pen.strokes[0].ink.inkType != .marker && !editor.hasSelection,"lasso deletion leaves handwriting")
        b.travel(redo:false)
        try check(b.sheetInk(id)==original,"lasso undo restores exact ink")
        b.travel(redo:true)
        try check(b.sheetInk(id).drawing==pen,"lasso redo restores edited ink")
        b.travel(redo:false)
        editor.options=LassoOptions(rectangle:false,writing:true,marker:false)
        let start=CGPoint(x:41,y:141)
        try check(editor.start(start),"freeform starts")
        for pt in [CGPoint(x:92,y:145),CGPoint(x:140,y:173),CGPoint(x:405,y:115),CGPoint(x:405,y:224),CGPoint(x:39,y:229)] {
            editor.track(pt)
        }
        editor.end(start)
        try check(editor.fragment?.drawing.strokes.count==1 && editor.fragment?.drawing.strokes.first?.ink.inkType != .marker,"freeform pen filter")
        await snap("lasso-free")
        editor.duplicate()
        try check(b.drawings[id]?.strokes.count==3 && editor.fragment?.drawing.strokes.count==1,"duplicate remains independently selected")
        editor.edit(.tint(InkPalette.green))
        try check(b.drawings[id]?.strokes.last?.ink.color.inkComponents?.rgb==InkPalette.green &&
                  b.drawings[id]?.strokes[1].ink.color.inkComponents?.rgb != InkPalette.green,"style only changes the copy")
        editor.edit(.remove)
        try check(b.drawings[id]?.strokes.count==2,"remove copy")
        for _ in 0..<max(0,b.recentEdits.count-count) {b.travel(redo:false)}
        editor.options=LassoOptions()
        editor.pick(box(whole))
        editor.edit(.group)
        editor.edit(.layer(1))
        let tagged=b.sheetInk(id)
        try check(tagged.rows==[[0,1,1],[1,1,1]],"group and layer attached only to selected strokes")
        if let scope=b.paper?.scope {
            try await b.flush(scope)
            let json=try await script("""
                const {entries}=await import(new URL('proof-src/db.js',document.baseURI).href);
                const row=(await entries('pencil:1:')).find(r=>r.page===1 && r.inkStack);
                return JSON.stringify(row?.inkStack || []);
                """)
            try check(json=="[[0,1,1],[1,1,1]]","lasso stack persisted with the native page")
        }
        editor.clear()
        editor.pick(box(CGRect(x:63,y:177,width:26,height:28)),tap:true)
        try check(editor.fragment?.drawing.strokes.count==2,"tap selects an explicit group")
        editor.edit(.ungroup)
        try check(b.sheetInk(id).tags.values.allSatisfy{$0.group==0},"ungroup without changing layer")
        let beforePreview=b.sheetInk(id)
        let center=CGPoint(x:215,y:175)
        let end=CGPoint(x:225,y:190)
        try check(editor.start(center),"drag grouped ink")
        editor.track(end)
        try check(b.sheetInk(id)==beforePreview,"move preview leaves durable page intact")
        editor.clear()
        try check(b.sheetInk(id)==beforePreview && !b.penActive,"cancelled lasso drag restores page")
        editor.pick(box(whole))
        try check(editor.start(center),"move begins")
        editor.end(end)
        if b.batchPreparation != nil {
            try await wait("masked drop"){b.batchPreparation==nil && !b.busy}
        }
        guard let changed=b.drawings[id] else {throw StudyError("move")}
        let delta=changed.strokes[1].transform.tx-original.drawing.strokes[1].transform.tx
        try check(abs(delta-10)<0.1,"drag translates strokes in unscaled units")
        guard let before=editor.fragment?.bounds else {throw StudyError("resize setup")}
        let grip=CGPoint(x:before.maxX+6/b.effectiveScale,y:before.maxY+6/b.effectiveScale)
        try check(editor.start(grip),"handle starts")
        editor.end(CGPoint(x:grip.x+42,y:grip.y+18))
        if b.batchPreparation != nil {
            try await wait("masked resize"){b.batchPreparation==nil && !b.busy}
        }
        try check((editor.fragment?.bounds.width ?? 0)>before.width,"corner proportionally scales selection")
        await snap("lasso-handles")
        for _ in 0..<max(0,b.recentEdits.count-count) {b.travel(redo:false)}
        try check(b.sheetInk(id)==original && b.inkTags[id]==nil,"undo lasso stack leaves no metadata")
        editor.clear()
        // Copy/cut use the same clipboard as the menu. It must contain only
        // the selected type of ink, stay editable and leave the OMR alone.
        editor.options=LassoOptions(rectangle:true,writing:true,marker:false)
        editor.pick(box(whole))
        editor.copy(cutting:false)
        try check(b.sheetInk(id)==original && !editor.hasSelection,"copy keeps the original drawing")
        let target=CGPoint(x:340,y:335)
        try check(editor.start(target),"tap blank space after copy")
        editor.end(target)
        editor.paste()
        try check(b.sheetInk(id).drawing.strokes.count==3 && editor.fragment?.drawing.strokes.count==1,
                  "paste inserts only the selected handwriting")
        editor.edit(.back)
        try check(b.drawings[id]?.strokes.first?.ink.inkType != .marker,"send selected handwriting behind marker")
        editor.edit(.front)
        try check(b.drawings[id]?.strokes.first?.ink.inkType == .marker,"bring selected handwriting to front")
        editor.copy(cutting:true)
        try check(b.sheetInk(id).drawing.strokes.count==2 && !editor.hasSelection,"cut removes just the pasted ink")
        for _ in 0..<max(0,b.recentEdits.count-count) {b.travel(redo:false)}
        try check(b.sheetInk(id)==original,"undo paste ordering and cut restores source")
        editor.options=LassoOptions()
        try await proveLassoLift(b,tile)
        // A two-point marker crosses the box. Its two outer portions must
        // survive this edit and both native and portable archival paths.
        let line=InkCodec.stroke([CGPoint(x:50,y:155),CGPoint(x:330,y:155)],pen:.yellow,width:13)
        let source=InkStack(PKDrawing(strokes:[line]))
        let window=InkWindow(page:1,region:CGRect(x:25,y:100,width:385,height:190),origin:CGPoint(x:0,y:320))
        var scope=LassoPage(source)
        scope.select(box(CGRect(x:105,y:337,width:75,height:71)),window:window,options:LassoOptions(),tap:false)
        guard let fragment=InkFragment([1:scope]) else {throw StudyError("cropped mask selection")}
        try check(fragment.bounds.width<78,"cropped lasso clips the copied center")
        var duplicated=scope
        duplicated.apply(.duplicate(CGAffineTransform(translationX:0,y:24)))
        try check(duplicated.rows.count==2 && !duplicated.rows[0].picked && duplicated.rows[1].picked,
                  "copying a partial stroke keeps the original intact")
        scope.apply(.remove)
        let restored=try PKDrawing(data:scope.base.drawing.dataRepresentation())
        guard let stroke=restored.strokes.first,let mask=stroke.mask else {throw StudyError("missing lasso mask")}
        func visible(_ x:CGFloat)->Bool {mask.contains(CGPoint(x:x,y:155).applying(stroke.transform.inverted()))}
        try check(visible(63) && !visible(158) && visible(322),"crossing marker kept outside the loop after native restoration")
        let lines=InkCodec.lines(restored,size:tile.size)
        try check(lines.count==2 && (lines.first?.points.last ?? 0)>0 &&
            lines.allSatisfy{$0.tool=="yellow" && !$0.points.isEmpty},"portable ink keeps both outer segments without bridging the gap")
        let path=CGMutablePath()
        path.move(to:CGPoint(x:100,y:320));path.addLine(to:CGPoint(x:100,y:448))
        path.addLine(to:CGPoint(x:115,y:448));path.addLine(to:CGPoint(x:226,y:432))
        path.addLine(to:CGPoint(x:226,y:425));path.addLine(to:CGPoint(x:107,y:425))
        path.closeSubpath()
        var narrow=LassoPage(source)
        narrow.select(path,window:window,options:LassoOptions(),tap:false)
        try check(narrow.rows.contains(where:{$0.picked}) && narrow.rows.contains(where:{!$0.picked}),"nonrectangular loop clips rather than using its bounding box")
        try proveEnclosedMarker()
        try await proveCutOwnership(b)
        try await LassoMoveChecks().run(self)
        // The same action spanning the gutter takes exactly one undo.
        if let second=b.tiles.dropFirst().first,second.page != id {
            let oldSecond=b.sheetInk(second.page)
            try check(oldSecond.drawing.strokes.isEmpty && oldSecond.tags.isEmpty,"page two starts empty")
            try check(!b.commitInk([second.page:InkStack()]) && b.recentEdits.count==count,
                      "an empty page with another PencilKit revision consumes no undo")
            let bottom=InkCodec.stroke([CGPoint(x:120,y:tile.size.height-25),CGPoint(x:250,y:tile.size.height-25)],pen:.black,width:2)
            let top=InkCodec.stroke([CGPoint(x:120,y:25),CGPoint(x:250,y:25)],pen:.red,width:2)
            var expected=b.connection.nextBatchSequence
            @MainActor func settled(_ label:String) async throws {
                expected+=1
                try await wait(label) {
                    b.connection.failure != nil ||
                        (b.batchPreparation==nil && !b.busy && !b.connection.pending)
                }
                if let failure=b.connection.failure {throw failure}
                try check(b.connection.nextBatchSequence==expected,label+" accepted exactly one batch")
            }
            b.commitInk([id:InkStack(PKDrawing(strokes:[bottom])),second.page:InkStack(PKDrawing(strokes:[top]))])
            try await settled("two page setup")
            let n=b.recentEdits.count
            let scale=b.effectiveScale,offset=b.paperArea.contentOffset
            let seam=(tile.frame.maxY+second.frame.minY)/2
            b.paperArea.setZoomScale(b.fitScale*0.76,animated:false)
            b.offset(CGPoint(x:-b.paperArea.contentInset.left,y:seam*b.effectiveScale-b.paperArea.bounds.height/2),animated:false)
            b.showVisible()
            let pair=[b.sheetInk(id),b.sheetInk(second.page)]
            editor.pick(box(CGRect(x:82,y:tile.frame.maxY-52,width:220,height:118)))
            let grip=CGPoint(x:180,y:seam-18),destination=CGPoint(x:225,y:seam-15)
            try check(tile.live && second.live && editor.start(grip),"lift both sides of the visible gutter")
            editor.track(destination)
            try check(editor.movingPages==[id,second.page] && [b.sheetInk(id),b.sheetInk(second.page)]==pair,
                      "both lifts precede any page replacement")
            await snap("lasso-lift-seam")
            editor.end(destination)
            try check(b.busy && editor.movingPages==[id,second.page],"keep both lifts through batch preparation")
            try await settled("seam move")
            try check(editor.landedPages==[id,second.page] && b.recentEdits.count==n+1,
                      "one accepted seam move covers both destinations")
            for (i,key) in [id,second.page].enumerated() {
                let before=pair[i].drawing.bounds,after=b.sheetInk(key).drawing.bounds
                try check(abs(after.midX-before.midX-45)<0.5 && abs(after.midY-before.midY-3)<0.5,
                          "matching seam displacement page \(key)")
            }
            b.travel(redo:false)
            try await settled("undo seam move")
            try check([b.sheetInk(id),b.sheetInk(second.page)]==pair && editor.landedPages.isEmpty &&
                      b.recentEdits.count==n,"seam undo retires both lifts")
            b.paperArea.setZoomScale(scale,animated:false)
            b.offset(offset,animated:false)
            b.showVisible()
            editor.pick(box(CGRect(x:82,y:tile.frame.maxY-52,width:220,height:118)))
            try check(editor.fragment?.drawing.strokes.count==2,"one lasso across pages")
            editor.edit(.remove)
            try await settled("two page removal")
            try check(b.recentEdits.count==n+1 && b.drawings[id]?.strokes.count==0 &&
                      b.drawings[second.page]?.strokes.count==0,"remove both selected strokes in one action")
            b.travel(redo:false)
            try await settled("undo removal")
            try check(b.drawings[id]?.strokes.count==1 && b.drawings[second.page]?.strokes.count==1,"one undo restores both pages")
            b.travel(redo:true)
            try await settled("redo removal")
            try check(b.drawings[id]?.strokes.count==0 && b.drawings[second.page]?.strokes.count==0,"redo removes both strokes")
            b.travel(redo:false)
            try await settled("undo redo")
            b.travel(redo:false)
            try await settled("undo setup")
            let first=b.sheetInk(id),other=b.sheetInk(second.page)
            note("trace","restored counts "+String(first.drawing.strokes.count)+"/"+String(other.drawing.strokes.count))
            try check(first==original && first.drawing.strokes.count==2,"both original strokes and tags restored")
            try check(other==oldSecond && other.drawing.strokes.isEmpty && other.tags.isEmpty,
                      "second page empty with no stale ink or groups")
        }
        try check(b.recentEdits.count==count,"lasso leaves the original undo history intact")
    }
}
#endif

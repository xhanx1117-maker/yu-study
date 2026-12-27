#if SIM_CHECK
import UIKit
import PencilKit

extension StudyController {
    // A new ticket for each open. Use the real canvas delegate, menu action,
    // bridge and session rows. No page-count-dependent skip in this exercise.
    func proveTwoPageInk() async throws {
        try InkArchive.maskLog("MASK-V1",start:true)
        let b=try await begin()
        guard let paper=b.paper,let first=b.tiles.first(where:{$0.page==1}),
              let second=b.tiles.first(where:{$0.page==2}) else {throw StudyError("two page fixture missing")}
        let oldOptions=b.lasso.options
        b.select(.black)
        try await prepareSeam(b,first,second)
        let seam=(first.frame.maxY+second.frame.minY)/2
        for tile in [first,second] {
            guard let pad=tile.canvas,pad.drawing.strokes.isEmpty else {throw StudyError("expected blank canvas")}
            var drawing=pad.drawing
            let upper=tile.page==1
            let y:CGFloat=upper ? tile.size.height-55:52
            var points=[CGPoint]()
            for i in 0...24 {
                let t=CGFloat(i)/24
                let rise:CGFloat=upper ? -68:54
                points.append(CGPoint(x:425+118*t,y:y+(t-0.5)*rise+3*sin(t*6)))
            }
            tile.canvasViewDidBeginUsingTool(pad)
            drawing.strokes.append(InkCodec.stroke(points,pen:.black,width:1.7))
            pad.drawing=drawing
            tile.canvasViewDidEndUsingTool(pad)
        }
        b.useMode(.lasso)
        b.lasso.options=LassoOptions(rectangle:true)
        try check(b.lasso.start(CGPoint(x:335,y:seam-152)),"start rectangle across seam")
        b.lasso.end(CGPoint(x:635,y:seam+152))
        try check(b.lasso.pages.count==2 && b.lasso.fragment?.drawing.strokes.count==2,"both diagonals selected")
        let original=[b.sheetInk(1),b.sheetInk(2)]
        let history=b.recentEdits.count
        let sequence=b.connection.nextBatchSequence
        try check(original.allSatisfy{$0.drawing.strokes.count==1} && b.encoding[1] != nil && b.encoding[2] != nil,
                  "1+1 before both single writes finish")
        guard let strip=b.stage.subviews.compactMap({$0 as? LassoStrip}).first,!strip.isHidden,
              let button=deleteButton(in:strip),!button.isHidden,button.isEnabled else {throw StudyError("visible lasso.delete required")}
        button.sendActions(for:.touchUpInside)
        try check(b.busy && b.batchPreparation != nil && b.connection.nextBatchSequence==sequence,
                  "menu delete starts preflight without reserving sequence")
        for step in 1...4 {
            if step>1 {b.travel(redo:step==3)}
            let count=step.isMultiple(of:2) ? 1:0
            do {
                try await settleInk(b,sequence+step)
            } catch {
                // Inspect only the two generated diagonals. Even a successful
                // isolated replay must rethrow the original queue failure.
                inspectDiagonalArchives(original,sizes:[first.size,second.size])
                throw error
            }
            try check(b.recentEdits.count==history+1-count && !b.lasso.hasSelection,"one history item at step \(step)")
            for tile in [first,second] {
                let state=b.sheetInk(tile.page)
                try check(state.drawing.strokes.count==count && tile.canvas?.drawing.strokes.count==count &&
                          (count==0 || state==original[tile.page-1]),"canvas \(tile.page) step \(step)")
            }
            try await verifyPair(paper,counts:[count,count],depth:step)
            if step==2 || step==4 {
                try await verifyControlledDiagonals(paper,original,[first.size,second.size],depth:step)
            }
        }
        inspectDiagonalArchives(original,sizes:[first.size,second.size])
        try verifyDiagonalArchives(original,sizes:[first.size,second.size])
        try verifyNibMatrix()
        try await rejectBrokenPair(b,paper)
        b.lasso.options=oldOptions
        b.close()
        try await wait("close restored seam"){self.activeTicket==nil && self.presentedViewController==nil}
        let reopened=try await begin()
        try check(reopened.paper?.scope==paper.scope && reopened.paper?[1].choice==3 && reopened.paper?[2].choice==0,
                  "same attempt and answers after fresh ticket")
        for page in 1...2 {
            let restored=reopened.sheetInk(page).drawing
            let prior=original[page-1].drawing
            try check(restored.strokes.count==1 && abs(restored.bounds.midX-prior.bounds.midX)<1 &&
                      abs(restored.bounds.midY-prior.bounds.midY)<1,"reopened diagonal \(page)")
            try verifyReopenedDiagonal(restored,prior:prior)
        }
        try await verifyPair(paper,counts:[1,1],depth:4)
        var mixedFailure:Error?
        do {try await checkMixedPair(reopened,paper)}
        catch {mixedFailure=error}
        // Finish every isolated probe, even when the live pair was rejected.
        // A rejected pair must never enter ticket replay or the success path.
        try verifyMaskSuite(preserving:mixedFailure)
        let finalBoard=try await verifyNibTickets(reopened,paper,original[0])
        finalBoard.answer(1,3,blue:false,fromPanel:true)
        finalBoard.select(.black)
        finalBoard.paperArea.setZoomScale(finalBoard.fitScale,animated:false)
        finalBoard.scrollViewDidEndZooming(finalBoard.paperArea,with:finalBoard.column,atScale:finalBoard.effectiveScale)
        finalBoard.scrollToPage(1,animated:false)
        finalBoard.close()
        try await wait("close cleared fixture"){self.activeTicket==nil && self.presentedViewController==nil}
        note("trace","PAIR-INK complete: menu 1+1 to 0+0, undo redo undo, reopen, mixed layers, clear")
    }

    private func prepareSeam(_ b:BoardController,_ first:PaperTile,_ second:PaperTile) async throws {
        b.answer(1,3,blue:false,fromPanel:true)
        b.paperArea.setZoomScale(b.fitScale*0.76,animated:false)
        b.scrollViewDidEndZooming(b.paperArea,with:b.column,atScale:b.effectiveScale)
        let seam=(first.frame.maxY+second.frame.minY)/2
        b.offset(CGPoint(x:-b.paperArea.contentInset.left,y:seam*b.effectiveScale-b.paperArea.bounds.height/2),animated:false)
        b.showVisible()
        try await wait("two visible canvases"){first.live && second.live && !b.busy}
        try check(abs(b.effectiveScale/b.fitScale-0.76)<0.005,"seam at 76 percent")
    }

    // XCTest injects direct touches into PKCanvasView. Publish each stage
    // only after both sets of native and persisted strokes have been checked.
    func observePairInput(_ b:BoardController) async throws {
        guard let paper=b.paper,let first=b.tiles.first(where:{$0.page==1}),
              let second=b.tiles.first(where:{$0.page==2}) else {throw StudyError("missing seam")}
        b.lasso.options=LassoOptions(rectangle:true)
        try await prepareSeam(b,first,second)
        let seq=b.connection.nextBatchSequence
        b.paperArea.accessibilityValue="pair-ready"
        for step in 0...2 {
            let count=step==1 ? 0:1
            try await wait("direct pair step \(step)"){
                b.connection.failure != nil || (b.connection.nextBatchSequence==seq+step &&
                    first.canvas?.drawing.strokes.count==count && second.canvas?.drawing.strokes.count==count &&
                    b.sheetInk(1).drawing.strokes.count==count && b.sheetInk(2).drawing.strokes.count==count && !b.penActive)
            }
            try await settleInk(b,seq+step)
            try await verifyPair(paper,counts:[count,count],depth:step)
            b.paperArea.accessibilityValue="pair-saved-\(step)"
        }
    }

    private func deleteButton(in view:UIView)->UIButton? {
        if let b=view as? UIButton,b.accessibilityIdentifier=="lasso.delete" {return b}
        for child in view.subviews {
            if let b=deleteButton(in:child) {return b}
        }
        return nil
    }

    private func settleInk(_ board:BoardController,_ sequence:Int) async throws {
        try await wait("two page preparation or bridge timeout"){
            board.connection.failure != nil ||
                (!board.busy && board.batchPreparation==nil && board.encoding.isEmpty && !board.connection.pending)
        }
        if let failure=board.connection.failure {throw failure}
        try check(board.connection.nextBatchSequence==sequence,"confirmed pair sequence \(sequence)")
    }

    // Only proveTwoPageInk constructs these two 25-point black diagonals.
    // The separate real-touch scenario shares verifyPair but not this test.
    private func verifyControlledDiagonals(_ paper:Paper,_ original:[InkStack],_ sizes:[CGSize],
                                           depth:Int) async throws {
        let scope=String(decoding:try JSONEncoder().encode(paper.scope),as:UTF8.self)
        let json=try await script("""
            const {pencilSaved}=await import(new URL('proof-src/ink-store.js',document.baseURI).href);
            const rows=await pencilSaved(\(scope),'\(paper.hash)');
            return JSON.stringify([1,2].map(page=>{
              const r=rows.find(x=>x.page===page);
              if(r?.parents?.length!==\(depth)||r.strokes?.length!==1||Math.abs(r.strokes[0].width-1.70)>.05||
                 JSON.stringify(r.inkBrush?.rows)!=='[[1,1700,1]]')throw Error('controlled pair ink '+page);
              return r;
            }));
            """)
        let rows=try JSONDecoder().decode([InkPage].self,from:Data(json.utf8))
        guard rows.count==2,original.count==2,sizes.count==2 else {throw StudyError("controlled pair count")}
        for (i,row) in rows.enumerated() {
            let expected=original[i].drawing.strokes
            guard row.page==i+1,row.projection==2,expected.count==1,expected[0].path.count==25,
                  expected[0].ink.inkType == .monoline,row.inkBrush?.rows==[[1,1700,1]],
                  row.strokes.count==1,abs(row.strokes[0].width-1.70)<=0.05 else {
                throw StudyError("controlled diagonal mismatch")
            }
            let saved=try InkCodec.openPage(row,size:sizes[i])
            try InkArchive.verify(expected,saved.drawing.strokes)
        }
        note("ink-readback","controlled DB depth=\(depth) pages=1,2 rows=[[1,1700,1]] width=1.70±0.05")
    }

    private func verifyPair(_ paper:Paper,counts:[Int],depth:Int,tagged:Bool=false) async throws {
        let scope=String(decoding:try JSONEncoder().encode(paper.scope),as:UTF8.self)
        let response=try await script("""
            const {pencilSaved}=await import(new URL('proof-src/ink-store.js',document.baseURI).href);
            const rows=await pencilSaved(\(scope),'\(paper.hash)');
            const answer=rows.find(r=>r.page===0);
            if(answer?.marks?.[1]?.choice!==3||answer?.marks?.[2]?.choice)throw Error('answer changed');
            const expected=\(counts);
            for(const page of [1,2]){
              const row=rows.find(r=>r.page===page), n=expected[page-1];
              if(!row?.revision||row.parents.length!==\(depth)||row.strokes.length!==n||
                 !!row.pencilKit!==!!n||row.projection!==2)throw Error('pair row '+page+' depth '+row?.parents?.length);
              if(!n&&row.inkBrush!==undefined)throw Error('binding on empty page');
              if(n){
                const b=row.inkBrush;
                if(b?.v!==1||!/^[0-9a-f]{64}$/.test(b.sha256)||b.rows?.length!==n||
                   b.rows.some(r=>r.length!==3||r[0]<1||r[0]>3||r[1]<1||r[2]!==1))
                  throw Error('pair brush receipt');
              }
              if(answer.inkBrush!==undefined)throw Error('answer brush');
              const tags=\(tagged)&&page===2?[[0,4,-1],[1,4,1]]:[];
              if(JSON.stringify(row.inkStack||[])!==JSON.stringify(tags))throw Error('pair tags');
              if(tags.length && JSON.stringify(row.inkBrush.rows.map(r=>r[0]))!=='[3,1]')throw Error('mixed brush order');
            }
            return 'ok';
            """)
        try check(response=="ok","pair IndexedDB \(counts) depth \(depth)")
    }

    private func rejectBrokenPair(_ b:BoardController,_ paper:Paper) async throws {
        // A nonempty native stroke with no portable centre-line. It must
        // never be treated as "clear this page", even next to a valid clear.
        var clipped=InkCodec.stroke([CGPoint(x:50,y:80),CGPoint(x:180,y:80)],pen:.black,width:5)
        clipped.mask=UIBezierPath(rect:CGRect(x:70,y:81,width:80,height:1))
        let bad=InkStack(PKDrawing(strokes:[clipped]))
        try check(bad.drawing.strokes.count==1 && InkCodec.lines(bad.drawing,size:b.tiles[0].size).isEmpty,
                  "nonempty unprojectable fixture")
        try await verifySingleFailure(b,bad)
        let versions=b.versions,sequence=b.connection.nextBatchSequence
        let undo=b.recentEdits.count,redo=b.futureEdits.count
        let before=[b.sheetInk(1),b.sheetInk(2)]
        var rejected=false
        try check(b.commitInk([1:InkStack(),2:bad],rejected:{rejected=true}),"start rejected pair")
        try await settleInk(b,sequence)
        try check(rejected && versions==b.versions && b.recentEdits.count==undo && b.futureEdits.count==redo &&
                  [b.sheetInk(1),b.sheetInk(2)]==before,"failed pair preserves both pages and history")
        try await verifyPair(paper,counts:[1,1],depth:4)
    }

    private func checkProtectedCopy(_ b:BoardController) throws {
        let editor=b.lasso
        guard editor.pages.count==2,editor.fragment != nil,b.protectedInkPages.isEmpty else {
            throw StudyError("mixed copy selection missing")
        }
        let revision=editor.revision,clip=UIPasteboard.general.changeCount
        let before=[b.sheetInk(1),b.sheetInk(2)],history=b.recentEdits.count
        let sequence=b.connection.nextBatchSequence
        b.protectedInkPages.insert(1)
        defer {b.protectedInkPages.remove(1)}
        for cut in [false,true] {
            editor.copy(cutting:cut)
            guard editor.hasSelection,editor.revision==revision,UIPasteboard.general.changeCount==clip,
                  b.toast.text?.contains("복사하거나 잘라내지")==true,
                  !b.busy,b.encoding.isEmpty,b.recentEdits.count==history,
                  [b.sheetInk(1),b.sheetInk(2)]==before,b.connection.nextBatchSequence==sequence else {
                throw StudyError("protected selection changed clipboard or ink")
            }
        }
        note("ink-readback","protected mixed copy and cut blocked before clipboard or history change")
    }

    private func checkMixedPair(_ b:BoardController,_ paper:Paper) async throws {
        let seq=b.connection.nextBatchSequence
        let old=b.lasso.options
        defer {b.lasso.options=old}
        guard let top=b.tiles.first(where:{$0.page==1}),let bottom=b.tiles.first(where:{$0.page==2}) else {
            throw StudyError("reopened tiles missing")
        }
        b.useMode(.lasso)
        b.lasso.options=LassoOptions(rectangle:true)
        let seam=(top.frame.maxY+bottom.frame.minY)/2
        let region=CGRect(x:335,y:seam-152,width:300,height:304)
        let selection=CGMutablePath()
        selection.addRect(region)
        b.lasso.pick(selection)
        try checkProtectedCopy(b)
        let origin=CGPoint(x:480,y:seam-52)
        let offset=b.paperArea.contentOffset
        let frames=[top.frame,bottom.frame]
        let prior=b.sheetInk(1).drawing.bounds
        try check(b.lasso.start(origin),"seam move starts")
        b.lasso.end(CGPoint(x:origin.x+12,y:origin.y-4))
        try check(b.busy && b.lasso.hasSelection && b.sheetInk(1).drawing.bounds==prior,"move awaits both pages")
        try await settleInk(b,seq+1)
        try check(b.paperArea.contentOffset==offset && [top.frame,bottom.frame]==frames &&
                  abs(b.sheetInk(1).drawing.bounds.midX-prior.midX-12)<0.5,"only selected ink moves")
        b.travel(redo:false)
        try await settleInk(b,seq+2)
        try await verifyPair(paper,counts:[1,1],depth:6)

        let mark=InkCodec.stroke([CGPoint(x:50,y:135),CGPoint(x:205,y:135)],pen:.yellow,width:12)
        let pen=InkCodec.stroke([CGPoint(x:54,y:130),CGPoint(x:68,y:140)],pen:.black,width:2)
        let tagged=InkStack(PKDrawing(strokes:[mark,pen]),rows:[[0,4,-1],[1,4,1]])
        try check(b.commitInk([1:InkStack(),2:tagged]),"mixed empty and tagged page")
        try await settleInk(b,seq+3)
        try await verifyPair(paper,counts:[0,2],depth:7,tagged:true)
        b.travel(redo:false)
        try await settleInk(b,seq+4)
        try await verifyPair(paper,counts:[1,1],depth:8)
        b.travel(redo:true)
        try await settleInk(b,seq+5)
        try check(b.sheetInk(2).rows==tagged.rows,"redo keeps group and both layers")
        try await verifyPair(paper,counts:[0,2],depth:9,tagged:true)
        b.travel(redo:false)
        try await settleInk(b,seq+6)
        try check(b.commitInk([1:InkStack(),2:InkStack()]),"clear both pages before next exercise")
        try await settleInk(b,seq+7)
        try await verifyPair(paper,counts:[0,0],depth:11)
    }
}
#endif

#if SIM_CHECK
import UIKit
import PencilKit

extension StudyController {
    // Same control points and ink colour, including the ambiguous diameter
    // 2.85. A real pressure brush must never acquire the monoline formula.
    func verifyNibMatrix() throws {
        let size=CGSize(width:1000,height:1400)
        let widths:[CGFloat]=[0.6,1.7,4,6]
        let pigments=[Pen.black.color,Pen.red.color,Pen.sky.color,UIColor(rgb:0x394ac9)]
        var samples=[PKStroke](),expected=[CGFloat]()
        for colour in pigments {
            for width in widths {
                let y=40+samples.count*20
                let line=InkCodec.stroke([CGPoint(x:80,y:y),CGPoint(x:125,y:y+5),CGPoint(x:180,y:y)],
                                         pen:.custom,width:width,ink:PKInk(.monoline,color:colour))
                samples.append(line)
                expected.append(width)
                var control=line
                control.ink=PKInk(.pen,color:colour)
                samples.append(control.lassoCopy(CGAffineTransform(translationX:0,y:20)))
                expected.append(InkCodec.pointSize(width,kind:.monoline))
            }
        }
        let dots=(0...8).map { i -> PKStrokePoint in
            let d=CGFloat(1)+CGFloat(i)*0.35
            return PKStrokePoint(location:CGPoint(x:80+12*i,y:710),timeOffset:Double(i)/120,
                                 size:CGSize(width:d,height:d),opacity:1,force:CGFloat(i)/8,
                                 azimuth:0,altitude:.pi/2)
        }
        let pressure=PKStroke(ink:PKInk(.pen,color:Pen.black.color),
                              path:PKStrokePath(controlPoints:dots,creationDate:Date()),transform:.identity,mask:nil)
        samples.append(pressure)
        expected.append(2.4)
        var scaled=samples[2]
        scaled.transform=CGAffineTransform(a:0,b:1.25,c:-1.25,d:0,tx:550,ty:150)
        samples.append(scaled)
        expected.append(2.125)
        let rows=[[0,2,-1],[samples.count-1,2,1]]
        let source=InkStack(PKDrawing(strokes:samples),rows:rows)
        var current=source
        for generation in 1...2 {
            let record=try InkCodec.storagePage(current,page:1,size:size)
            let drawing=InkCodec.decode(record,size:size)
            let read=drawing.strokes
            let flat=InkCodec.lines(drawing,size:size)
            let nibs=InkNib(read)
            guard read.count==samples.count,flat.count==expected.count,record.strokes.count==expected.count,
                  record.inkStack==rows,nibs.uncertain.isEmpty else {throw StudyError("mixed nib count or layer")}
            try InkArchive.verify(samples,read)
            for i in expected.indices {
                let kind:PKInkingTool.InkType=samples[i].ink.inkType
                guard nibs.kind(read[i],at:i)==kind,
                      abs(record.strokes[i].width-expected[i])<=0.05,abs(flat[i].width-expected[i])<=0.05,
                      flat[i].rgb==samples[i].ink.color.inkComponents?.rgb else {throw StudyError("mixed nib width or colour")}
                let original=PKDrawing(strokes:[samples[i]])
                try verifyReopenedDiagonal(PKDrawing(strokes:[read[i]]),prior:original)
            }
            let variable=read[32].path
            guard variable.count==dots.count else {throw StudyError("pressure sample count")}
            for (p,q) in zip(dots,variable) {
                guard abs(p.force-q.force)<=0.01,abs(p.size.width-q.size.width)<=0.05 else {
                    throw StudyError("pressure changed")
                }
            }
            let values=flat.prefix(8).map{String(format:"%.2f",Double($0.width))}.joined(separator:",")
            note("ink-readback","generation \(generation) paired mono/pen widths=\(values) probes=\(nibs.probes) \(nibs.sample)")
            current=InkStack(drawing,rows:record.inkStack)
        }
        try verifyOldNibRows(samples[2],samples[3],size)
        try verifyNibEdits(size)
    }

    // An older backup may contain a stale width in either direction. It
    // cannot identify the native brush; keep the original PK bytes intact.
    private func verifyOldNibRows(_ mono:PKStroke,_ pressure:PKStroke,_ size:CGSize) throws {
        for (stroke,width,stale) in [(mono,CGFloat(1.7),CGFloat(2.85)),(pressure,CGFloat(2.85),CGFloat(1.7))] {
            let bytes=PKDrawing(strokes:[stroke]).dataRepresentation().base64EncodedString()
            let line=StrokeLine(tool:"black",width:stale,points:[800,400,1800,400])
            let old=InkPage(page:1,strokes:[line],pencilKit:bytes,inkStack:[[0,4,1]])
            let restored=InkCodec.decode(old,size:size)
            let ink=InkStack(restored,rows:old.inkStack)
            let saved=try InkCodec.storagePage(ink,page:1,size:size)
            let support=try InkCodec.recoveryPage(ink,page:1,size:size)
            for row in [saved,support] {
                guard row.inkStack==old.inkStack,row.strokes.count==1,
                      abs(row.strokes[0].width-width)<=0.05 else {throw StudyError("old nib projection drift")}
                try InkArchive.verify([stroke],InkCodec.decode(row,size:size).strokes)
            }
            let portable=InkPage(page:1,strokes:[line],pencilKit:nil)
            let flat=InkCodec.lines(InkCodec.decode(portable,size:size),size:size)
            guard flat.count==1,abs(flat[0].width-stale)<=0.05,old.pencilKit==bytes else {
                throw StudyError("changed a portable-only backup")
            }
        }
        note("ink-readback","legacy mixed-up widths, native support and portable-only controls verified")
    }

    private func verifyNibEdits(_ size:CGSize) throws {
        var line=InkCodec.stroke([CGPoint(x:60,y:80),CGPoint(x:120,y:80),CGPoint(x:180,y:80)],
                                 pen:.red,width:1.7)
        let pieces=UIBezierPath(rect:CGRect(x:40,y:60,width:55,height:40))
        pieces.append(UIBezierPath(rect:CGRect(x:140,y:60,width:55,height:40)))
        line.mask=pieces
        let state=InkStack(PKDrawing(strokes:[line]),rows:[[0,3,-1]])
        let saved=try InkCodec.storagePage(state,page:1,size:size)
        let restored=InkCodec.decode(saved,size:size)
        let flat=InkCodec.lines(restored,size:size)
        guard flat.count==2,flat.allSatisfy({abs($0.width-1.7)<0.05}),
              let copy=restored.strokes.first,let mask=copy.mask,
              mask.contains(CGPoint(x:70,y:80)),!mask.contains(CGPoint(x:120,y:80)),
              mask.contains(CGPoint(x:155,y:80)) else {throw StudyError("partial monoline changed")}
        var page=LassoPage(InkStack(restored,rows:saved.inkStack))
        let area=CGRect(origin:.zero,size:size)
        page.select(CGPath(rect:area,transform:nil),window:InkWindow(page:1,region:area,origin:.zero),
                    options:LassoOptions(),tap:false)
        guard page.apply(.duplicate(CGAffineTransform(translationX:0,y:25))),
              page.apply(.tint(0x394ac9)),page.base.drawing.strokes.count==2 else {throw StudyError("nib copy")}
        let tinted=try InkCodec.storagePage(page.base,page:1,size:size)
        guard tinted.strokes.count==4,tinted.strokes.allSatisfy({abs($0.width-1.7)<0.05}),
              tinted.strokes.last?.rgb==0x394ac9,tinted.inkStack==page.base.rows else {throw StudyError("tint lost the nib")}
        var filled=line,wrong=line
        filled.mask=UIBezierPath(rect:CGRect(x:40,y:60,width:155,height:40))
        wrong.ink=PKInk(.monoline,color:Pen.sky.color)
        do {
            try InkArchive.verify([line],[filled])
            throw StudyError("accepted a filled gap")
        } catch InkArchive.Fault.mask {}
        do {
            try InkArchive.verify([line],[wrong])
            throw StudyError("accepted a changed pigment")
        } catch InkArchive.Fault.geometry {}
        note("ink-readback","partial monoline preserved gap, group, width and tint; rejected filled gap and colour substitution")
    }

    // After the existing depth-11 clear, use the original board, actual
    // bridge and two more fresh tickets. No edits to the previous checks.
    func verifyNibTickets(_ b:BoardController,_ paper:Paper,_ initial:InkStack) async throws ->BoardController {
        let scope=paper.scope,tagged=InkStack(initial.drawing,rows:[[0,8,-1]])
        let scopeJSON=String(decoding:try JSONEncoder().encode(scope),as:UTF8.self)
        @MainActor func persisted(_ n:Int) async throws {
            let text=try await self.script("""
                const {pencilSaved}=await import(new URL('proof-src/ink-store.js',document.baseURI).href);
                const rows=await pencilSaved(\(scopeJSON),'\(paper.hash)');
                const row=rows.find(r=>r.page===1), a=rows.find(r=>r.page===0);
                const widths=row?.strokes?.map(s=>s.width) || [];
                if(!row?.revision||widths.length!==\(n)||a?.marks?.[1]?.choice!==3||a?.marks?.[2]?.choice||
                   rows.find(r=>r.page===2)?.strokes?.length!==0)throw Error('ticket state');
                if(\(n)&&(!row.pencilKit||JSON.stringify(row.inkStack)!=='[[0,8,-1]]'||
                   Math.abs(widths[0]-1.7)>.05||(\(n)===2&&Math.abs(widths[1]-2.85)>.05)))throw Error('ticket width');
                if(!\(n)&&(row.pencilKit||row.inkStack?.length))throw Error('ticket clear');
                return JSON.stringify(widths);
                """)
            self.note("ink-readback","ticket DB widths="+text)
        }
        @MainActor func nextTicket(_ old:BoardController) async throws ->BoardController {
            let ticket=self.activeTicket
            old.select(.black)
            old.scrollToPage(1,animated:false)
            old.close()
            try await self.wait("close nib ticket"){self.activeTicket==nil && self.presentedViewController==nil}
            _=try await self.script("return await window.probeOpen()")
            try await self.wait("present nib ticket"){self.presentedViewController is BoardController}
            guard let board=self.presentedViewController as? BoardController else {throw StudyError("missing nib board")}
            board.skipChoice=true
            try await self.wait("open nib ticket"){board.tiles.first?.imageReady==true && !board.busy}
            guard self.activeTicket != nil,
                  self.activeTicket != ticket,board.paper?.scope==scope,board.paper?[1].choice==3,
                  board.entry == .visible,board.stage.alpha==1,board.block.isHidden else {throw StudyError("nib ticket")}
            return board
        }
        guard b.commitInk([1:tagged]) else {throw StudyError("nib first save")}
        try await b.flush(scope)
        try await persisted(1)
        let resumed=try await nextTicket(b)
        guard let tile=resumed.tiles.first(where:{$0.page==1}),tile.live,
              resumed.sheetInk(1).rows==tagged.rows else {throw StudyError("expected live restored page")}
        try verifyReopenedDiagonal(resumed.sheetInk(1).drawing,prior:initial.drawing)
        let pen=InkCodec.stroke([CGPoint(x:70,y:140),CGPoint(x:190,y:140)],pen:.black,width:2.85,
                                ink:PKInk(.pen,color:Pen.black.color))
        tile.addInk(pen)
        try await resumed.flush(scope)
        try await persisted(2)
        resumed.travel(redo:false)
        try await resumed.flush(scope)
        try await persisted(1)
        resumed.travel(redo:true)
        try await resumed.flush(scope)
        try await persisted(2)
        let lastBoard=try await nextTicket(resumed)
        let reopened=lastBoard.sheetInk(1)
        guard reopened.rows==tagged.rows,reopened.drawing.strokes.count==2 else {throw StudyError("restored nib layers")}
        try verifyReopenedDiagonal(PKDrawing(strokes:[reopened.drawing.strokes[0]]),prior:initial.drawing)
        try InkArchive.verify(initial.drawing.strokes+[pen],reopened.drawing.strokes)
        try await persisted(2)
        guard lastBoard.commitInk([1:InkStack()]) else {throw StudyError("nib clear")}
        try await lastBoard.flush(scope)
        try await persisted(0)
        return lastBoard
    }
}
#endif

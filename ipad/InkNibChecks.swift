#if SIM_CHECK
import UIKit
import PencilKit
import CryptoKit

extension StudyController {
    // Same control points and ink colour, including the ambiguous diameter
    // 2.85. A real pressure brush must never acquire the monoline formula.
    func verifyNibMatrix() throws {
        let size=CGSize(width:1000,height:1400)
        let widths:[CGFloat]=[0.6,1.7,4,6]
        let pigments=[Pen.black.color,Pen.red.color,Pen.sky.color,UIColor(rgb:0x394ac9)]
        try verifyBrushWire()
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
        for generation in 1...3 {
            let record=try InkCodec.storagePage(current,page:1,size:size)
            let bytes=try JSONEncoder().encode(record)
            let row=try JSONDecoder().decode(InkPage.self,from:bytes)
            let reopened=try InkCodec.openPage(row,size:size)
            let drawing=reopened.drawing
            let read=drawing.strokes
            let flat=InkCodec.lines(drawing,size:size)
            guard let fields=row.inkBrush?.rows else {throw StudyError("missing mixed page binding")}
            guard read.count==samples.count,flat.count==expected.count,record.strokes.count==expected.count,
                  record.inkStack==rows,fields.count==samples.count else {throw StudyError("mixed nib count or layer")}
            try InkArchive.verify(samples,read)
            for i in expected.indices {
                let kind:PKInkingTool.InkType=samples[i].ink.inkType
                guard read[i].ink.inkType==kind,fields[i][0]==(kind == .monoline ? 1:2),
                      fields[i][2]==1,abs(CGFloat(fields[i][1])/1000-expected[i])<=0.05,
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
            note("ink-readback","generation \(generation) paired mono/pen widths=\(values) bound=\(fields.count)")
            current=reopened
        }
        try verifyOldNibRows(samples[2],samples[3],size)
        try verifyNibEdits(size)
    }

    private func verifyBrushWire() throws {
        let known=Data([65,66,67])
        let example=[[1,1700,1],[2,2850,1]]
        guard try InkBrush.digest(example,known)=="6343304d4bb298773da44008cf95393d40f6c7b166be2e7280db5769c47b7e62",
              try InkBrush.digest([[1,1700,1]],known)=="94a1e9dc0a103d39512158a60002a6edbf0227fef7002b8716da7a96328d4376",
              try InkBrush.digest([[3,16000,2],[2,2850,0]],known)=="8be42e429cfa19ca3061cd386237e0b4bfe00afa3fadaf2d163c611df639c248"
        else {throw StudyError("brush digest differs across the bridge")}
        let size=CGSize(width:1000,height:1400)
        let s=InkCodec.stroke([CGPoint(x:20,y:90),CGPoint(x:140,y:90)],pen:.black,width:1.7)
        let row=try InkCodec.storagePage(InkStack(PKDrawing(strokes:[s])),page:1,size:size)
        guard let real=row.inkBrush,let encoded=row.pencilKit,let data=Data(base64Encoded:encoded),
              real.rows==[[1,1700,1]] else {throw StudyError("missing native binding")}
        func reject(_ suspect:InkPage) throws {
            if (try? InkCodec.openPage(suspect,size:size)) != nil {throw StudyError("accepted a false binding")}
        }
        let badRows:[[[Int]]]=[[[2,1700,1]],[[1,2850,1]],[[1,1700,2]],[[1,1700,0]],[[1,1700]],[[]]]
        for rows in badRows {
            var changed=row
            changed.inkBrush=InkBrush(v:1,sha256:try InkBrush.digest(rows,data),rows:rows)
            try reject(changed)
        }
        var wrong=row
        wrong.projection=1
        try reject(wrong)
        wrong.projection=2
        wrong.inkBrush=InkBrush(v:2,sha256:real.sha256,rows:real.rows)
        try reject(wrong)
        wrong.inkBrush=InkBrush(v:1,sha256:real.sha256,rows:[[2,2850,1]])
        try reject(wrong)
        var pen=s
        pen.ink=PKInk(.pen,color:s.ink.color)
        let other=PKDrawing(strokes:[pen.lassoCopy(CGAffineTransform(translationX:10,y:0))]).dataRepresentation()
        try reject(InkPage(page:1,strokes:row.strokes,pencilKit:other.base64EncodedString(),inkBrush:real))
        try reject(InkPage(page:1,strokes:row.strokes,pencilKit:nil,inkBrush:real))
        try reject(InkPage(page:0,strokes:row.strokes,pencilKit:encoded,inkBrush:real))
        try reject(InkPage(page:1,strokes:[],pencilKit:"",inkBrush:real))
        try reject(InkPage(page:1,strokes:row.strokes,pencilKit:encoded,inkStack:[[1,1,1]],inkBrush:real))
        note("ink-readback","wire v1 three digests and false binding rejections verified")
    }

    // A naked raw .pen and a stored width do not prove an original tool.
    // Even contradictory old widths must survive without a silent rewrite.
    private func verifyOldNibRows(_ mono:PKStroke,_ pressure:PKStroke,_ size:CGSize) throws {
        for (stroke,stale) in [(mono,CGFloat(2.85)),(pressure,CGFloat(1.70))] {
            let data=PKDrawing(strokes:[stroke]).dataRepresentation()
            let raw=try PKDrawing(data:data)
            let original=InkCodec.lines(raw,size:size)
            guard let initial=original.first,original.count==1 else {throw StudyError("legacy source")}
            let line=StrokeLine(tool:initial.tool,width:stale,points:initial.points,rgb:initial.rgb)
            let old=InkPage(page:1,strokes:[line],pencilKit:data.base64EncodedString(),projection:2,inkStack:[[0,4,1]])
            let restored=try InkCodec.openPage(old,size:size)
            try InkArchive.verify(raw.strokes,restored.drawing.strokes)
            if raw.strokes[0].ink.inkType == .pen {
                guard restored.tags[0]?.legacyWidth != nil else {throw StudyError("guessed old pen")}
                let saved=try InkCodec.storagePage(restored,page:1,size:size)
                let support=try InkCodec.recoveryPage(restored,page:1,size:size)
                for row in [saved,support] {
                    let copy=try InkCodec.openPage(row,size:size)
                    guard row.inkStack==old.inkStack,row.strokes.count==1,
                          row.inkBrush?.rows==[[0,Int((stale*1000).rounded()),1]],
                          row.strokes[0].width==stale,row.strokes[0].points==line.points else {
                        throw StudyError("old width or segments changed")
                    }
                    try InkArchive.verify(raw.strokes,copy.drawing.strokes)
                }
                let region=CGRect(origin:.zero,size:size)
                var selected=LassoPage(restored)
                selected.select(CGPath(rect:region,transform:nil),
                                window:InkWindow(page:1,region:region,origin:.zero),
                                options:LassoOptions(),tap:false)
                guard selected.hasSelection,!selected.apply(.tint(0x394ac9)),selected.base==restored,
                      selected.apply(.duplicate(CGAffineTransform(translationX:0,y:24))) else {
                    throw StudyError("unclassified nib replacement")
                }
                let duplicate=try InkCodec.storagePage(selected.base,page:1,size:size)
                guard duplicate.inkBrush?.rows.count==2,duplicate.inkBrush?.rows.allSatisfy({$0[0]==0})==true,
                      duplicate.strokes.count==2,duplicate.strokes.allSatisfy({$0.width==stale}) else {
                    throw StudyError("lost an unclassified width on copy")
                }
                let mismatch=InkPage(page:1,strokes:[StrokeLine(tool:"black",width:stale,points:[1,2])],
                                     pencilKit:old.pencilKit)
                guard (try? InkCodec.openPage(mismatch,size:size))==nil else {throw StudyError("guessed old mapping")}
            } else {
                guard raw.strokes[0].ink.inkType == .monoline else {throw StudyError("legacy type changed")}
                let saved=try InkCodec.storagePage(restored,page:1,size:size)
                guard saved.inkBrush?.rows==[[1,1700,1]] else {throw StudyError("lost known old type")}
            }
            let portable=InkPage(page:1,strokes:[line],pencilKit:nil)
            let flat=InkCodec.lines(InkCodec.decode(portable,size:size),size:size)
            guard flat.count==1,abs(flat[0].width-stale)<=0.05,
                  old.pencilKit==data.base64EncodedString() else {throw StudyError("changed old backup")}
        }
        note("ink-readback","legacy raw type, opaque width, native support and portable-only controls verified")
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

    // Preserve an actual, already-acknowledged DB row outside the user's
    // pencil namespace. The normal exercise must still clear the live page.
    // An independent digest in the simulator container anchors the first row.
    private var nibReceiptURL:URL {
        FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
            .appendingPathComponent("ink-restart-before.txt")
    }

    private func nibReceipt(_ json:String,original:[PKStroke]?=nil) throws ->String {
        let page=try JSONDecoder().decode(InkPage.self,from:Data(json.utf8))
        guard page.page==1,page.projection==2,page.inkStack==[[0,8,-1]],
              page.inkBrush?.rows==[[1,1700,1],[2,2850,1]],page.strokes.count==2,
              abs(page.strokes[0].width-1.70)<=0.05,abs(page.strokes[1].width-2.85)<=0.05 else {
            throw StudyError("restart nib metadata or width mismatch")
        }
        let size=CGSize(width:1000,height:1414)
        let state=try InkCodec.openPage(page,size:size)
        let strokes=state.drawing.strokes
        guard strokes.count==2,strokes[0].ink.inkType == .monoline,strokes[0].path.count==25,
              strokes[1].ink.inkType == .pen,strokes[1].path.count==2 else {
            throw StudyError("restart brush identity mismatch")
        }
        if let original {try InkArchive.verify(original,strokes)}
        let projected=InkCodec.project(state,size:size)
        guard projected.parts==[1,1],projected.lines.count==2,
              abs(projected.lines[0].width-1.70)<=0.05,abs(projected.lines[1].width-2.85)<=0.05 else {
            throw StudyError("restart projection mismatch")
        }
        // Compare the entire app page, including raw PK, tags and every line
        // point. No raw drawing or identifiers are written to the evidence.
        let encoder=JSONEncoder()
        encoder.outputFormatting = [.sortedKeys,.withoutEscapingSlashes]
        let digest=SHA256.hash(data:try encoder.encode(page))
        return digest.map{String(format:"%02x",Int($0))}.joined()
    }

    private func preserveNibReceipt(_ scopeJSON:String,_ hash:String,original:[PKStroke]) async throws {
        let json=try await script("""
            const {pencilSaved}=await import(new URL('proof-src/ink-store.js',document.baseURI).href);
            const {putMeta,get}=await import(new URL('proof-src/db.js',document.baseURI).href);
            const rows=await pencilSaved(\(scopeJSON),'\(hash)');
            const r=rows.find(x=>x.page===1);
            if(!r?.revision||r.strokes?.length!==2||!r.pencilKit||!r.inkBrush)throw Error('missing live pair');
            const key='sim-only:ink54:paired:v1';
            await putMeta(key,r);
            const live=JSON.stringify(r);
            if(JSON.stringify(await get('meta',key))!==live)throw Error('lost paired receipt');
            return live;
            """)
        let value=try nibReceipt(json,original:original)
        try value.write(to:nibReceiptURL,atomically:true,encoding:.utf8)
        note("ink-readback","restart seed DB mono=1.70 pen=2.85 PK+table+vectors sha256="+value)
    }

    func verifyRestartedNibs() async throws {
        let before=try String(contentsOf:nibReceiptURL,encoding:.utf8)
        let json=try await script("""
            const {get}=await import(new URL('proof-src/db.js',document.baseURI).href);
            const r=await get('meta','sim-only:ink54:paired:v1');
            if(!r?.revision||!r.pencilKit||!r.inkBrush)throw Error('missing restart pair');
            return JSON.stringify(r);
            """)
        let after=try nibReceipt(json)
        guard before==after else {throw StudyError("restart database PK, brush or vectors changed")}
        let marker=nibReceiptURL.deletingLastPathComponent().appendingPathComponent("ink-restart.txt")
        try ("verified DB mono=1.70 pen=2.85 PK+table+vectors sha256="+after)
            .write(to:marker,atomically:true,encoding:.utf8)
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
                if(!\(n)&&(row.pencilKit||row.inkStack?.length||row.inkBrush!==undefined))throw Error('ticket clear');
                if(a.inkBrush!==undefined||rows.find(r=>r.page===2)?.inkBrush!==undefined)throw Error('unexpected brush');
                if(\(n)){
                  const v=row.inkBrush;
                  if(v?.v!==1||!/^[0-9a-f]{64}$/.test(v.sha256)||v.rows.length!==\(n)||
                     v.rows.some(([kind,w,p],i)=>kind!==i+1||p!==1||Math.abs(w-(i?2850:1700))>50))
                    throw Error('ticket binding');
                }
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
        guard let tile=resumed.tiles.first(where:{$0.page==1}),tile.live,resumed.protectedInkPages.isEmpty,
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
        guard lastBoard.protectedInkPages.isEmpty,reopened.rows==tagged.rows,reopened.drawing.strokes.count==2 else {throw StudyError("restored nib layers")}
        try verifyReopenedDiagonal(PKDrawing(strokes:[reopened.drawing.strokes[0]]),prior:initial.drawing)
        try InkArchive.verify(initial.drawing.strokes+[pen],reopened.drawing.strokes)
        try await persisted(2)
        try await preserveNibReceipt(scopeJSON,paper.hash,original:initial.drawing.strokes+[pen])
        guard lastBoard.commitInk([1:InkStack()]) else {throw StudyError("nib clear")}
        try await lastBoard.flush(scope)
        try await persisted(0)
        return lastBoard
    }
}
#endif

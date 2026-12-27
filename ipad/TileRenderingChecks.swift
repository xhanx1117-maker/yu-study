#if SIM_CHECK
import UIKit
import PencilKit

extension StudyController {
    // No web calls, disk state, or edits to the board used by the other checks.
    func tileRenderingProof() async throws {
        guard let window=view.window,window.isKeyWindow,!window.isHidden,window.alpha>0,
              window.windowScene?.activationState == .foregroundActive else {throw StudyError("active tile window")}
        view.layoutIfNeeded()
        let room=view.safeAreaLayoutGuide.layoutFrame
        guard room.width>=270,room.height>=180 else {throw StudyError("tile viewport")}
        let board=BoardController(connection:BoardConnection("tile-proof",self))
        let renderer=PaperRenderer(Data())
        board.renderer=renderer
        board.paper=Paper(scope:"tile-proof",hash:String(repeating:"a",count:64),title:"",subtitle:"",
            bytes:1,sourceCount:2,position:0,startPage:1,focus:0,topic:false,single:false,sizes:[4],
            targets:[],pages:[],frames:[],marks:[:],locked:false,graded:false,minutes:0,manual:[],recordedWrong:0)
        typealias Request=(page:Int,rect:CGRect,job:DispatchWorkItem,finish:(UIImage?)->Void)
        var requests=[Request]()
        renderer.intercept={ page,rect,finish in
            let job=DispatchWorkItem {}
            requests.append((page,rect,job,finish))
            return job
        }
        let clip=PaperRect(x:0.125,y:0.125,w:0.75,h:0.75)
        let size=CGSize(width:800,height:1120)
        let tile=PaperTile(Cut(page:1,frame:clip,crop:clip),size,[])
        let other=PaperTile(Cut(page:2,frame:.whole,crop:.whole),size,[])
        other.frame.origin.y=1500
        defer {
            board.sharpWork?.cancel();board.sharpWork=nil
            board.penActive=false
            renderer.intercept=nil;board.renderer?.intercept=nil
            for request in requests {request.job.cancel()}
            requests.removeAll()
            for page in board.tiles {page.detach();page.removeFromSuperview()}
            board.tiles.removeAll();board.drawings.removeAll()
            board.renderer=nil;board.paper=nil
            board.column.removeFromSuperview()
            board.paperArea.removeFromSuperview()
        }
        board.tiles=[tile,other]
        board.paperArea.frame=CGRect(origin:room.origin,size:CGSize(width:270,height:180))
        board.paperArea.isUserInteractionEnabled=false
        board.paperArea.contentInsetAdjustmentBehavior = .never
        board.column.frame=CGRect(x:0,y:0,width:800,height:2620)
        board.paperArea.contentSize=board.column.bounds.size
        board.paperArea.addSubview(board.column)
        for page in board.tiles {board.column.addSubview(page)}
        view.addSubview(board.paperArea)
        board.paperArea.layoutIfNeeded()
        func visible(_ page:PaperTile,_ pad:PKCanvasView)->Bool {
            let viewport=board.paperArea.convert(board.paperArea.bounds,to:window)
            return window.isKeyWindow && window.windowScene?.activationState == .foregroundActive &&
                !window.isHidden && window.alpha>0 && window.bounds.contains(viewport) &&
                !board.paperArea.isHidden && !board.column.isHidden && board.paperArea.window === window &&
                page.superview === board.column && board.column.superview === board.paperArea &&
                page.window === window && pad.window === window && pad.superview === page &&
                page.canvas === pad && pad.delegate === page && !pad.isHidden && pad.alpha>0 &&
                !page.isHidden && page.alpha>0 && viewport.intersects(page.convert(page.bounds,to:window))
        }
        // All native render observations share one failure budget. Every pass
        // requires a live canvas and an observed transition on the main actor.
        let deadline=CACurrentMediaTime()+4
        @MainActor func observe(_ title:String,_ pad:PKCanvasView,_ done:()->Bool) async throws {
            let expected=pad.drawing
            while true {
                try Task.checkCancellation()
                guard visible(tile,pad),!tile.writing,pad.drawing==expected,CACurrentMediaTime()<deadline
                else {throw StudyError(title)}
                if done() {return}
                await withCheckedContinuation { (next:CheckedContinuation<Void,Never>) in
                    let tick=Timer(timeInterval:1.0/60,repeats:false) { _ in next.resume() }
                    RunLoop.main.add(tick,forMode:.common)
                }
            }
        }
        let ink=PKDrawing(strokes:[InkCodec.stroke([CGPoint(x:128,y:180),CGPoint(x:214,y:180)],pen:.yellow,width:15)])
        board.drawings[1]=ink
        func bitmap(_ color:UIColor)->UIImage {
            let format=UIGraphicsImageRendererFormat()
            format.scale=1
            return UIGraphicsImageRenderer(size:tile.bounds.size,format:format).image { c in
                color.setFill();c.fill(CGRect(x:0,y:0,width:8,height:8))
            }
        }
        let first=bitmap(.blue),second=bitmap(.green)
        board.showVisible()
        guard let old=tile.canvas,let original=requests.last,original.page==1 else {throw StudyError("first tile")}
        try check(visible(tile,old) && other.superview === board.column && other.window === window &&
                  tile.renderProbe.preview?.window === window,"both tiles mounted and first ink in the active window")
        board.paperArea.contentOffset.y=1500
        board.showVisible()
        guard let next=requests.last,next.page==2,let secondPad=other.canvas,visible(other,secondPad)
        else {throw StudyError("visible second tile")}
        try check(original.job.isCancelled && !tile.live && tile.renderProbe.preview==nil &&
                  old.delegate==nil && old.window==nil && old.superview==nil &&
                  other.canvas?.drawing.strokes.isEmpty==true && other.renderProbe.preview==nil,
                  "page switch clears ink and cancels the unloaded page")
        board.paperArea.contentOffset.y=825
        board.showVisible()
        try check(tile.live && tile.renderProbe.preview==nil,"the blank edge enters before the handwriting")
        board.paperArea.contentOffset.y=0
        board.showVisible()
        guard let pad=tile.canvas,pad !== old,let fresh=requests.last,fresh.page==1,
              let preview=tile.renderProbe.preview else {throw StudyError("returning ink")}
        fresh.finish(first)
        original.finish(second);next.finish(second)
        let mark=tile.convert(CGPoint(x:60,y:40),to:board.paperArea)
        try check(board.paperArea.bounds.contains(mark) && !preview.isHidden && preview.alpha>0,
                  "the synthetic stroke lies inside the visible scroll viewport")
        try check(visible(tile,pad) && preview.window === window && preview.superview === tile &&
                  !board.penActive && tile.renderProbe.base === first && !other.imageReady &&
                  tile.renderProbe.preview === preview && preview.frame.contains(CGPoint(x:60,y:40)) &&
                  !preview.isUserInteractionEnabled && preview.backgroundColor == .white,
                  "late callbacks cannot reach the new canvas or replace the cropped ink preview")
        guard let cg=preview.image?.cgImage,
              let sample=CGContext(data:nil,width:32,height:32,bitsPerComponent:8,bytesPerRow:32,
                                   space:CGColorSpaceCreateDeviceGray(),bitmapInfo:0),
              let bytes=sample.data else {throw StudyError("preview bitmap")}
        let frame=CGRect(x:0,y:0,width:32,height:32)
        sample.setFillColor(gray:1,alpha:1);sample.fill(frame);sample.draw(cg,in:frame)
        let pixels=bytes.assumingMemoryBound(to:UInt8.self)
        try check((0..<1024).contains(where:{pixels[$0]<255}),"preview contains visible ink on white")
        withExtendedLifetime(sample){}
        // No delegate substitution or manual completion. Only PencilKit can
        // retire this exact preview while the view and drawing stay unchanged.
        try await observe("PencilKit first visible render",pad) {
            tile.renderProbe.preview==nil && preview.superview==nil && preview.window==nil
        }
        try check(preview.superview==nil && pad.drawing==ink && pad.drawingPolicy == .pencilOnly &&
                  pad.drawingGestureRecognizer.allowedTouchTypes==[NSNumber(value:UITouch.TouchType.pencil.rawValue)],
                  "only the matching canvas retires the preview and Pencil keeps gesture ownership")

        let a=CGRect(x:0,y:0,width:160,height:100)
        let b=a.offsetBy(dx:320,dy:0),c=a.offsetBy(dx:0,dy:380)
        func request(_ visible:CGRect,_ zoom:CGFloat=2) throws ->Request {
            let count=requests.count
            tile.sharpen(renderer,visible:visible,zoom:zoom,displayScale:2)
            guard requests.count==count+1,let job=requests.last,job.page==1,
                  job.rect.contains(visible.offsetBy(dx:tile.region.minX,dy:tile.region.minY))
            else {throw StudyError("detail request")}
            return job
        }
        let start=try request(a)
        let count=requests.count
        // Keep PDF density constant while the requested canvas scale changes.
        tile.sharpen(renderer,visible:a,zoom:2.5,displayScale:1.6)
        try check(pad.zoomScale==2 && tile.renderProbe.preview != nil,
                  "a second resize waits for the covered canvas")
        tile.sharpen(renderer,visible:a,zoom:2,displayScale:2)
        try check(requests.count==count && !start.job.isCancelled && tile.renderProbe.preview != nil &&
                  tile.canvas === pad && !pad.panGestureRecognizer.isEnabled &&
                  pad.pinchGestureRecognizer?.isEnabled != true,"reuse identical detail while the canvas resizes")
        start.finish(first)
        let stale=try request(b)
        tile.sharpen(renderer,visible:a,zoom:2,displayScale:2)
        stale.finish(second)
        try check(stale.job.isCancelled && tile.renderProbe.detail === first && tile.renderProbe.masked,
                  "return to displayed area supersedes the pending patch")
        let earlier=try request(b),later=try request(c)
        later.finish(second);earlier.finish(first)
        let failure=try request(b)
        failure.finish(nil)
        try check(earlier.job.isCancelled && tile.renderProbe.detail === second && tile.renderProbe.masked,
                  "reverse delivery and failure leave the last good detail and cutout together")
        let retry=try request(b)
        tile.apply(PKDrawing())
        try check(tile.renderProbe.preview==nil && pad.drawing.strokes.isEmpty,"erase retires old ink immediately")
        board.memoryPressure()
        retry.finish(first)
        try check(retry.job.isCancelled && tile.renderProbe.detail==nil && !tile.renderProbe.masked &&
                  tile.renderProbe.base === first && tile.canvas === pad,"pressure releases detail and keeps the visible base")
        tile.apply(ink)
        _=try request(a,2.5)
        board.showInk=false;tile.tune()
        try check(tile.renderProbe.preview==nil && pad.isHidden,"hiding ink also hides the zoom preview")
        board.showInk=true;tile.tune()
        _=try request(a,2)
        guard let covered=tile.renderProbe.preview,covered.window === window else {throw StudyError("covered zoom")}
        let previousWork=board.sharpWork
        tile.sharpen(renderer,visible:a,zoom:2.5,displayScale:1.6)
        // Hold the board's input gate. The real delegate must both remove the
        // cover and enqueue the deferred resize before we can release the gate.
        board.penDidBegin(tile.page)
        try await observe("PencilKit finished the covered zoom",pad) {
            tile.renderProbe.preview==nil && covered.superview==nil && board.sharpWork != nil &&
                board.sharpWork !== previousWork
        }
        try check(covered.window==nil && board.sharpWork?.isCancelled==false,
                  "PencilKit retired the zoom preview and queued a fresh resize")
        board.sharpenVisible()
        try check(board.penActive && tile.renderProbe.preview==nil && pad.zoomScale==2,
                  "first stroke takes precedence over a queued resize")
        try check(old.delegate==nil && pad.delegate === tile && board.penActive,
                  "the old canvas has no route to end the current pen contact")
        board.penDidEnd()
        try await observe("last scale resumes and PencilKit finishes at pen lift",pad) {
            pad.zoomScale==1 && tile.renderProbe.preview==nil
        }
        try check(!board.penActive && pad.delegate === tile,"visible canvas completed after the pen gate reopened")
        try check(pad.drawing.strokes.count==1 && board.drawings[1]==ink && board.recentEdits.isEmpty &&
                  !board.connection.pending,"rendering never saves or creates undo entries")
        let obsolete=try request(b,3)
        let replacement=PaperRenderer(Data())
        replacement.intercept=renderer.intercept
        board.renderer=replacement
        obsolete.finish(second)
        try check(tile.renderProbe.detail==nil,"a different document rejects the old renderer")
        tile.detach()
        tile.attach(board,renderer:replacement,drawing:PKDrawing(),scale:1)
        tile.viewportChanged(a,zoom:1)
        try check(tile.renderProbe.base==nil && tile.renderProbe.preview==nil &&
                  tile.canvas?.drawing.strokes.isEmpty==true,"no pixels or handwriting cross the document boundary")
    }
}
#endif

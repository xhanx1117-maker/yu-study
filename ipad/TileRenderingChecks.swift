#if SIM_CHECK
import UIKit
import PencilKit

// Give UIKit a display cycle between observations. The deadline can fail a
// suspended display link but cannot produce a frame or a PencilKit completion.
@MainActor private final class TileFrames:NSObject {
    let start=CACurrentMediaTime()
    private(set) var count=0
    var resumed=false
    private var link:CADisplayLink?
    private var waiter:CheckedContinuation<Void,Never>?
    var elapsed:Double {CACurrentMediaTime()-start}
    private var phase=0,origin=0.0
    var phaseTime:Double {elapsed-origin}
    var inTime:Bool {link != nil && phaseTime<4 && elapsed<12}
    override init() {
        super.init()
        let link=CADisplayLink(target:self,selector:#selector(frame(_:)))
        self.link=link
        link.add(to:.main,forMode:.common)
        arm()
    }
    // Three fixed groups, no reset inside an observation or on a retry.
    private func arm() {
        let current=phase
        DispatchQueue.main.asyncAfter(deadline:.now()+4) { [weak self] in
            guard let self,self.phase==current else {return}
            self.stop()
        }
    }
    func advance() throws {
        guard inTime,phase<2 else {throw StudyError("tile phase deadline")}
        phase+=1;origin=elapsed
        arm()
    }
    @objc private func frame(_ sender:CADisplayLink) {
        count+=1
        let next=waiter;waiter=nil
        next?.resume()
    }
    func next() async throws {
        try Task.checkCancellation()
        let previous=count
        guard inTime else {throw StudyError("tile frame deadline")}
        await withCheckedContinuation { (next:CheckedContinuation<Void,Never>) in waiter=next }
        try Task.checkCancellation()
        guard count>previous,inTime else {throw StudyError("tile display link stopped or expired")}
    }
    func stop() {
        link?.invalidate();link=nil
        let next=waiter;waiter=nil
        next?.resume()
    }
}

// The actual scroll viewport contains a blue registration square at (0,0)
// and one yellow stroke from x=28 to 114 at y=40, then 20 and finally 60.
// Compare actual viewports. Never substitute the drawing's export bitmap.
@MainActor private struct TileSample {
    let image:UIImage
    let captured:Bool
    var blue=0,white=0,spill=0,columns=0,left=0,middle=0,right=0,depth=0
    private var mask=[Bool](repeating:false,count:144*80)
    private var pigment=0,missing=0,residue=0
    private var firstRow=80,lastRow = -1
    private var registration=[Int](),edge=0,background=0
    private var tones=[Int]()
    private var profile=[Int](repeating:0,count:20)
    private let center:Int
    init(_ area:UIScrollView,canvas:PKCanvasView?=nil,center:Int=40) {
        self.center=center
        let format=UIGraphicsImageRendererFormat()
        format.scale=1;format.opaque=canvas==nil;format.preferredRange = .standard
        var drew=false
        let rect=CGRect(x:0,y:0,width:144,height:80)
        let raw=UIGraphicsImageRenderer(size:rect.size,format:format).image { c in
            if let canvas {
                let box=canvas.convert(canvas.bounds,to:area)
                drew=canvas.drawHierarchy(in:box.offsetBy(dx:-area.bounds.minX,dy:-area.bounds.minY),afterScreenUpdates:true)
            } else {
                UIColor.magenta.setFill();c.fill(rect)
                drew=area.drawHierarchy(in:CGRect(origin:.zero,size:area.bounds.size),afterScreenUpdates:true)
            }
        }
        // A canvas-only diagnostic has transparent paper. Composite its real
        // alpha separately so the hierarchy snapshot cannot clear the white.
        let shot:UIImage
        if canvas != nil {
            format.opaque=true
            shot=UIGraphicsImageRenderer(size:rect.size,format:format).image { c in
                UIColor.white.setFill();c.fill(rect);raw.draw(at:.zero)
            }
        } else {shot=raw}
        image=shot;captured=drew
        guard let cg=shot.cgImage,
              let ctx=CGContext(data:nil,width:144,height:80,bitsPerComponent:8,bytesPerRow:576,
                                space:CGColorSpaceCreateDeviceRGB(),
                                bitmapInfo:CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue),
              let data=ctx.data else {return}
        ctx.draw(cg,in:rect)
        let pixels=data.assumingMemoryBound(to:UInt8.self)
        // The canvas alone has no blue origin. Preserve the CGImage row
        // order there, and keep the viewport registration check independent.
        let topFirst=canvas != nil || (pixels[0]<90 && pixels[1]<130 && pixels[2]>180)
        registration.append(topFirst ? 1:0)
        for x in 0..<144 {
            var hits=0
            for y in 0..<80 {
                let i=((topFirst ? y:79-y)*144+x)*4
                let r=Int(pixels[i]),g=Int(pixels[i+1]),b=Int(pixels[i+2])
                let row=y-center+40
                if row==40 && (x==34 || x==70 || x==107) {tones.append(r-b)}
                if (30..<112).contains(x) && (30..<50).contains(row) {profile[row-30]+=r-b}
                // Distance from each pixel centre to the 15 pt round stroke
                // in half-points. Allow 1.5 pt at the antialiased boundary.
                let dx=max(0,56-(2*x+1),2*x+1-228),dy=2*row+1-80
                let distance=dx*dx+dy*dy
                let yellow=r>170 && g>130 && r-b>18 && g-b>10
                if yellow {
                    firstRow=min(firstRow,y);lastRow=max(lastRow,y)
                    if (0..<80).contains(row) {mask[row*144+x]=true}
                    pigment+=1
                    if distance>18*18 {spill+=1}
                } else if distance<=12*12 {missing+=1}
                // The blue 8x8 PDF control is filtered against white. Verify
                // the complete RGB footprint against the pre-erase composite,
                // including the adjoining row and column. No count allowance.
                if x<=8 && y<=8 {
                    registration.append((r<<16) | (g<<8) | b)
                    if x<8 && y<8 && b==255 && r==g && r<90 {blue+=1;continue}
                    if (x==8 || y==8) && b==255 && r==g && (179...233).contains(r) {edge+=1;continue}
                }
                if min(r,g,b)<255 {
                    residue+=1
                    if distance>18*18 {background+=1}
                }
                // Preserve the original white control area. The opposite
                // corner is still checked for residue and background above.
                if (x<16 || x>=128 || row<26 || row>=54) && !(x<8 && y>=72) {
                    if r>=245 && g>=245 && b>=245 {white+=1}
                }
                if (30..<112).contains(x) && (37..<43).contains(row) {
                    if yellow {hits+=1}
                    depth+=r-b
                }
            }
            if hits>=4 {
                columns+=1
                if (30..<40).contains(x) {left+=1}
                if (66..<76).contains(x) {middle+=1}
                if (102..<112).contains(x) {right+=1}
            }
        }
        depth/=82*6
        for i in profile.indices {profile[i]/=82}
        withExtendedLifetime(ctx){}
    }
    var registered:Bool {captured && blue==64 && white>=8100 && background==0}
    var covered:Bool {registered && spill==0 && missing<=12 && columns>=78 && min(left,middle,right)>=9}
    func erased(from before:TileSample)->Bool {
        registered && before.covered && registration==before.registration &&
            pigment==0 && residue==0 && spill==0 && columns==0 && abs(depth)<=2
    }
    func difference(_ other:TileSample)->Int {
        var changed=0
        for i in mask.indices where mask[i] != other.mask[i] {changed+=1}
        return changed
    }
    func matches(_ other:TileSample)->Bool {
        covered && other.covered && registration==other.registration &&
            difference(other)*100<=14*max(pigment,other.pigment)
            && abs(depth-other.depth)<=max(16,other.depth/3)
    }
    func sameStroke(as other:TileSample)->Bool {
        guard matches(other),tones.count==3,other.tones.count==3 else {return false}
        // A softened boundary can keep the same binary mask. Check the
        // density across both edges and the ink interior, row by row.
        guard profile.indices.allSatisfy({abs(profile[$0]-other.profile[$0])<=16}) else {return false}
        return tones.indices.allSatisfy {tones[$0]>18 && abs(tones[$0]-other.tones[$0])<=16}
    }
    var description:String {
        let rows=lastRow<0 ? "none":"\(firstRow)...\(lastRow)"
        return "capture=\(captured) blue=\(blue) white=\(white) spill=\(spill) columns=\(columns) L/M/R=\(left)/\(middle)/\(right) depth=\(depth) pigment=\(pigment) missing=\(missing) residue=\(residue) edge=\(edge) background=\(background) tones=\(tones) y=\(center) observedRows=\(rows) profile=\(profile)"
    }
}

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
        // The selected answer and its grade are visible outside the ink crop.
        let choice=OptionAnchor(n:1,choice:1,page:1,x:0.42,y:0.25,w:0.022,h:0.015)
        board.paper=Paper(scope:"tile-proof",hash:String(repeating:"a",count:64),title:"",subtitle:"",
            bytes:1,sourceCount:2,position:0,startPage:1,focus:0,topic:false,single:false,sizes:[4],
            targets:[choice],pages:[],frames:[],marks:["1":Pick(choice:1)],locked:false,graded:false,minutes:0,manual:[],recordedWrong:0)
        typealias Request=(page:Int,rect:CGRect,job:DispatchWorkItem,finish:(UIImage?)->Void)
        var requests=[Request]()
        renderer.intercept={ page,rect,finish in
            let job=DispatchWorkItem {}
            requests.append((page,rect,job,finish))
            return job
        }
        let clip=PaperRect(x:0.125,y:0.125,w:0.75,h:0.75)
        let size=CGSize(width:800,height:1120)
        let tile=PaperTile(Cut(page:1,frame:clip,crop:clip),size,[choice])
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
        let frames=TileFrames()
        var stage="mount",finished=false,markerY=40
        var stepStart=0.0
        func beginStep(_ name:String) {
            stage=name
            stepStart=frames.elapsed
        }
        let folder=FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0]
        func report(_ message:String) {
            note("tile-render","\(Int(frames.elapsed*1000))ms frame=\(frames.count) \(stage) phaseMs=\(Int(frames.phaseTime*1000)) stepMs=\(Int((frames.elapsed-stepStart)*1000)) \(message)")
        }
        func save(_ sample:TileSample,_ name:String) {
            report(name+" "+sample.description)
            do {try sample.image.pngData()?.write(to:folder.appendingPathComponent("tile-"+name+".png"))}
            catch {report("png write failed")}
        }
        // Continue gathering independent evidence only after a real reply
        // and a stable native state. A rejected image always fails this proof.
        var rejected=[String]()
        func rejectImage(_ sample:TileSample) {
            rejected.append(stage)
            save(sample,stage+"-rejected")
            if let pad=tile.canvas {save(TileSample(board.paperArea,canvas:pad,center:markerY),stage+"-rejected-canvas")}
            report("FAIL image, remaining phase budget \(max(0,4000-Int(frames.phaseTime*1000)))ms")
        }
        func status(_ pad:PKCanvasView)->String {
            let viewport=board.paperArea.convert(board.paperArea.bounds,to:window)
            let windowState="main=\(Thread.isMainThread) key=\(window.isKeyWindow) foreground=\(window.windowScene?.activationState == .foregroundActive) viewport=\(viewport) visible=\(visible(tile,pad))"
            let canvasState="current=\(tile.canvas === pad) attached=\(pad.window === window) delegate=\(pad.delegate === tile) hidden=\(pad.isHidden) writing=\(tile.writing) strokes=\(pad.drawing.strokes.count) scale=\(pad.zoomScale)"
            return windowState+" "+canvasState+" cover=\(tile.coverNumber) present=\(tile.renderProbe.preview != nil) completed=\(tile.completedCover) expired=\(tile.renderExpirations) calls=\(tile.renderCalls)"
        }
        var events=[String]()
        tile.renderLog={ message in
            if events.count<96 {events.append("\(Int(frames.elapsed*1000))ms frame=\(frames.count) \(stage) "+message)}
        }
        defer {
            frames.stop()
            tile.renderLog=nil
            note("tile-render","events\n"+events.joined(separator:"\n"))
            if !finished {
                if let pad=tile.canvas {
                    report("FAIL "+status(pad))
                    save(TileSample(board.paperArea,canvas:pad,center:markerY),"failed-canvas")
                }
                save(TileSample(board.paperArea,center:markerY),"failed-viewport")
            }
        }
        // Retiring a preview, hitting the failure ceiling or seeing ink on a
        // different attachment cannot stand in for an actual delegate reply.
        @discardableResult
        @MainActor func observe(_ title:String,_ pad:PKCanvasView,_ number:Int,_ zoom:CGFloat,
                                _ before:TileSample,priorFailures:Int=0,continuous:Bool=false,
                                _ done:()->Bool) async throws ->TileSample {
            report("waiting \(title) wanted=\(number) "+status(pad))
            let expected=pad.drawing
            var firstMiss:Int?
            var seen=tile.renderCalls,coveredFrames=0
            while true {
                try await frames.next()
                if seen != tile.renderCalls {seen=tile.renderCalls;report(status(pad))}
                guard visible(tile,pad) else {throw StudyError(title+" visibility")}
                guard !tile.writing else {throw StudyError(title+" active stroke")}
                guard !expected.strokes.isEmpty,pad.drawing==expected else {throw StudyError(title+" drawing changed")}
                guard tile.renderExpirations==priorFailures else {throw StudyError(title+" cover expired without completion")}
                guard tile.coverNumber<=number else {throw StudyError(title+" cover replaced")}
                guard tile.completedCover==number,tile.coverNumber==number,pad.zoomScale==zoom,done() else {
                    if continuous {
                        guard let patch=tile.renderProbe.preview,tile.protectsReplacement(patch) else {
                            throw StudyError(title+" unguarded replacement")
                        }
                        let frame=TileSample(board.paperArea,center:markerY)
                        coveredFrames+=1
                        if !frame.sameStroke(as:before) {rejectImage(frame);throw StudyError(title+" covered frame")}
                    }
                    continue
                }
                // The replacement must be correct on the first exposed frame.
                // Initial mount and zoom retain their original catch-up checks.
                if continuous {report("additional covered frames=\(coveredFrames)")}
                if firstMiss==nil || frames.count-(firstMiss ?? 0)>=3 {
                    let live=TileSample(board.paperArea,center:markerY)
                    guard visible(tile,pad),pad.drawing==expected,done(),frames.inTime else {throw StudyError(title+" unstable capture")}
                    if firstMiss==nil {report("first live changed=\(live.difference(before)) "+live.description)}
                    if continuous && !live.sameStroke(as:before) {
                        rejectImage(live);throw StudyError(title+" first exposed frame")
                    }
                    if live.matches(before) {
                        save(live,stage+"-live")
                        return live
                    }
                    if firstMiss != nil {rejectImage(live);return live}
                    firstMiss=frames.count
                }
            }
        }
        func marker(_ y:CGFloat)->PKDrawing {
            PKDrawing(strokes:[InkCodec.stroke([CGPoint(x:128,y:y+140),CGPoint(x:214,y:y+140)],pen:.yellow,width:15)])
        }
        let ink=marker(40),changed=marker(20)
        board.drawings[1]=ink
        func bitmap(_ color:UIColor)->UIImage {
            let format=UIGraphicsImageRendererFormat()
            format.scale=1
            return UIGraphicsImageRenderer(size:tile.bounds.size,format:format).image { c in
                color.setFill();c.fill(CGRect(x:0,y:0,width:8,height:8))
            }
        }
        let first=bitmap(.blue),second=bitmap(.green)
        try await frames.next()
        board.showVisible()
        guard let old=tile.canvas,let original=requests.last,original.page==1 else {throw StudyError("first tile")}
        guard tile.renderProbe.marked,!tile.renderProbe.graded else {throw StudyError("initial selected answer")}
        try check(visible(tile,old) && other.superview === board.column && other.window === window &&
                  tile.renderProbe.preview?.window === window,"both tiles mounted and first ink in the active window")
        report("first attachment "+status(old))
        try await frames.next()
        board.paperArea.contentOffset.y=1500
        board.showVisible()
        guard let next=requests.last,next.page==2,let secondPad=other.canvas,visible(other,secondPad)
        else {throw StudyError("visible second tile")}
        try check(original.job.isCancelled && !tile.live && tile.renderProbe.preview==nil &&
                  old.delegate==nil && old.window==nil && old.superview==nil &&
                  other.canvas?.drawing.strokes.isEmpty==true && other.renderProbe.preview==nil,
                  "page switch clears ink and cancels the unloaded page")
        try await frames.next()
        beginStep("first")
        board.paper?.graded=true
        board.paper?.marks["1"]=Pick(choice:1,keys:[1])
        board.paperArea.contentOffset.y=825
        board.showVisible()
        try check(tile.live && tile.renderProbe.preview==nil,"the blank edge enters before the handwriting")
        board.paperArea.contentOffset.y=0
        board.showVisible()
        guard let pad=tile.canvas,pad !== old,let fresh=requests.last,fresh.page==1,
              let preview=tile.renderProbe.preview else {throw StudyError("returning ink")}
        guard tile.renderProbe.marked,tile.renderProbe.graded else {throw StudyError("answer and correction missing at re-entry")}
        guard tile.responds(to:#selector(PKCanvasViewDelegate.canvasViewDidFinishRendering(_:))) else {
            throw StudyError("PencilKit render delegate selector")
        }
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
        let firstNumber=tile.coverNumber
        let initial=TileSample(board.paperArea)
        save(initial,"first-covered")
        guard initial.registered else {throw StudyError("first preview capture or registration failed")}
        guard initial.covered,tile.renderProbe.preview === preview else {throw StudyError("first preview viewport coverage")}
        // No delegate substitution or manual completion. Only PencilKit can
        // retire this exact preview while the view and drawing stay unchanged.
        try await observe("PencilKit first visible render",pad,firstNumber,1,initial) {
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
        // A genuinely new drawing still has to exercise the covered resize.
        tile.apply(changed)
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
        beginStep("erase")
        let eraseCalls=tile.renderCalls
        tile.apply(PKDrawing())
        try check(tile.renderProbe.preview==nil && pad.drawing.strokes.isEmpty,"erase retires old ink immediately")
        board.memoryPressure()
        retry.finish(first)
        try check(retry.job.isCancelled && tile.renderProbe.detail==nil && !tile.renderProbe.masked &&
                  tile.renderProbe.base === first && tile.canvas === pad,"pressure releases detail and keeps the visible base")
        report("waiting for erase "+status(pad))
        var eraseMiss:Int?
        while true {
            try await frames.next()
            guard visible(tile,pad),!tile.writing,pad.drawing.strokes.isEmpty,
                  tile.renderProbe.preview==nil,tile.renderExpirations==0 else {throw StudyError("unstable erase")}
            guard tile.renderCalls>eraseCalls else {continue}
            if let eraseMiss,frames.count-eraseMiss<3 {continue}
            let blank=TileSample(board.paperArea)
            guard frames.inTime else {throw StudyError("erase capture deadline")}
            if blank.erased(from:initial) {save(blank,"erased");break}
            if eraseMiss != nil {rejectImage(blank);break}
            report("first erase miss "+blank.description)
            eraseMiss=frames.count
        }
        try frames.advance()
        beginStep("zoom")
        report("begin zoom and pen handoff")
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
        let zoomNumber=tile.coverNumber
        let zoomed=TileSample(board.paperArea)
        save(zoomed,"zoom-covered")
        guard zoomed.registered else {throw StudyError("zoom preview capture or registration failed")}
        guard zoomed.matches(initial),tile.renderProbe.preview === covered else {throw StudyError("zoom preview viewport coverage")}
        let zoomLive=try await observe("PencilKit finished the covered zoom",pad,zoomNumber,2,zoomed) {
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
        // Only a previously witnessed live drawing can skip the cover.
        // Verify the actual resolution, page geometry and two exposed frames.
        @MainActor func scaled(_ prior:TileSample,to goal:CGFloat,expected:PKDrawing,
                               cover:Int,accepted:Int,failures:Int) async throws {
            @MainActor func intact()->Bool {
                visible(tile,pad) && !board.penActive && !tile.writing && pad.drawing==expected &&
                    tile.renderProbe.preview==nil && tile.coverNumber==cover && tile.completedCover==accepted &&
                    tile.renderExpirations==failures && !board.connection.pending && board.recentEdits.isEmpty &&
                    board.drawings[1]==ink && pad.drawingPolicy == .pencilOnly &&
                    pad.drawingGestureRecognizer.allowedTouchTypes==[NSNumber(value:UITouch.TouchType.pencil.rawValue)] &&
                    !pad.panGestureRecognizer.isEnabled && pad.pinchGestureRecognizer?.isEnabled != true
            }
            report("waiting for live scale \(goal) "+status(pad))
            var last=prior
            var i=0
            while i<2 {
                try await frames.next()
                guard intact() else {throw StudyError("unexpected covered or edited resize "+stage)}
                if i==0 && pad.zoomScale != goal {continue}
                // 1/3 can round through Float on the layer boundary. Accept
                // only the two representations, with no shear or translation.
                let t=pad.transform,inverse=1/goal
                guard pad.zoomScale==goal,pad.minimumZoomScale==goal,pad.maximumZoomScale==goal,
                      t.a==t.d,(t.a==inverse || t.a==CGFloat(Float(inverse))),
                      t.b==0,t.c==0,t.tx==0,t.ty==0,
                      pad.bounds.size==CGSize(width:size.width*goal,height:size.height*goal),
                      pad.contentOffset == .zero else {
                    throw StudyError("unstable resized canvas "+stage)
                }
                i+=1
                let now=TileSample(board.paperArea,center:markerY)
                guard frames.inTime,intact(),pad.zoomScale==goal else {throw StudyError("resize capture "+stage)}
                report("uncovered \(i) changed=\(now.difference(prior)) "+status(pad))
                save(now,stage+"-live-\(i)")
                if !now.sameStroke(as:prior) || !now.sameStroke(as:last) || !now.sameStroke(as:initial) {
                    rejectImage(now)
                }
                last=now
            }
        }
        beginStep("lift")
        report("waiting last scale resumes and PencilKit finishes at pen lift (live frame proof)")
        let expectedInk=pad.drawing
        board.penDidEnd()
        try await scaled(zoomLive,to:1,expected:expectedInk,cover:zoomNumber,accepted:zoomNumber,failures:0)
        try check(!board.penActive && pad.delegate === tile,"visible canvas completed after the pen gate reopened")
        try check(pad.drawing.strokes.count==1 && board.drawings[1]==ink && board.recentEdits.isEmpty &&
                  !board.connection.pending,"rendering never saves or creates undo entries")
        beginStep("rezoom")
        let sharp=try request(a,3)
        guard tile.hasDetailRequest(sharp.job,scale:6.6) else {throw StudyError("missing high density PDF request")}
        try await scaled(zoomLive,to:3,expected:expectedInk,cover:zoomNumber,accepted:zoomNumber,failures:0)
        beginStep("return")
        board.sharpenVisible()
        guard sharp.job.isCancelled else {throw StudyError("unneeded high density request retained")}
        try await scaled(zoomLive,to:1,expected:expectedInk,cover:zoomNumber,accepted:zoomNumber,failures:0)
        try frames.advance()
        // Negative case, separate from the completed render and live resizes.
        // Exercise only the failure closure before UIKit has a turn to render.
        // It must unblock the queued resize without recording a completion.
        beginStep("expiry")
        markerY=20
        tile.apply(changed)
        _=try request(a)
        guard let lost=tile.renderProbe.preview,let expire=tile.expiryProbe else {throw StudyError("expiry fixture")}
        let previous=tile.completedCover,work=board.sharpWork
        tile.sharpen(renderer,visible:a,zoom:2.5,displayScale:1.6)
        expire()
        guard tile.renderExpirations==1,tile.completedCover==previous,previous<tile.coverNumber,
              lost.superview==nil,tile.renderProbe.preview==nil,board.sharpWork !== work,
              board.sharpWork?.isCancelled==false else {throw StudyError("missing completion left a stuck cover or claimed success")}
        report("injected expiry without completion "+status(pad))
        // No manual resize between these two checks. A no-op work item
        // still notifies its observer but leaves this canvas at 2x.
        guard let queued=board.sharpWork,pad.zoomScale==2,board.effectiveScale==1,
              visible(tile,pad),!frames.resumed else {throw StudyError("missing queued resume")}
        let waitingInk=pad.drawing,expiredCover=tile.coverNumber,priorCalls=tile.renderCalls
        beginStep("queued")
        report("before scheduled work "+status(pad))
        queued.notify(queue:.main,execute:DispatchWorkItem { [weak frames] in frames?.resumed=true })
        while !frames.resumed {try await frames.next()}
        report("after scheduled work "+status(pad))
        guard board.sharpWork === queued,!queued.isCancelled,board.effectiveScale==1,
              pad.zoomScale==1,visible(tile,pad),pad.drawing==waitingInk,
              tile.renderExpirations==1 else {throw StudyError("scheduled work did not restore 1x")}
        // A real drawing reply may precede the scheduled resize. If that
        // resize created another cover it needs its own native approval.
        let resumedCover=tile.coverNumber
        guard resumedCover==expiredCover || resumedCover==expiredCover+1 else {throw StudyError("unexpected queued cover")}
        let resumedApproval=resumedCover==expiredCover ? previous:resumedCover
        while tile.renderCalls==priorCalls || tile.renderProbe.preview != nil {
            guard tile.renderExpirations==1,visible(tile,pad),pad.zoomScale==1,pad.drawing==waitingInk else {
                throw StudyError("queued rendering failed")
            }
            try await frames.next()
        }
        try await scaled(initial,to:1,expected:waitingInk,cover:resumedCover,accepted:resumedApproval,failures:1)
        beginStep("fresh")
        // The queued 2x -> 1x transition has already passed independently.
        _=try request(a,2)
        guard pad.zoomScale==2,tile.renderProbe.preview==nil else {throw StudyError("fresh drawing fixture")}
        // Supply genuinely different content. The old y=20 and y=40 ink must
        // be gone. Only an actual completion for the fresh cover can proceed.
        markerY=60
        let calls=tile.renderCalls
        tile.apply(marker(60))
        let freshInk=pad.drawing
        _=try request(a,1)
        guard let recovery=tile.renderProbe.preview,recovery !== lost else {throw StudyError("resize after expiry")}
        expire()
        guard tile.renderProbe.preview === recovery,tile.renderExpirations==1 else {throw StudyError("late expiry cleared current ink")}
        let freshCover=tile.coverNumber
        let restoredImage=TileSample(board.paperArea,center:markerY)
        save(restoredImage,"fresh-covered")
        report("replacement rect=\(recovery.frame) "+status(pad))
        guard restoredImage.sameStroke(as:initial),freshInk != expectedInk,freshInk != waitingInk,
              tile.renderProbe.preview === recovery,tile.protectsReplacement(recovery),
              recovery.frame.contains(CGRect(x:20,y:12,width:102,height:56)) else {
            throw StudyError("fresh recovery coverage")
        }
        let recovered=try await observe("PencilKit recovered after cover expiry",pad,freshCover,1,restoredImage,
                                        priorFailures:1,continuous:true) {
            tile.renderCalls>calls && recovery.superview==nil && tile.renderProbe.preview==nil && !board.connection.pending &&
                board.recentEdits.isEmpty && board.drawings[1]==ink && !tile.replacementPending
        }
        beginStep("resume")
        guard !queued.isCancelled else {throw StudyError("queued resume cancelled")}
        try await scaled(recovered,to:1,expected:freshInk,cover:freshCover,accepted:freshCover,failures:1)
        beginStep("recovery")
        let precise=try request(a,3)
        expire()
        guard tile.hasDetailRequest(precise.job,scale:6.6) else {throw StudyError("stale expiry cancelled detail")}
        try await scaled(recovered,to:3,expected:freshInk,cover:freshCover,accepted:freshCover,failures:1)
        beginStep("restore")
        board.sharpenVisible()
        try await scaled(recovered,to:1,expected:freshInk,cover:freshCover,accepted:freshCover,failures:1)
        beginStep("replacement")
        let obsolete=try request(b,3)
        let replacement=PaperRenderer(Data())
        replacement.intercept=renderer.intercept
        board.renderer=replacement
        obsolete.finish(second)
        try check(tile.renderProbe.detail==nil,"a different document rejects the old renderer")
        tile.detach()
        tile.attach(board,renderer:replacement,drawing:PKDrawing(),scale:1)
        tile.viewportChanged(a,zoom:1)
        try check(tile.renderProbe.base==nil && tile.renderProbe.preview==nil && !tile.replacementPending &&
                  tile.canvas?.drawing.strokes.isEmpty==true,"no pixels or handwriting cross the document boundary")
        guard frames.inTime else {throw StudyError("tile proof deadline")}
        guard rejected.isEmpty else {throw StudyError("tile image failure "+rejected.joined(separator:","))}
        report("complete calls=\(tile.renderCalls) expired=\(tile.renderExpirations)")
        try TileAppearanceProof.run(board,replacement,folder)
        finished=true
    }
}

// Independent of the seven live frame pairs. Inspect the installed layer
// synchronously, before a native render callback can retire the cover.
@MainActor private enum TileAppearanceProof {
    static func run(_ board:BoardController,_ renderer:PaperRenderer,_ folder:URL) throws {
        var samples=[String:[[Int]]]()
        var stage="fixture"
        func record(_ passed:Bool,_ failure:String="") throws {
            let result:[String:Any]=["version":1,"stage":stage,"passed":passed,"samples":samples,"failure":failure]
            let data=try JSONSerialization.data(withJSONObject:result,options:.sortedKeys)
            try data.write(to:folder.appendingPathComponent("cycle14-view75.json"),options:.atomic)
        }
        do {
            let size=CGSize(width:480,height:128)
            let drawing=PKDrawing(strokes:[cut(.black,36,6),cut(.yellow,92,16)])
            let originals=board.drawings
            for style in [UIUserInterfaceStyle.light,.dark] {
                let name=style == .light ? "light":"dark"
                let traits=UITraitCollection(userInterfaceStyle:style)
                let tile=PaperTile(Cut(page:2,frame:.whole,crop:.whole),size,[])
                tile.frame.origin=board.paperArea.bounds.origin
                board.paperArea.addSubview(tile)
                defer {tile.detach();tile.removeFromSuperview()}
                tile.attach(board,renderer:renderer,drawing:drawing,scale:1)
                stage=name+"Zoom"
                guard let pad=tile.canvas,tile.window != nil,tile.traitCollection.userInterfaceStyle == .light,
                      pad.drawing==drawing,!board.connection.pending else {throw StudyError("mixed paper attachment")}
                let start=CGRect(x:0,y:0,width:270,height:128)
                let moved=start.offsetBy(dx:138,dy:0)
                traits.performAsCurrent {
                    tile.sharpen(renderer,visible:start,zoom:1.37,displayScale:2)
                }
                guard let patch=tile.renderProbe.preview,pad.zoomScale==1.25 else {throw StudyError("mixed zoom cover")}
                let initial=patch.frame
                let zoom=try measure(patch,tile,pad)
                samples[stage]=zoom
                guard let reference=samples["lightZoom"] else {throw StudyError("missing mixed reference")}
                try validate(zoom,against:reference)
                stage=name+"Pan"
                tile.frame.origin.x-=138
                traits.performAsCurrent {tile.viewportChanged(moved,zoom:1.37)}
                guard tile.renderProbe.preview === patch,initial.minX<patch.frame.minX,
                      initial.maxX<moved.maxX,patch.frame.maxX>=moved.maxX,
                      tile.canvas === pad,pad.drawing==drawing,board.drawings==originals,
                      board.recentEdits.isEmpty,!board.connection.pending else {throw StudyError("mixed pan handoff")}
                let pan=try measure(patch,tile,pad)
                samples[stage]=pan
                try validate(pan,against:reference)
            }
            stage="complete"
            try record(true)
        } catch {
            try? record(false,(error as? StudyError)?.errorDescription ?? "receipt")
            throw error
        }
    }

    private static func cut(_ pen:Pen,_ y:CGFloat,_ width:CGFloat)->PKStroke {
        var stroke=InkCodec.stroke([CGPoint(x:16,y:y),CGPoint(x:464,y:y)],pen:pen,width:width)
        var inverse=stroke.transform.inverted()
        let area=stroke.mask?.cgPath ?? CGPath(rect:CGRect(x:0,y:0,width:480,height:128),transform:&inverse)
        let gap=CGPath(rect:CGRect(x:190,y:0,width:32,height:128),transform:&inverse)
        stroke.mask=UIBezierPath(cgPath:area.subtracting(gap,using:.winding))
        return stroke
    }

    // Average an interior strip on each side of each erasure and in its
    // centre. Use the actual opaque cover, not a second export of the ink.
    private static func measure(_ patch:UIImageView,_ tile:PaperTile,_ pad:PKCanvasView) throws ->[[Int]] {
        guard let index=tile.subviews.firstIndex(of:patch),index>0,tile.subviews[index-1] === pad,
              patch.window != nil,!patch.isHidden,patch.alpha==1,patch.image != nil,
              patch.backgroundColor==tile.backgroundColor else {throw StudyError("mixed cover layers")}
        let format=UIGraphicsImageRendererFormat()
        format.scale=2;format.opaque=true;format.preferredRange = .standard
        let strip=UIGraphicsImageRenderer(size:CGSize(width:12,height:2),format:format)
        var result=[[Int]]()
        for y:CGFloat in [36,92] {
            for x:CGFloat in [168,206,244] {
                let rect=CGRect(x:x-6,y:y-1,width:12,height:2)
                guard patch.frame.contains(rect) else {throw StudyError("mixed cover extent")}
                let image=strip.image { output in
                    output.cgContext.translateBy(x:patch.frame.minX-rect.minX,y:patch.frame.minY-rect.minY)
                    patch.layer.render(in:output.cgContext)
                }
                guard let cg=image.cgImage,let ctx=CGContext(data:nil,width:24,height:4,bitsPerComponent:8,
                    bytesPerRow:96,space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGBitmapInfo.byteOrder32Big.rawValue |
                        CGImageAlphaInfo.premultipliedLast.rawValue),let data=ctx.data else {throw StudyError("mixed pixels")}
                ctx.draw(cg,in:CGRect(x:0,y:0,width:24,height:4))
                let pixels=data.assumingMemoryBound(to:UInt8.self)
                var rgb=[0,0,0]
                for i in 0..<96 {for c in 0..<3 {rgb[c]+=Int(pixels[i*4+c])}}
                result.append(rgb.map{$0/96})
            }
        }
        return result
    }

    private static func validate(_ rows:[[Int]],against reference:[[Int]]) throws {
        for i in rows.indices {
            let p=rows[i]
            if i==1 || i==4 {
                guard min(p[0],p[1],p[2])>=245 else {throw StudyError("mixed erased gap")}
            } else if i<3 {
                guard max(p[0],p[1],p[2])<100 else {throw StudyError("mixed black contrast")}
            } else {
                guard p[0]>170,p[1]>130,p[0]-p[2]>18,p[1]-p[2]>10 else {throw StudyError("mixed yellow hue")}
            }
            for c in 0..<3 where abs(p[c]-reference[i][c])>16 {throw StudyError("mixed appearance changed")}
        }
    }
}
#endif

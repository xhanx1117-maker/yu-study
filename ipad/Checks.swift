#if SIM_CHECK
import UIKit
import WebKit
import PencilKit

extension StudyController {
    private var reportFolder:URL { FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0] }
    private var tileFailureFile:URL {reportFolder.appendingPathComponent("tile-failure.txt")}
    private var priorFailure:Bool {
        FileManager.default.fileExists(atPath:tileFailureFile.path) ||
        FileManager.default.fileExists(atPath:reportFolder.appendingPathComponent("failed.txt").path)
    }
    private func failureDetail(_ error:Error)->String {
        String(describing:error)+"\n"+String(describing:(error as NSError).userInfo)
    }
    func runChecks() {
        Task {
            var tileFailure:Error?
            do {
                if ProcessInfo.processInfo.arguments.contains("-CheckReopen") {
                    guard !priorFailure,FileManager.default.fileExists(atPath:reportFolder.appendingPathComponent("passed.txt").path)
                    else {throw StudyError("restart requires a clean primary check")}
                    let state = try await script("return await (await import(new URL('check.js',document.baseURI).href)).reopen()")
                    let pens=PenSettings()
                    try check(pens.isMarker && pens.markers.selected==InkPalette.green && abs(pens.millimetres-5.4)<0.001,"marker survives process restart")
                    pens.tool=pens.lastColor
                    try check(pens.tool == .custom && pens.writers.selected==0x394ac9 && pens.writers.saved.contains(0x394ac9) && abs(pens.millimetres-0.35)<0.001,"pen survives process restart")
                    try await verifyRestartedInk()
                    note("restart",state+" • pen and marker selections and widths restored")
                    return
                }
                if ProcessInfo.processInfo.arguments.contains("-FingerTests") {
                    if try await runInputScenario(movingPages: { $0.lasso.movingPages }) {return}
                    _=try await script("return (await import(new URL('check.js',document.baseURI).href)).seed()")
                    if ProcessInfo.processInfo.arguments.contains("-RoundTests") { return }
                    let board=try await begin()
                    if ProcessInfo.processInfo.arguments.contains("-RouteProbe") {
                        board.paperArea.panGestureRecognizer.minimumNumberOfTouches=2
                        board.select(.black)
                        board.setLink(true)
                    }
                    if ProcessInfo.processInfo.arguments.contains("-LassoProbe"),let tile=board.tiles.first {
                        board.lasso.options=LassoOptions()
                        tile.addInk(InkCodec.stroke([CGPoint(x:100,y:253),CGPoint(x:280,y:253)],pen:.yellow,width:18))
                        tile.addInk(InkCodec.stroke([CGPoint(x:151,y:237),CGPoint(x:160,y:258),CGPoint(x:181,y:232)],pen:.red,width:3))
                        tile.addInk(InkCodec.stroke([CGPoint(x:390,y:224),CGPoint(x:424,y:257)],pen:.black,width:3))
                        board.answer(1,3,blue:true,fromPanel:true)
                    }
                    board.bar.answers.accessibilityIdentifier="omr"
                    board.bar.back.accessibilityIdentifier="library"
                    board.bar.strip.undo.accessibilityIdentifier="undo"
                    board.pageBadge.accessibilityIdentifier="zoom"
                    board.paperArea.accessibilityIdentifier="paper"
                    if ProcessInfo.processInfo.arguments.contains("-PairProbe") {try await observePairInput(board)}
                    return
                }
                guard !priorFailure else {throw StudyError("retained failure from an earlier check")}
                let assets = StudyAssets()
                try check(assets.file(for:StudyAssets.home)?.lastPathComponent == "index.html" &&
                     assets.file(for:URL(string:"yustudy://localhost/yu-study/%2e%2e%2fInfo.plist")!) == nil &&
                     assets.file(for:URL(string:"yustudy://example.org/yu-study/index.html")!) == nil &&
                     assets.file(for:URL(string:"yustudy://localhost/yu-study/sw.js")!) == nil,
                     "bundled entry and path isolation")
                note("trace",try await script("return JSON.stringify([location.href,isSecureContext,typeof crypto.subtle,typeof crypto.randomUUID,typeof navigator.locks,typeof indexedDB])"))
                let result=try await script("""
                    const ok=location.protocol==='yustudy:'&&window.isSecureContext&&crypto.subtle&&crypto.randomUUID&&document.querySelector('nav button')&&window.indexedDB;
                    if(!ok)throw Error("Startup check");
                    if(await navigator.locks.request('yu-probe',()=>43)!==43)throw Error('restore lock');
                    const w=URL.createObjectURL(new Blob(['postMessage(42)'],{type:'application/javascript'}));
                    const msg=await new Promise((r,e)=>{const worker=new Worker(w);worker.onmessage=x=>{r(x.data);worker.terminate()};worker.onerror=()=>e(Error('worker'))});
                    URL.revokeObjectURL(w);
                    if(msg!==42)throw Error("worker message");
                    window.addEventListener('error',e=>window.probeError=String(e.message));
                    window.addEventListener('unhandledrejection',e=>window.probeError=String(e.reason));
                    return [msg,document.title,document.body.innerText.slice(0,52)].join(' ');
                    """)
                note("trace",UIDevice.current.systemVersion+" "+result)
                let release=try await script("return [yuDevice.version,yuDevice.build].join('/')")
                let bundleVersion=Bundle.main.object(forInfoDictionaryKey:"CFBundleVersion") as? String ?? ""
                let appVersion=Bundle.main.object(forInfoDictionaryKey:"CFBundleShortVersionString") as? String ?? ""
                try check(!bundleVersion.isEmpty && release==appVersion+"/"+bundleVersion,"iPad version and build "+release)
                try clockProof()
                try checkMarkerFinish()
                try checkMarkerLines()
                try await projectionProof()
                let host=view.window,web=simWeb,location=web.url
                let children=view.subviews.map{ObjectIdentifier($0)}
                @MainActor func readyForSeed()->Bool {
                    guard let host,let location else {return false}
                    return !Task.isCancelled && host.isKeyWindow && !host.isHidden && host.alpha>0 &&
                        host.windowScene?.activationState == .foregroundActive && self.view.window === host &&
                        self.view.subviews.map({ObjectIdentifier($0)})==children && self.presentedViewController==nil &&
                        self.activeTicket==nil && self.simWeb === web && web.window === host && web.url==location &&
                        !web.isLoading && !web.isHidden && web.alpha>0 &&
                        !FileManager.default.fileExists(atPath:self.reportFolder.appendingPathComponent("boot.txt").path)
                }
                do {
                    try await tileRenderingProof()
                } catch {
                    tileFailure=error
                    // failed.txt ends collection in simulator.sh. Keep the first
                    // error and its exact trace now, even if a later check dies.
                    try failureDetail(error).write(to:tileFailureFile,atomically:true,encoding:.utf8)
                    let trace=try Data(contentsOf:reportFolder.appendingPathComponent("trace.txt"))
                    try trace.write(to:reportFolder.appendingPathComponent("tile-trace.txt"),options:.atomic)
                    let log=try String(contentsOf:reportFolder.appendingPathComponent("tile-render.txt"),encoding:.utf8)
                    // The isolated tile board has two defers. Require the frame
                    // teardown log and the original root hierarchy after unwinding.
                    guard error is StudyError,!trace.isEmpty,log.contains("events\n"),log.contains(" failed-viewport capture=true")
                    else {throw StudyError("tile teardown evidence incomplete")}
                    guard readyForSeed() else {throw StudyError("tile host was not restored")}
                }
                await snap("00-home")
                if tileFailure != nil {
                    guard readyForSeed() else {throw StudyError("tile host changed during capture")}
                    let ready=try await script("""
                        if (document.readyState!=='complete'||document.hidden||window.probeError!==undefined||
                            !document.querySelector('nav button')||!window.indexedDB) throw Error('unsafe tile recovery');
                        return JSON.stringify([document.body.innerText.slice(-360),window.probeError])
                        """)
                    guard readyForSeed(),ready != "?" else {throw StudyError("tile host changed during inspection")}
                    note("tile-followup","Diagnostics only after tile failure\n"+ready)
                }
                let status=try await script("return (await import(new URL('check.js',document.baseURI).href)).seed()")
                note("trace","seed "+status)
                await snap("01-library")
                try await proveTwoPageInk()
                try await checkOpeningRecovery()
                let b=try await begin()
                try await exercise(b)
                try await reopen()
                try await removeTestRound()
                try await topicProbe()
                try await workbookProbe()
                if let tileFailure {
                    note("tile-followup","Reached end of workbook diagnostics. Original tile failure retained.")
                    throw tileFailure
                }
                let prefs=PenSettings()
                prefs.pick(0x394ac9,marker:false)
                prefs.millimetres=0.35
                prefs.updateBank{_=$0.pin(0x394ac9)}
                prefs.pick(InkPalette.green,marker:true)
                prefs.millimetres=5.4
                note("passed","ready, Worker, IndexedDB, sample PDF, viewport, Pencil drawing, selection, grading, history, new round")
            }catch{
                let first=failureDetail(tileFailure ?? error),last=failureDetail(error)
                let extra=first==last ? "":"\nSubsequent error:\n"+last
                if !extra.isEmpty {note("tile-followup",extra)}
                let text=(try? await script("return JSON.stringify([document.body.innerText.slice(-360),window.probeError])")) ?? ""
                note("failed",first+extra+"\n"+text)
            }
        }
    }
    private func clockProof() throws {
        let window=ExamWindow(minutes:25,now:900)
        let copy=try JSONDecoder().decode(ExamWindow.self,from:JSONEncoder().encode(window))
        try check(copy.left(at:900)==1500 && copy.left(at:901.2)==1499 && copy.left(at:2399.9)==1 && copy.left(at:2400)==0 && copy.left(at:860)==0, "exam deadline, including background and clock rollback")
        try check(copy.label(at:900)=="25:00" && copy.label(at:2399.9)=="00:01" && copy.label(at:2400)=="시간 종료", "timer display")
        var countdown=copy
        countdown.toggle(at:909.5)
        try check(countdown.paused && countdown.left(at:9999)==1491, "pause stays frozen across background")
        countdown.toggle(at:9999)
        try check(!countdown.paused && countdown.left(at:10000.5)==1489, "resume preserves fractional seconds")
        countdown.reset(at:12000)
        try check(countdown.waiting && countdown.left(at:15000)==1500, "reset holds the full time until started")
        var clock=QuestionClock()
        clock.reset(nil,count:4,only:nil,enabled:true)
        clock.start(at:0)
        clock.select(1,exact:true,at:1)
        clock.pause(at:13)
        clock.start(at:300)
        clock.mark(1,choice:3,at:316)
        clock.mark(2,choice:3,at:328)
        clock.select(3,at:328)
        clock.mark(3,choice:4,at:490)
        clock.explained(4)
        let value=clock.snapshot() ?? [:]
        let bytes=try JSONSerialization.data(withJSONObject:value)
        let saved=try JSONDecoder().decode(SavedPace.self,from:bytes)
        try check(saved.seconds==41 && saved.items["1"]?.seconds==28 && saved.items["1"]?.quality=="focus",
                  "timing excludes background interval")
        try check(saved.items["2"]?.quality=="low" && saved.items["3"]?.quality=="low" &&
                  saved.items["4"]?.assisted==true && clock.snapshot()==nil,
                  "weak time evidence and assisted marks")
        clock.reset(saved,count:4,only:1,enabled:true)
        clock.start(at:500);clock.select(1,exact:true,at:500)
        clock.mark(1,choice:2,at:513)
        let next=try JSONSerialization.data(withJSONObject:clock.snapshot() ?? [:])
        let resumed=try JSONDecoder().decode(SavedPace.self,from:next)
        try check(resumed.items.count==1 && resumed.items["1"]?.seconds==41 && resumed.seconds==54,"resumed timing")
        clock.reset(nil,count:4,only:nil,enabled:false)
        clock.mark(1,choice:3,at:600)
        try check(clock.snapshot()==nil,"locked grade does not gain more time")
        let size=CGSize(width:120,height:240),p=CGPoint(x:45,y:100)
        let a=PencilZone(page:1,n:1,x:0,y:0,w:0.5,h:0.6)
        let b=PencilZone(page:1,n:2,x:0.2,y:0,w:0.5,h:0.6)
        try check(PencilZone.number([a],page:1,point:p,size:size)==1 &&
                  PencilZone.number([a,b],page:1,point:p,size:size)==nil,"never allocate overlapping regions")
    }
    private func verifyCorrections(_ board:BoardController,correct:[Int],missed:[Int],_ name:String)throws {
        guard let paper=board.paper else {throw StudyError(name)}
        let pages=board.tiles
        func results(_ show:Bool)->[GradePencil] {
            pages.flatMap{$0.symbols(paper,show:show)}.compactMap { mark -> GradePencil? in
                if case let .pencil(sign)=mark {return sign}
                return nil
            }
        }
        let stamps=results(true),again=results(true)
        try check(stamps.filter{$0.correct}.map(\.number).sorted()==correct &&
                  stamps.filter{!$0.correct}.map(\.number).sorted()==missed &&
                  stamps.map(\.rect)==again.map(\.rect) && stamps.allSatisfy{$0.pigment.cgImage?.width==256},
                  "pencil results "+name)
        if paper.graded {try check(results(false).isEmpty,"hidden corrections "+name)}
    }
    private func verifyGradeEdges()throws {
        let r=CGRect(x:0,y:0,width:1000,height:1415)
        func stamp(_ value:Pick,_ side:Bool=false)->GradePencil? {
            GradePencil(3,value,CGPoint(x:48,y:129),width:14,height:14,bounds:r,margin:side)
        }
        let ok=Pick(choice:5,keys:[4,5])
        let side=stamp(ok,true)
        try check(stamp(ok)?.correct==true && side?.correct==true && (side?.rect.maxX ?? 48)<40 &&
                  stamp(Pick(choice:2))==nil && stamp(Pick())==nil &&
                  stamp(Pick(choice:1,keys:[2]))==nil &&
                  stamp(Pick(wrong:true,keys:[3],omitted:true))?.correct==false,
                  "alternative, margin, missing keys, omitted")
    }
    func check(_ ok:Bool,_ what:String)throws {
        if !ok {throw StudyError("Failed check: "+what)}
        note("trace",what)
    }
    private func delay(_ ms:UInt64)async {try? await Task.sleep(nanoseconds:ms*1_000_000)}
    func wait(_ title:String,_ test:()->Bool)async throws {
        for _ in 0..<260 { if test(){return};await delay(65) }
        throw StudyError(title)
    }
    func script(_ code:String) async throws ->String {
        try await simWeb.callAsyncJavaScript(code,arguments:[:],in:nil,contentWorld:.page) as? String ?? "?"
    }
    func note(_ name:String,_ message:String) {
        let url=reportFolder.appendingPathComponent(name+".txt")
        let before=(try? String(contentsOf:url,encoding:.utf8)) ?? ""
        try? (before+message+"\n").write(to:url,atomically:true,encoding:.utf8)
    }
    func snap(_ name:String) async {
        await delay(490)
        guard let window=view.window else {return}
        let image=UIGraphicsImageRenderer(bounds:window.bounds).image { _ in
            _=window.drawHierarchy(in:window.bounds,afterScreenUpdates:true)
        }
        try? image.pngData()?.write(to:reportFolder.appendingPathComponent(name+".png"))
    }
    func begin() async throws->BoardController {
        _=try await script("return await window.probeOpen()")
        try await wait("present paper") {self.presentedViewController is BoardController}
        let b=presentedViewController as! BoardController
        b.skipChoice=true
        try await wait("PDF image or initial data") { b.tiles.first?.imageReady==true && !b.busy }
        try check(b.entry == .visible && b.stage.alpha==1 && b.block.isHidden,"first page ready before editing")
        return b
    }
    private func clockLayout(_ b:BoardController) throws {
        let sample=BoardBar(frame:.zero)
        sample.owner=b
        sample.refresh()
        let timer=sample.countdown
        var tested=0
        for topic in [false,true] {
            sample.topic=topic
            for width:CGFloat in [320,354,375,390,504,505,539,540,609,610,744,834,1024,1194,1366] {
                sample.frame=CGRect(x:0,y:0,width:width,height:54)
                sample.setNeedsLayout()
                sample.layoutIfNeeded()
                let leading=sample.collapse.isHidden ? sample.back:sample.collapse
                let from=sample.moveRight.isHidden ? leading:sample.moveRight
                guard !timer.isHidden,timer.bounds.width>=44,timer.bounds.height>=44,
                      from.frame.maxX<=timer.frame.minX,
                      timer.frame.maxX+6==sample.answers.frame.minX,
                      sample.moveLeft.isHidden || leading.frame.maxX<=sample.moveLeft.frame.minX,
                      sample.name.isHidden || sample.name.frame.maxX<=timer.frame.minX
                else {throw StudyError("timer layout "+String(Int(width)))}
                tested+=1
            }
        }
        try check(tested==30,b.exam==nil ? "idle clock left of OMR for 30 layouts":"running clock left of OMR for 30 layouts")
    }
    private func exercise(_ b:BoardController) async throws {
        guard let s=b.paper,let tile=b.tiles.first,let canvas=tile.canvas else {throw StudyError("empty")}
        try check(s.count==20 && s.targets.count==101 && s.sizes[18]==5 && !s.locked,"101 anchors and five options")
        b.bar.layoutIfNeeded()
        let clock=b.bar.countdown
        try check(b.exam==nil && !clock.isHidden && clock.digits.isHidden && clock.symbolName=="clock" &&
                  clock.frame.width==44 && clock.accessibilityLabel=="타이머 설정","idle setup icon without a countdown")
        try clockLayout(b)
        await snap("02-timer-idle")
        b.beginExam(ExamWindow(minutes:25))
        try clockLayout(b)
        try check(b.exam != nil && b.canMark && b.bar.countdown.symbolName=="clock","timer remains optional")
        b.view.layoutIfNeeded()
        try check(!b.bar.countdown.isHidden && b.bar.countdown.frame.width>=44 && !b.bar.countdown.frame.intersects(b.bar.answers.frame), "compact timer target")
        await snap("02-timer")
        let digitFrame=b.bar.countdown.digits.frame
        b.restoreExam();b.tickExam()
        try check(b.exam?.minutes==25, "return to timed paper")
        b.switchExam();b.restoreExam();b.tickExam()
        try check(b.canMark && b.exam?.paused==true && b.bar.countdown.isEnabled && b.bar.countdown.allControlEvents.contains(.touchUpInside), "pause and controls survive reopening")
        b.bar.countdown.layoutIfNeeded()
        try check(b.bar.countdown.symbolName=="pause.circle" && b.bar.countdown.digits.frame==digitFrame, "fixed clock and digits on pause")
        await snap("02-paused")
        b.bar.countdown.sendActions(for:.touchUpInside)
        try await wait("timer popover opens"){ b.presentedViewController?.viewIfLoaded?.window != nil && b.presentedViewController?.isBeingPresented==false }
        let options=b.presentedViewController?.view.subviews.compactMap{ ($0 as? UIButton)?.accessibilityLabel } ?? []
        try check(options==["이어하기","초기화","타이머 종료"], "timer controls on paused paper")
        await snap("02-timer-actions")
        b.dismiss(animated:false)
        try await wait("timer popover dismisses"){b.presentedViewController==nil}
        b.answer(1,1,blue:false,fromPanel:true)
        try check(b.paper?.picked==1 && b.canUndo && b.exam?.paused==true, "answer while paused")
        b.switchExam();try check(b.canMark && b.exam?.paused==false, "resume only countdown")
        b.endExam()
        b.beginExam(ExamWindow(minutes:1,now:Date.timeIntervalSinceReferenceDate-90))
        try check(b.timeUp && b.paper?.picked==1 && b.canMark && canvas.isUserInteractionEnabled, "expired countdown leaves ink and marking active")
        b.answer(1,2,blue:false,fromPanel:true)
        try check(b.paper?[1].choice==2 && !b.busy,"continue without submission")
        b.switchExam(reset:true)
        try check(b.canMark && b.exam?.waiting==true && b.exam?.left()==60 && b.bar.countdown.symbolName=="play.circle", "reset expired timer")
        await snap("02-ready")
        b.switchExam();try check(b.canMark, "start after reset")
        b.endExam();b.restoreExam()
        try check(!b.timeUp && b.canMark && b.exam==nil && b.paper?[1].choice==2, "preserve answers across the entire timer cycle")
        b.bar.layoutIfNeeded()
        try check(!clock.isHidden && clock.symbolName=="clock" && clock.digits.isHidden && clock.digits.text==nil &&
                  clock.accessibilityValue==nil && clock.frame.width==44,"stopping restores the clock and clears the remaining time")
        b.answer(1,2,blue:false,fromPanel:true)
        b.scrollToPage(1,animated:false)
        let pair=PageMotion(CGPoint(x:200,y:170),CGPoint(x:280,y:300))
        try check(pair.direction(CGPoint(x:115,y:165),CGPoint(x:197,y:304))==1,"parallel left")
        try check(pair.direction(CGPoint(x:285,y:170),CGPoint(x:363,y:296)) == -1,"parallel right")
        try check(pair.direction(CGPoint(x:176,y:105),CGPoint(x:256,y:235))==0,"vertical movement is not a turn")
        try check(!pair.stillParallel(CGPoint(x:80,y:145),CGPoint(x:390,y:330)),"finger spread is a pinch")
        let pan=b.paperArea.panGestureRecognizer
        try check(b.pageTurn.view===b.stage && b.pageTurn.scroll===b.paperArea,"turn gesture installed")
        try check(pan.isEnabled,"one finger can move the paper")
        b.pageTurn.beginPair(CGPoint(x:200,y:170),CGPoint(x:280,y:300))
        try check(!pan.isEnabled && b.fingerZoom.isEnabled,"two contacts suspend pan and keep pinch enabled")
        b.pageTurn.releasePair()
        try check(pan.isEnabled,"one finger works again after the two fingers lift")
        b.turnPage(1,animated:false)
        try check(b.activePage==2,"two finger next page")
        b.turnPage(-1,animated:false)
        try check(b.activePage==1,"two finger previous page")
        b.remember()
        b.scrollToPage(2,animated:false)
        try check(b.activePage==2,"page navigation")
        try check(b.restorePosition() && abs(b.paperArea.contentOffset.y+b.paperArea.contentInset.top)<2,"restore at page top")
        try check(canvas.drawingPolicy == .pencilOnly && !canvas.isScrollEnabled && b.fingerZoom.isEnabled && b.fingerZoom.view === b.stage && b.paperArea.pinchGestureRecognizer?.isEnabled != true,"pinch priority")
        await snap("02-page")
        try await markerProof(b,tile,zoom:false)
        try await testPalette(b)
        try matchAll(tile)
        try await exerciseToolbar(b)
        try await exerciseColors(b)
        try await checkEraserReturn(b,tile,canvas)
        b.select(.sky)
        b.eraserShortcut();try check(b.pens.tool == .eraser,"eraser")
        b.eraserShortcut();try check(b.pens.tool == .sky && b.pens.tool.canAnswer,"sky pen returns")
        b.select(.black)
        b.eraserShortcut();try check(b.pens.tool == .eraser,"erase after black")
        b.eraserShortcut();try check(b.pens.tool == .black,"black")
        b.pens.part=true;b.pens.width=2.4;b.applyPen()
        b.bar.strip.thickness.sendActions(for:.touchUpInside)
        try await popoverReady(b,"pen")
        await snap("05-pen")
        try check(b.currentBrush != nil,"width")
        try await closePopover(b)
        let before=b.fitScale
        b.paperArea.setZoomScale(before*2.2,animated:false)
        b.scrollViewDidEndZooming(b.paperArea,with:b.column,atScale:b.effectiveScale)
        b.jump(1,animated:false)
        await delay(480)
        try check(b.effectiveScale>2*before && canvas.zoomScale>1,"zoomed")
        let p=CGPoint(x:103,y:144)
        let q=canvas.convert(p,from:tile)
        try check(hypot(q.x/canvas.zoomScale-p.x,q.y/canvas.zoomScale-p.y)<0.5,"ink coordinates at zoom")
        try await markerProof(b,tile,zoom:true)
        try checkMarkerCapture(b,tile,canvas)
        let line=InkCodec.stroke([CGPoint(x:290,y:153),CGPoint(x:318,y:152),CGPoint(x:387,y:151)],pen:.yellow,width:15)
        tile.addInk(line)
        tile.addInk(InkCodec.stroke([CGPoint(x:58,y:189),CGPoint(x:77,y:207),CGPoint(x:97,y:169)],pen:.sky,width:2.1))
        try check(b.drawings[1]?.strokes.count==2,"two strokes")
        b.travel(redo:false);try check(b.drawings[1]?.strokes.count==1,"undo")
        b.travel(redo:true);try check(b.drawings[1]?.strokes.count==2,"redo")
        try await exerciseHeldLine(b,tile)
        try await exerciseEdit(b,tile)
        let e=InkCodec.encode(b.drawings[1]!,size:tile.size)
        let data=InkPage(page:1,strokes:e.1,pencilKit:e.0)
        try check(InkCodec.decode(data,size:tile.size).strokes.count==2 && e.1.count==2 && e.1[0].tool=="yellow" && e.1[1].tool=="sky","portable and PencilKit representations")
        let shift=CGAffineTransform(a:1.4,b:0,c:0,d:1.4,tx:-200,ty:-275)
        let beforeLegacy=InkCodec.decode(data,size:tile.size,legacy:shift)
        var corrected=data;corrected.projection=2
        let afterLegacy=InkCodec.decode(corrected,size:tile.size,legacy:shift)
        let expected=afterLegacy.bounds.applying(shift)
        try check(abs(beforeLegacy.bounds.midX-expected.midX)<1 && abs(beforeLegacy.bounds.midY-expected.midY)<1,"only pre-1.1 native ink is remapped")
        b.answer(1,3,blue:false)
        b.answer(2,2,blue:true)
        b.answer(4,0,blue:false)
        b.answer(3,1,blue:false);b.answer(3,1,blue:false)
        try check(b.paper?.firstMissing==3 && b.paper?.graded==false,"deselection keeps question unanswered until submission")
        b.jump(1,animated:false)
        await snap("06-zoom")
        b.fit()
        await delay(350)
        b.view.window?.windowScene?.requestGeometryUpdate(.iOS(interfaceOrientations:.landscapeRight)) { error in print(error) }
        await delay(1000)
        if !b.panelVisible {b.togglePanel()}
        b.jump(1,animated:false)
        b.setLink(false)
        await snap("07-panel")
        b.setLink(true)
        let keys=try await script("return JSON.stringify(probeAnswers)")
        let answers=try JSONDecoder().decode([Int].self,from:Data(keys.utf8))
        for n in 3...s.count { b.answer(n,answers[n-1],blue:n%3==0,fromPanel:true) }
        b.paper?.minutes=17
        b.beginExam(ExamWindow(minutes:25))
        try await b.flush(s.scope)
        let beforeGrade=try await script("return JSON.stringify(await probeState())")
        note("trace",beforeGrade)
        try check(b.paper?.picked==20,"20 saved")
        b.jump(1,animated:false)
        try verifyCorrections(b,correct:[],missed:[],"draft")
        await snap("08-marked")
        b.finish()
        try await wait("grade") {!b.busy}
        try check(b.exam==nil && b.paper?.minutes==17, "grade while running without overriding manual minutes")
        try verifyGradeEdges()
        try verifyCorrections(b,correct:Array(2...20),missed:[1],"submitted")
        await snap("09-graded")
        b.showResults=false;b.refresh()
        await snap("09-unmarked")
        b.showResults=true;b.refresh()
        await snap("09-reshown")
        let exported=try await b.makePDF()
        try FileManager.default.copyItem(at:exported,to:reportFolder.appendingPathComponent("written.pdf"))
        let state=try await script("return JSON.stringify(await probeState())")
        note("trace",state)
        try check(b.paper?.graded==true && b.paper?[1].keys==[1] && b.paper?[1].choice==3 && b.paper?[1].wrong==true &&
                  b.paper?[2].blue==true && b.paper?[4].doubt==true && b.paper?.recordedWrong==1,"one red correction")
        b.answer(1,2,blue:false)
        try check(b.paper?[1].choice==3,"grading immutable")
        let reopened=try await b.connection.invoke("open")
        let retried=try JSONDecoder().decode(Paper.self,from:Data(reopened.utf8)).validated()
        try check(retried.graded && retried.locked && retried[1].wrong && retried.recordedWrong==1 &&
                  retried[2].blue == true && retried[4].doubt,"duplicate open keeps committed result")
        b.finish()
        try await wait("embedded answer"){b.dock.ready}
        try check(b.dock.shown && b.dock.current==1 && !b.panelVisible && b.dock.group==0 && b.stage.bounds.width>300,"inline answer includes all questions")
        b.dock.configure(1,filter:1)
        try check(b.dock.group==1,"optional incorrect answers filter")
        try await verifyReadingDockResume(b)
        b.dock.configure(1,filter:0)
        let stageSize=b.stage.bounds.size
        try check(simWeb.isDescendant(of:b.dock) && b.dock.container.frame.height>130,"active web reader inside the same board")
        let lesson=try await script("return document.querySelector('.pad-reading .review-solution')?.innerText || ''")
        try check(lesson.contains("조동사 뒤의 동사 형태") && lesson.contains("동사원형") &&
                  lesson.contains("등록한 정답") && lesson.contains("내 답 3번"),"first answer references the displayed question")
        await snap("09-explain")
        let choice=try await script("""
           const d=document.querySelector('.pad-reading[open]');
           d.querySelector('[data-lesson=choices]')?.click();
           const row=d.querySelector('.reading-options li[data-option="3"]');
           return row?.textContent||'';
           """)
        try check(choice.contains("will be opening"),"third choice points to the matching reason")
        await snap("09-choices")
        _=try await script("document.querySelector('.pad-reading [data-lesson=core]')?.click();return 'ok'")
        b.dock.setGuide(true)
        try check((b.dock.bounds.width>stageSize.width || b.dock.bounds.height>stageSize.height) && b.dock.guide,"full-size note")
        b.dock.setGuide(false)
        b.reviewNumber(2)
        try await wait("second answer"){b.dock.ready && b.dock.current==2}
        let printed=try await script("return document.querySelector('.pad-reading[open]')?.dataset.serial")
        try check(printed=="2" && b.dock.group==0 && b.activeN==2,"sync reading and sheet")
        let second=try await script("return document.querySelector('.pad-reading .review-solution')?.innerText || ''")
        try check(second.contains("방문 순서 파악") && !second.contains("조동사 뒤의 동사 형태"),"switching the question replaces its explanation")
        b.hideReading()
        await delay(350)
        try check(!b.dock.shown && b.drawings[1]?.strokes.count==2,"paper remains after reading")
        try prepareErasedMarker(b)
        try verifyCorrections(b,correct:Array(2...20),missed:[1],"after lasso deletion")
        let snapshot=try await script("""
            window.underlyingReader=document.querySelector('#pencil-toggle');
            return JSON.stringify([document.querySelector('#sessions')?.value,document.querySelector('#pg')?.value]);
            """)
        b.bar.dismissButton.sendActions(for:.touchUpInside)
        try await wait("leave") {self.presentedViewController==nil && self.activeTicket==nil}
        let after=try await script("""
            const same=window.underlyingReader?.isConnected && window.underlyingReader===document.querySelector('#pencil-toggle');
            delete window.underlyingReader;
            return same ? JSON.stringify([document.querySelector('#sessions')?.value,document.querySelector('#pg')?.value]) : '';
            """)
        try check(after==snapshot && !after.contains("null"),"close leaves the same paper, attempt and page visible")
        await snap("09-closed-paper")
    }
    private func reopen() async throws {
        await delay(1100)
        let b=try await begin()
        try check(b.paper?.graded==true && b.paper?[2].blue==true && b.drawings[1]?.strokes.count==2,"re-open preserved")
        try check(b.bar.countdown.isHidden,"no timer on graded records")
        try verifyCorrections(b,correct:Array(2...20),missed:[1],"reopened")
        try verifyMarkerGaps(b.sheetInk(2).drawing,"reopened")
        await snap("10-saved")
        let old=b.paper?.scope
        b.load("fresh")
        // Loading owns the whole native queue until the new paper is ready.
        try await wait("new round"){!b.busy}
        try check(b.paper?.scope != old && b.paper?.locked==false && b.paper?.picked==0 && b.drawings.isEmpty,"fresh round")
        b.finish()
        try check(!b.busy && b.paper?.graded==false && b.presentedViewController==nil,"empty paper cannot be submitted")
        let state=try await script("return JSON.stringify(await probeState())")
        note("trace",state)
        try check(state.contains("\"wrong\":[1]") && state.contains("\"strokes\":2"),"old score and ink intact")
        if !b.panelVisible {b.togglePanel()}
        b.setLink(true)
        await delay(430)
        b.answer(2,2,blue:true)
        b.answer(4,0,blue:false)
        b.beginExam(ExamWindow(minutes:10))
        b.openReading(3)
        try await wait("answer help while countdown runs"){b.dock.ready && b.dock.current==3}
        try check(b.exam != nil && b.paper?[2].choice==2,"timer leaves explanations and answers available")
        b.hideReading(animated:false)
        await delay(260)
        b.endExam()
        b.finish()
        try await wait("partial submission prompt"){
            guard let alert=b.presentedViewController as? UIAlertController else {return false}
            return !alert.isBeingPresented && alert.viewIfLoaded?.window != nil
        }
        try check(!b.busy && b.paper?.graded==false,"partial submission requires confirmation")
        try await closePopover(b)
        b.resumeClock()
        b.grade()
        try await wait("blanks graded"){!b.busy}
        try check(b.paper?.graded==true && b.paper?.recordedWrong==19 && b.paper?[1].wrong==true &&
                  b.paper?[1].choice==0 && b.paper?[1].keys.isEmpty==false && b.paper?[4].doubt==true &&
                  b.paper?[4].wrong==true && b.paper?[2].wrong==false,"omitted answers and flagged omission scored")
        try check(b.paper?[4].omitted==true && b.paper?[2].omitted==false,"blank distinct from wrong selection")
        try verifyCorrections(b,correct:[2],missed:Array(1...20).filter{$0 != 2},"unanswered")
        await snap("10-blank")
        b.openReading(4)
        try await wait("omitted answer review"){b.dock.ready && b.dock.current==4}
        try check(b.dock.shown && b.dock.group==0 && b.activeN==4,"direct navigation")
        b.hideReading(animated:false)
        await delay(190)
        b.close()
        try await wait("leave fresh round"){self.presentedViewController==nil && self.activeTicket==nil}
    }
    private func removeTestRound() async throws {
        let scope=try await script("""
            (await probeWait('#grading:not([inert]) #newSession')).click();
            return (await probeWait('#grading:not([inert]) #sessions option:nth-child(3)')).value;
            """)
        let hash=try await script("return (await (await import(new URL('proof-src/db.js',document.baseURI).href)).state()).documents[0].hash")
        try check(UUID(uuidString:scope) != nil && hash.count==64,"third round exists")
        let timer="yu.exam120."+scope+"."+hash, position="yu.pen.position."+scope
        let defaults=UserDefaults.standard
        defaults.set(Data([1]),forKey:timer)
        defaults.set([0.1,0.2,1.1],forKey:position)
        let state=try await script("""
            document.querySelector('#round-trigger').click();
            const current=await probeWait('#round-list:popover-open .round-pick[aria-pressed="true"]');
            current.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
            (await probeWait('#round-list [data-revealed] .round-remove')).click();
            await probeWait('#grading:not([inert]) #sessions option:nth-child(2):last-child');
            const s=await (await import(new URL('proof-src/db.js',document.baseURI).href)).state();
            return [s.sessions.length,s.removedPaperRounds?.[0]?.id,s.sessions.filter(a=>a.grading?.confirmed).length].join('|');
            """)
        try check(state=="2|"+scope+"|2" && defaults.object(forKey:timer)==nil &&
                  defaults.object(forKey:position)==nil,"removed only the new round, timer and scroll position")
    }
    private func topicProbe() async throws {
        await delay(400)
        _=try await script("return await (await import(new URL('check.js',document.baseURI).href)).topicProbe()")
        try await wait("theme open"){self.presentedViewController is BoardController}
        let b=presentedViewController as! BoardController
        try await wait("theme PDF"){!b.busy && b.tiles.first?.imageReady==true}
        try check(b.paper?.topic==true && b.paper?.count==3 && b.tiles.count==1 &&
                  b.tiles[0].region.width<600 && b.paper?.targets.count==5,"individual question crop")
        b.answer(1,2,blue:true)
        b.bar.layoutIfNeeded()
        try check(!b.bar.countdown.isHidden && b.bar.countdown.digits.isHidden &&
                  b.bar.countdown.frame.maxX+6==b.bar.answers.frame.minX,"topic clock beside OMR")
        b.beginExam(ExamWindow(minutes:3));b.switchExam()
        let tile=b.tiles[0]
        tile.addInk(InkCodec.stroke([CGPoint(x:119,y:155),CGPoint(x:238,y:156)],pen:.yellow,width:14))
        await snap("11-topic")
        b.adjacent(1)
        try await wait("theme switch"){!b.busy && b.tiles.first?.imageReady==true}
        try check(b.paper?.position==1 && b.paper?[1].blue==true && (b.drawings[1]?.strokes.count ?? 0)==0,"neighbouring crop has no ink")
        try check(b.exam?.paused==true && b.exam?.minutes==3,"same timer after changing the question source")
        b.answer(2,3,blue:false)
        b.jump(3)
        try await wait("five options"){!b.busy && b.tiles.first?.imageReady==true}
        try check(b.paper?.position==2 && b.paper?.targets.count==6 && b.tiles.first?.page==2,"five choice crop")
        b.answer(3,5,blue:false)
        await snap("12-five")
        let captured=try await b.makePDF()
        try FileManager.default.copyItem(at:captured,to:reportFolder.appendingPathComponent("one.pdf"))
        b.jump(1)
        try await wait("restore drawing"){!b.busy && b.tiles.first?.imageReady==true}
        try check(b.drawings[1]?.strokes.count==1 && b.paper?[3].choice==5,"topic ink restored")
        b.switchExam()
        b.finish()
        try await wait("theme grade"){!b.busy}
        try check(b.paper?.graded==true && b.paper?.recordedWrong==1 && b.paper?[3].keys==[4,5],"topic OMR stored in place")
        b.finish()
        try await wait("theme reader"){b.dock.ready}
        b.reviewNumber(3)
        try await wait("theme change while reading"){!b.busy && b.dock.ready && b.dock.current==3}
        try check(b.paper?.graded==true && b.paper?[1].wrong==true && b.paper?.position==2,"topic navigation keeps grading")
        try verifyCorrections(b,correct:[3],missed:[],"multiple accepted")
        await snap("13-topic-review")
        b.hideReading(animated:false)
        await delay(220)
        b.openReading(2)
        try await wait("direct other topic"){!b.busy && b.dock.ready && b.dock.current==2}
        try check(b.paper?.position==1 && b.activeN==2 && b.paper?.graded==true,"OMR opens matching topic and explanation")
        b.hideReading(animated:false)
        b.close()
        try await wait("theme grade handoff"){self.presentedViewController==nil && self.activeTicket==nil}
        let answer=try await script("return window.probeTopicFinished")
        try check(answer=="close-2-3-5","topic OMR handoff")
    }
    private func workbookProbe() async throws {
        await delay(400)
        let info=try await script("return await (await import(new URL('check.js',document.baseURI).href)).workbookProbe()")
        note("trace","practice paper "+info)
        try await wait("paper presented"){self.presentedViewController is BoardController}
        let b=presentedViewController as! BoardController
        try await wait("printed paper"){!b.busy && b.tiles.first?.imageReady==true}
        guard let paper=b.paper else {throw StudyError("missing practice paper")}
        try check(paper.workbook==true && !paper.topic && paper.count==8 && paper.targets.count==40 &&
                  b.tiles.count==paper.sourceCount,"8 printed questions use the full page")
        b.tiles[0].addInk(InkCodec.stroke([CGPoint(x:70,y:90),CGPoint(x:139,y:91)],pen:.yellow,width:6))
        let answers=[3,1,3,4,2,1,4]
        for (i,key) in answers.enumerated(){b.answer(i+1,key,blue:i==1,fromPanel:true)}
        try await b.flush(paper.scope)
        await snap("14-workbook")
        b.grade()
        try await wait("graded practice paper"){!b.busy}
        try check(b.paper?.graded==true && b.paper?[1].keys==[2] && b.paper?[2].keys==[1] &&
                  b.paper?[8].omitted==true && b.paper?.recordedWrong==2,"mapped source keys and omitted question")
        try verifyCorrections(b,correct:Array(2...7),missed:[1,8],"practice paper")
        await snap("14-results")
        b.finish()
        try await wait("all practice explanations"){b.dock.ready}
        try check(b.dock.group==0,"all eight explanations are available")
        b.reviewNumber(2)
        try await wait("correct practice explanation"){b.dock.ready && b.dock.current==2}
        let lesson=try await script("return document.querySelector('.pad-reading .review-solution')?.innerText || ''")
        try check(lesson.contains("조동사 뒤의 동사 형태"),"serial 2 shows original 1")
        await snap("14-correct")
        b.hideReading(animated:false)
        await delay(250)
        b.load("ungrade")
        try await wait("ungrade practice paper"){!b.busy && b.tiles.first?.imageReady==true}
        try check(b.paper?.scope==paper.scope && b.paper?.picked==7 && b.paper?[2].blue==true &&
                  b.paper?[1].keys.isEmpty==true && b.paper?.graded==false &&
                  b.drawings[1]?.strokes.count==1,"undo restores draft and handwriting")
        b.answer(8,3,blue:false,fromPanel:true)
        b.finish()
        try await wait("resubmit practice paper"){!b.busy}
        try check(b.paper?.graded==true && b.paper?.recordedWrong==1,"resubmitting after filling a blank")
        b.load("fresh")
        try await wait("new practice round"){!b.busy && b.tiles.first?.imageReady==true}
        try check(b.paper?.scope != paper.scope && b.paper?.picked==0 && b.drawings.isEmpty,"new paper has its own ink")
        b.close()
        try await wait("close practice paper"){self.presentedViewController==nil && self.activeTicket==nil}
    }
    private func popoverReady(_ b:BoardController,_ expected:String) async throws {
        try await wait("show "+expected) {
            guard let panel=b.presentedViewController else {return false}
            return panel.viewIfLoaded?.window != nil && !panel.isBeingPresented && !panel.isBeingDismissed &&
                   panel.transitionCoordinator==nil && panel.view.bounds.height>150
        }
    }
    private func closePopover(_ b:BoardController) async throws {
        guard let sheet=b.presentedViewController else {throw StudyError("expected an open popover")}
        var closed=false
        sheet.dismiss(animated:false){closed=true}
        try await wait("popover dismissal") {
            closed && b.presentedViewController==nil && sheet.viewIfLoaded?.window==nil && !b.busy
        }
    }
    private func exerciseToolbar(_ b:BoardController) async throws {
        let strip=b.bar.strip
        let wide=b.stage.bounds.width
        try check(!strip.isHidden && strip.superview===b.view && wide>240 && abs(b.fitScale*b.column.bounds.width+4-wide)<1.1,"full width paper")
        b.toggleTools()
        try check(strip.isHidden && b.stage.bounds.width>wide+40,"focus mode")
        b.toggleTools()
        await delay(280)
        b.pageChooser()
        try await popoverReady(b,"pages")
        await snap("04-pages")
        try check(b.presentedViewController is UITableViewController,"page gallery")
        try await closePopover(b)
        for p:Pen in [.yellow,.eraser] {
            b.select(p)
            let button=strip.thickness
            try check(button.window != nil && button.isEnabled && !b.busy && !b.penActive,"ready "+p.rawValue+" control")
            button.sendActions(for:.touchUpInside)
            try await popoverReady(b,p.rawValue)
            await snap("05-"+p.rawValue)
            try check(b.currentBrush != nil && (b.currentBrush?.view.bounds.height ?? 0)>200,"anchored brush options")
            try await closePopover(b)
        }
        b.select(.black)
        let initial=b.pens.width
        b.pens.millimetres=0.35
        try check(abs(b.pens.millimetres-0.35)<0.005 && abs(PenSettings().width-b.pens.width)<0.001,"persist pen width")
        b.pens.width=initial
        let stroke=InkCodec.stroke([CGPoint(x:10,y:47),CGPoint(x:41,y:49),CGPoint(x:94,y:48)],pen:.black,width:1.7)
        let level=StraightInk.finish(stroke,width:1.7,zoom:1,held:true,marker:false)
        let ordinary=StraightInk.finish(stroke,width:1.7,zoom:1,held:false,marker:false)
        try check(level != nil && level?.path.first?.location.y==level?.path.last?.location.y && ordinary==nil,"only held or marker lines")
        let bent=InkCodec.stroke([CGPoint(x:62,y:51),CGPoint(x:73,y:73),CGPoint(x:114,y:29)],pen:.yellow,width:14)
        try check(StraightInk.finish(bent,width:14,zoom:1.1,held:false,marker:true)==nil,"curves preserved")
    }
    private func exerciseHeldLine(_ b:BoardController,_ tile:PaperTile) async throws {
        guard let pad=tile.canvas,let old=b.drawings[tile.page] else {throw StudyError("missing drawing")}
        let start=CGPoint(x:108,y:161)
        let end=CGPoint(x:398,y:163)
        let points=[start,CGPoint(x:146,y:158),CGPoint(x:214,y:165),CGPoint(x:281,y:162),end]
        let before=b.pens.holdLine
        defer {b.pens.holdLine=before}
        b.select(.black)
        b.pens.holdLine=true
        guard var probe=StraightInk.fit(points,width:1.8,zoom:b.effectiveScale,held:true) else {throw StudyError("no straight candidate")}
        probe.drag(CGPoint(x:end.x+0.25,y:end.y+0.20))
        try check(probe.start==start && probe.tip.y==start.y,"held line starts at first contact")
        for degree in 0..<360 {
            let angle=CGFloat(degree)*CGFloat.pi/180
            let p=CGPoint(x:start.x+cos(angle)*65,y:start.y+sin(angle)*65)
            probe.drag(p)
            guard probe.start==start,probe.tip==p else {throw StudyError("angle "+String(degree))}
        }
        try check(StraightInk.fit([start,CGPoint(x:114,y:161)],width:2,zoom:2,held:true)==nil &&
           StraightInk.fit([start,CGPoint(x:128,y:184),CGPoint(x:160,y:139)],width:2,zoom:2,held:true)==nil &&
           StraightInk.fit([start,end,CGPoint(x:122,y:159)],width:2,zoom:2,held:true)==nil,"ticks, writing and doubling back do not snap")
        guard let line=StraightInk.fit(points,width:b.pens.width,zoom:b.effectiveScale,held:true) else {throw StudyError("no hold")}
        // The undo/redo above replays the saved strokes onto the live canvas.
        // Its revision history differs from the board's archived PKDrawing.
        // Hold the live revision constant and compare every point with the archive.
        await snap("06-before-hold")
        let liveBeforeHold=pad.drawing
        try checkInk(liveBeforeHold,old,"before locking")
        tile.canvasViewDidBeginUsingTool(pad)
        try check(tile.lockLine(line,points:points) && tile.showingGuide && pad.layer.mask==nil && !pad.isHidden && pad.alpha==1,
                  "straight preview never hides the existing canvas")
        await snap("06-line")
        try checkInk(pad.drawing,liveBeforeHold,"while locked")
        let finish=CGPoint(x:319,y:248)
        tile.rotateLine(CGPoint(x:61,y:182))
        tile.rotateLine(finish)
        await snap("06-pivot")
        try check(pad.layer.mask==nil && !pad.isHidden && pad.alpha==1,"pivot keeps the live canvas visible")
        try check(pad.drawing==liveBeforeHold,"pivot never replaces the live revision")
        try checkInk(pad.drawing,old,"while pivoting")
        try check(b.drawings[tile.page]==old && tile.lineLocked,"preview has no undo entries")
        var raw=pad.drawing
        raw.strokes.append(InkCodec.stroke(points+[CGPoint(x:61,y:182),finish],pen:.black,width:b.pens.width))
        pad.drawing=raw
        tile.canvasViewDidEndUsingTool(pad)
        try await wait("line rendered") {!tile.showingGuide && pad.layer.mask==nil}
        await snap("06-held-saved")
        let set=pad.drawing
        try checkInk(PKDrawing(strokes:Array(set.strokes.dropLast())),old,"under the saved line")
        let reopened=try PKDrawing(data:set.dataRepresentation())
        guard let saved=reopened.strokes.last else {throw StudyError("missing pivot")}
        try check(set.strokes.count==old.strokes.count+1 && reopened.strokes.count==set.strokes.count &&
                  saved.path.count>=5 && saved.path.first?.location==start && saved.path.last?.location==finish,
                  "360 degree pivot saves endpoints without arc")
        let dx=finish.x-start.x,dy=finish.y-start.y,len=hypot(dx,dy)
        let linear=saved.path.allSatisfy { pt in
            let v=pt.location
            let error=abs((v.x-start.x)*dy-(v.y-start.y)*dx)/len
            return error<0.03 && v.x>=start.x && v.x<=finish.x
        }
        try check(linear,"saved points stay on the final segment")
        b.travel(redo:false)
        try check(b.drawings[tile.page]==old && pad.drawing.strokes.count==old.strokes.count,"one undo deletes pivot")
        b.travel(redo:true)
        try check(pad.drawing.strokes.last?.path.last?.location==finish,"one redo restores pivot")
        b.travel(redo:false)
        try check(b.drawings[tile.page]==old && pad.drawing.strokes.count==old.strokes.count,"roundtrip restores paper")
        try checkInk(pad.drawing,old,"pivot removed")
        // Simulate a delayed callback containing both a superseded stroke
        // and a new pen contact. The discarded stroke must never be saved.
        let stale=InkCodec.stroke(points,pen:.red,width:1.6)
        let navy=PKInk(.monoline,color:UIColor(rgb:InkPalette.navy))
        let current=InkCodec.stroke([start,CGPoint(x:214,y:205),finish],pen:.custom,width:2,ink:navy)
        tile.canvasViewDidBeginUsingTool(pad)
        var staleResult=old
        staleResult.strokes.append(contentsOf:[stale,current])
        pad.drawing=staleResult
        tile.canvasViewDidEndUsingTool(pad)
        await delay(90)
        var expected=old
        expected.strokes.append(current)
        try checkInk(pad.drawing,expected,"live drawing after a stale update")
        guard let savedRevision=b.drawings[tile.page] else {throw StudyError("lost drawing revision")}
        try checkInk(savedRevision,expected,"stored drawing after a stale update")
        b.travel(redo:false)
        try checkInk(pad.drawing,old,"undo on new branch")
        b.select(.black)
        note("trace","Pivot 360, live line, correction, lift, one undo and redo passed")
    }
    private func exerciseColors(_ b:BoardController) async throws {
        let strip=b.bar.strip
        let p=b.pens,oldWidth=p.width
        let oldPens=p.writers,oldMarkers=p.markers
        defer {
            p.writers=oldPens;p.markers=oldMarkers
            b.select(.black);p.width=oldWidth;b.applyPen()
        }
        b.select(.black)
        try check(strip.colors.filter{!$0.isHidden}.map(\.rgb)==InkPalette.base(false),"four independent writing swatches")
        strip.colors[0].sendActions(for:.touchUpInside)
        try await popoverReady(b,"colours")
        await snap("05-colors")
        guard let panel=b.presentedViewController as? InkColorPopover else {throw StudyError("color editor missing")}
        try check(ColorField.pixels.count==120 && ColorField.pixels[11]==0 && InkPalette.parse(" #0b29e3 ")==0xb29e3 && InkPalette.parse("-0ffff")==nil,"grid and hex input")
        panel.tabs.selectedSegmentIndex=1;panel.tabs.sendActions(for:.valueChanged)
        await snap("05-wheel")
        panel.choose(0x394ac9,pin:true)
        try check(p.tool == .custom && !p.tool.canAnswer && p.color.inkComponents?.rgb==0x394ac9,"custom colour cannot select an answer")
        panel.tabs.selectedSegmentIndex=2;panel.tabs.sendActions(for:.valueChanged)
        await snap("05-bank")
        let style=p.style
        p.updateBank{$0.store(style)}
        panel.tabs.selectedSegmentIndex=3;panel.tabs.sendActions(for:.valueChanged)
        await snap("05-style")
        try await closePopover(b)
        let last=PenSettings()
        try check(last.writers.selected==0x394ac9 && last.writers.saved.contains(0x394ac9) && last.writers.styles.contains(style) && last.markers==oldMarkers,"writer palette and style survive relaunch")
        strip.highlighter.sendActions(for:.touchUpInside)
        try check(p.tool == .yellow && strip.colors.filter{!$0.isHidden}.map(\.rgb)==InkPalette.base(true),"three independent marker swatches")
        strip.colors[1].sendActions(for:.touchUpInside)
        let markerWidth=p.width
        p.millimetres=5.4
        await snap("05-green")
        try check(p.bank.selected==InkPalette.green && p.pencil is PKInkingTool && !p.tool.canAnswer,"highlight is not an answer")
        strip.pen.sendActions(for:.touchUpInside)
        try check(p.tool == .custom && p.bank.selected==0x394ac9 && abs(p.width-oldWidth)<0.001,"writer restored with its size")
        strip.highlighter.sendActions(for:.touchUpInside)
        let restored=PenSettings()
        try check(p.bank.selected==InkPalette.green && abs(restored.millimetres-5.4)<0.001 && restored.markers.selected==InkPalette.green,"marker restored with its size")
        p.width=markerWidth
        let size=CGSize(width:1000,height:1400)
        let inks=[PKInk(.marker,color:p.color),PKInk(.monoline,color:UIColor(rgb:0x394ac9))]
        var strokes=[PKStroke]()
        for (i,value) in inks.enumerated() {
            let pts=[CGPoint(x:44,y:34+i*70),CGPoint(x:190,y:35+i*70)]
            strokes.append(InkCodec.stroke(pts,pen:i==0 ? .yellow:.custom,width:i==0 ? 11:2,ink:value))
        }
        let entry=InkCodec.encode(PKDrawing(strokes:strokes),size:size)
        let data=InkPage(page:1,strokes:entry.1,pencilKit:nil)
        let restoredInk=InkCodec.decode(data,size:size).strokes
        note("trace","Portable palette · "+String(describing:entry.1.map{[$0.rgb ?? -1,$0.points.count]}) +
            " visible ranges "+String(describing:strokes[0].maskedPathRanges)+" restored "+String(restoredInk.count))
        try check(restoredInk.count==2 && entry.1[0].tool=="yellow" && restoredInk[0].ink.color.inkComponents?.rgb==InkPalette.green && restoredInk[1].ink.color.inkComponents?.rgb==0x394ac9,"portable colours survive without native data")
        try check(abs((entry.1[0].alpha ?? 0)-p.opacity)<0.02 && entry.1[1].alpha==nil,"marker opacity stays independent")
        try await colorPDF(b)
        try strokeWidths()
        b.selectTint(0,marker:true)
        try check(p.tool == .yellow && !p.tool.canAnswer && p.pencil is PKInkingTool,"black marker cannot act as black pen")
        b.select(.black)
        b.selectTint(InkPalette.navy,marker:false)
        try check(p.tool == .custom && !p.tool.canAnswer,"navy pen remains ink")
        b.select(.sky)
        try check(p.tool.canAnswer && p.bank.selected==InkPalette.sky,"answer pen restored")
    }
    // Same glyphs at normal size, under a sharpened zoom crop, from saved
    // PencilKit data, and in the shared PDF. No changes to the answer model.
    private func markerProof(_ b:BoardController,_ tile:PaperTile,zoom:Bool) async throws {
        guard let s=b.paper,let bytes=b.renderer?.source,let canvas=tile.canvas,
              canvas.drawing.strokes.isEmpty else {throw StudyError("marker test page")}
        let prefix=zoom ? "06":"02"
        if zoom {
            await snap(prefix+"-marker-before")
            try await markerCaps(b,tile,canvas)
        }
        let samples:[(CGFloat,Int,CGFloat)]=[(132,InkPalette.yellow,0.25),(155,InkPalette.yellow,0.42),
            (199,InkPalette.yellow,0.42),(199,InkPalette.yellow,0.42),(226,InkPalette.green,0.42),
            (253,InkPalette.violet,0.42),(280,InkPalette.yellow,0.70)]
        let strokes=samples.map { y,rgb,alpha -> PKStroke in
            let ink=PKInk(.marker,color:UIColor(rgb:rgb).withAlphaComponent(alpha))
            return InkCodec.stroke([68,248,447].map{CGPoint(x:$0,y:y)},pen:.yellow,width:20,ink:ink)
        }
        let drawing=PKDrawing(strokes:strokes)
        defer {tile.apply(PKDrawing())}
        tile.apply(drawing)
        await snap(prefix+"-marker-text")
        try check(canvas.drawing.strokes.count==samples.count,"marker comparison strokes")
        if zoom {return}
        let saved=try PKDrawing(data:drawing.dataRepresentation())
        tile.apply(PKDrawing())
        await delay(80)
        tile.apply(saved)
        await snap(prefix+"-marker-restored")
        let sheets=[PKDrawing(),saved].map{WrittenPage(tile,s,show:false,ink:$0)}
        let url=reportFolder.appendingPathComponent("contrast.pdf")
        try await Task.detached {try WrittenPage.write(sheets,from:bytes,to:url)}.value
        try check(CGPDFDocument(url as CFURL)?.numberOfPages==2,"unmarked and highlighted PDF pair")
    }
    private func markerCaps(_ b:BoardController,_ tile:PaperTile,_ pad:PKCanvasView) async throws {
        let prefs=PenSettings(UserDefaults(suiteName:"ink.cap.proof")!)
        prefs.pick(InkPalette.yellow,marker:true)
        prefs.millimetres=3.3
        prefs.opacity=0.42
        let start=CGPoint(x:82,y:155),end=CGPoint(x:285,y:155)
        let line=HeldLine(start,end,zoom:b.effectiveScale)
        let guide=RulerPreview(line:line,tile:tile,pad:pad,prior:PKDrawing(),pens:prefs,scale:b.effectiveScale)
        let ink=guide.committed
        await snap("caps-held")
        guide.hide()
        let saved=PKDrawing(strokes:[ink])
        let exported=InkCodec.encode(saved,size:tile.size)
        let decoded=try PKDrawing(data:saved.dataRepresentation())
        let portable=InkCodec.decode(InkPage(page:1,strokes:exported.1,pencilKit:nil,projection:2),size:tile.size)
        defer {tile.apply(PKDrawing())}
        for (key,example) in [("lift",saved),("restored",decoded),("vector",portable)] {
            guard example.strokes.count==1,let value=example.strokes.first,
                  value.ink.inkType == .marker,let mask=value.mask else {throw StudyError("missing marker edge "+key)}
            let segments=InkCodec.lines(example,size:tile.size)
            try check(segments.count==1 && segments.first?.points.first==820 &&
                      segments.first?.points.dropLast().last==2850,"unbroken visible marker from start to tip "+key)
            let box=mask.cgPath.boundingBoxOfPath.applying(value.transform)
            let mid=CGPoint(x:box.midX,y:box.midY)
            let local=value.transform.inverted()
            let corner=CGPoint(x:box.minX+0.5,y:box.minY+0.5)
            try check(abs(box.height-prefs.width)<0.15 && abs(box.midY-start.y)<0.2 &&
                      abs(box.midX-(start.x+end.x)/2)<0.2 && abs(box.width-(end.x-start.x+prefs.width))<0.25 &&
                      mask.contains(mid.applying(local)) && !mask.contains(corner.applying(local)),
                      "round marker footprint "+key)
            tile.apply(example)
            await snap("caps-"+key)
        }
        // Remove a strip between two visible sections, then use only the
        // vector backup. Neither a missing segment nor a bridged gap is OK.
        let cut=UIBezierPath(rect:CGRect(x:-9,y:-5,width:89,height:10))
        cut.append(UIBezierPath(rect:CGRect(x:120,y:-5,width:92,height:10)))
        let pieces=PKStroke(ink:ink.ink,path:ink.path,transform:ink.transform,mask:cut)
        let rows=InkCodec.lines(PKDrawing(strokes:[pieces]),size:tile.size)
        try check(rows.count==2 && rows[0].points.first==820 && rows[1].points.dropLast().last==2850 &&
                  rows[0].points[2]<1620 && rows[1].points[0]>2020,"portable marker respects erased gap")
        // A line which doubles back outside its endpoints is still freehand.
        let crossing=InkCodec.stroke([start,end,CGPoint(x:104,y:155)],pen:.yellow,width:15)
        try check(crossing.mask==nil,"unclipped marker reversal")
    }
    // Render through the release path and the portable fallback. Separate
    // sheets let the reviewer compare pigment and opacity after round trips.
    private func colorPDF(_ b:BoardController) async throws {
        guard let tile=b.tiles.first,let s=b.paper,let bytes=b.renderer?.source else {throw StudyError("colour export")}
        let rgbs=InkPalette.base(false)+InkPalette.base(true)+[0x091f32,0xb51ba4,0x087046,0x394ac9,0x000005]
        var strokes=[PKStroke]()
        for (i,rgb) in rgbs.enumerated() {
            for (j,alpha) in [CGFloat(1),0.15,0.42,0.7].enumerated() {
                let y=105+i*93,x=128+232*j
                let ink=PKInk(j==0 ? .monoline:.marker,color:UIColor(rgb:rgb).withAlphaComponent(alpha))
                let line=[CGPoint(x:x-94,y:y),CGPoint(x:x,y:y),CGPoint(x:x+94,y:y)]
                strokes.append(InkCodec.stroke(line,pen:j==0 ? .custom:.yellow,width:j==0 ? 6:17,ink:ink))
            }
        }
        let encoded=InkCodec.encode(PKDrawing(strokes:strokes),size:tile.size)
        let sheets=[encoded.0,""].map { encodedData ->WrittenPage in
            let v=InkPage(page:tile.page,strokes:encoded.1,pencilKit:encodedData,projection:2)
            return WrittenPage(tile,s,show:false,ink:InkCodec.decode(v,size:tile.size))
        }
        let url=reportFolder.appendingPathComponent("colors.pdf")
        try await Task.detached {try WrittenPage.write(sheets,from:bytes,to:url)}.value
        try check(encoded.1.count==48 && CGPDFDocument(url as CFURL)?.numberOfPages==2,"native and portable pigment proof sheets")
    }
    // One row per physical width. Use a transparent background to sample
    // actual coverage, including antialiasing, independent of the paper.
    private func strokeWidths() throws {
        let pen:[CGFloat]=[0.6,0.8,0.95,1.25,1.43,1.67,1.9,2.1,2.4,2.8,3.33,4,5,6]
        let marker:[CGFloat]=[5,6,8,9.05,11,12.86,15,15.71,17,20,23,25.71,29.52,32]
        for (kind,values) in [(Pen.black,pen),(Pen.yellow,marker)] {
            var previous:CGFloat=0
            for w in stride(from:kind.limits.lowerBound,through:kind.limits.upperBound,by:0.01) {
                let diameter=InkCodec.pointSize(w,kind:kind.kind)
                let recovered=InkCodec.paperWidth(diameter,kind:kind.kind)
                guard diameter>previous && abs(w-recovered)<0.00001 else {
                    try check(false,"width round trip "+kind.rawValue)
                    return
                }
                previous=diameter
            }
            try check(previous>0,"continuous nib sizes "+kind.rawValue)
            let ink=PKInk(kind.kind,color:UIColor.black)
            // Sample the same stroke after rotations. Check visible coverage
            // against the horizontal reference, including the marker texture.
            var turns=[PKStroke]()
            for n in 0..<12 {
                let theta=CGFloat(n) * .pi / 12
                let x=CGFloat(n%4)*200+100,y=CGFloat(n/4)*200+100
                let dx=68*cos(theta),dy=68*sin(theta)
                let line=HeldLine(CGPoint(x:x-dx,y:y-dy),CGPoint(x:x+dx,y:y+dy),zoom:1)
                turns.append(line.stroke(kind.normal,ink:ink))
            }
            let turnBox=CGRect(x:0,y:0,width:800,height:600)
            let rotation=PKDrawing(strokes:turns)
            let saved=InkCodec.encode(rotation,size:turnBox.size)
            let archive=try PKDrawing(data:rotation.dataRepresentation())
            let flat=InkPage(page:1,strokes:saved.1,pencilKit:nil,projection:2)
            let restored=InkCodec.decode(flat,size:turnBox.size)
            for (suffix,record) in [("",rotation),("-saved",archive),("-vector",restored)] {
                let label="angles-"+kind.rawValue+suffix
                try check(record.strokes.count==12,label+" stroke count")
                for (a,b) in zip(record.strokes,turns) {
                    guard let f=a.path.first,let l=a.path.last,let bf=b.path.first,let bl=b.path.last else {
                        throw StudyError("missing angle points")
                    }
                    let start=f.location.applying(a.transform), end=l.location.applying(a.transform)
                    let from=bf.location.applying(b.transform), to=bl.location.applying(b.transform)
                    if hypot(start.x-from.x,start.y-from.y)>0.18 || hypot(end.x-to.x,end.y-to.y)>0.18 {
                        throw StudyError("shifted angle "+label)
                    }
                }
                let angles=record.image(from:turnBox,scale:3)
                try angles.pngData()?.write(to:reportFolder.appendingPathComponent(label+".png"))
            }
            let strideY=72
            let box=CGRect(x:0,y:0,width:160,height:strideY*values.count)
            var strokes=[PKStroke]()
            for (i,w) in values.enumerated() {
                let y=i*strideY+strideY/2
                let start=CGPoint(x:22,y:y),end=CGPoint(x:138,y:y)
                let stroke=HeldLine(start,end,zoom:1).stroke(w,ink:ink)
                strokes.append(stroke)
                let middle=stroke.path[stroke.path.count/2]
                note("nib","\(kind.rawValue) \(i) \(w) \(middle.size.width) \(stroke.renderBounds.height)")
            }
            let drawing=PKDrawing(strokes:strokes)
            let encoded=InkCodec.encode(drawing,size:box.size)
            let portable=InkPage(page:1,strokes:encoded.1,pencilKit:nil,projection:2)
            let v=InkCodec.decode(portable,size:box.size)
            try check(v.strokes.count==values.count && encoded.1.count==values.count &&
                      zip(encoded.1,values).allSatisfy{abs($0.0.width-$0.1)<0.015},"full width range "+kind.rawValue)
            for (name,item) in [("native",drawing),("portable",v)] {
                let image=item.image(from:box,scale:4)
                let url=reportFolder.appendingPathComponent("nib-"+kind.rawValue+"-"+name+".png")
                try image.pngData()?.write(to:url)
            }
        }
    }
    // Canvas revisions can differ after replacing a set of strokes on a
    // live branch. Compare every point of these unmasked test strokes, their
    // tools and transforms, and check a full save/restore as well.
    private func checkInk(_ drawing:PKDrawing,_ expected:PKDrawing,_ name:String)throws {
        try check(drawing.strokes.count==expected.strokes.count,name+" stroke count")
        for (a,b) in zip(drawing.strokes,expected.strokes) {
            guard a.ink.inkType==b.ink.inkType,
                  a.ink.color.inkComponents?.rgb==b.ink.color.inkComponents?.rgb,
                  a.ink.color.inkComponents?.alpha==b.ink.color.inkComponents?.alpha,
                  a.transform==b.transform,a.mask==nil,b.mask==nil,
                  a.path.count==b.path.count else {throw StudyError(name+" tool, mask or transform")}
            for (p,q) in zip(a.path,b.path) {
                guard p.location==q.location,p.size==q.size,p.force==q.force,
                      p.opacity==q.opacity,p.azimuth==q.azimuth,p.altitude==q.altitude,
                      p.timeOffset==q.timeOffset else {throw StudyError(name+" changed path")}
            }
        }
        note("trace",name+" ink and all points unchanged")
    }
    private func exerciseEdit(_ b:BoardController,_ tile:PaperTile) async throws {
        guard let pad=tile.canvas,let original=b.drawings[tile.page] else {throw StudyError("no ink")}
        b.useMode(.lasso)
        try check(pad.tool is PKLassoTool && !pad.isUserInteractionEnabled,"one lasso gesture owner")
        guard let second=b.tiles.dropFirst().first,second.page != tile.page else {throw StudyError("two-page lasso fixture missing")}
        try await exerciseLasso(b,tile)
        b.useMode(.pan)
        try check(!pad.isUserInteractionEnabled && b.paperArea.panGestureRecognizer.allowedTouchTypes.contains(NSNumber(value:UITouch.TouchType.pencil.rawValue)),"pencil pan")
        b.select(.black)
        b.toggleInk()
        try check(pad.isHidden && b.drawings[tile.page]==original,"hide ink non-destructively")
        b.toggleInk()
        b.pens.markerOnly=true;b.select(.eraser)
        await delay(130)
        try check(pad.drawing.strokes.count==1 && pad.drawing.strokes.first?.ink.inkType == .marker,"marker only")
        pad.drawing=PKDrawing()
        tile.capture()
        try check(b.drawings[tile.page]?.strokes.count==1 && b.drawings[tile.page]?.strokes.first?.ink.inkType != .marker,"untouched pen")
        b.travel(redo:false)
        b.pens.markerOnly=false;b.select(.black)
        await delay(160)
        note("trace","Marker restoration · visible \(!pad.isHidden) · revision \(b.drawings[tile.page]==original) · mirror \(pad.drawing==original)")
        try check(!pad.isHidden && b.drawings[tile.page]==original,"undo isolated marker edit retains stored revision")
        try checkInk(pad.drawing,original,"undo marker visible")
        let copy=try PKDrawing(data:pad.drawing.dataRepresentation())
        let baseline=try PKDrawing(data:original.dataRepresentation())
        try checkInk(copy,baseline,"undo marker after archive")
        note("trace","Drawing, visibility, hand, toolbox, eraser isolation, finishing checks passed")
    }
    private func testPalette(_ b:BoardController) async throws {
        let safe=b.view.safeAreaLayoutGuide.layoutFrame.insetBy(dx:9,dy:9)
        var checks=0
        for x in 0...8 {for y in 0...10 {
            let t=CGPoint(x:safe.minX+safe.width*CGFloat(x)/8,y:safe.minY+safe.height*CGFloat(y)/10)
            guard let p=PaletteLayout.fit(near:t,in:safe) else {throw StudyError("palette placement")}
            for color in [false,true] {for i in 0..<(color ? 4:6) {
                let c=p.slot(i,color:color)
                if !safe.insetBy(dx:24,dy:24).contains(c){throw StudyError("clipped")}
                checks+=1
            }}
        }}
        try check(checks==990,"990 palette positions")
        b.squeeze(at:CGPoint(x:b.view.bounds.midX+70,y:b.view.bounds.midY))
        await snap("03-wheel")
        let button=b.wheel?.subviews.compactMap{$0 as? UIButton}.first{$0.accessibilityIdentifier=="squeeze.color.sky"}
        button?.sendActions(for:.touchUpInside)
        try check(b.wheel==nil && b.pens.tool == .sky,"palette click")
        b.squeeze(at:CGPoint(x:2,y:40));await snap("04-corner")
        b.squeeze(at:nil)
        try check(b.wheel==nil,"squeeze dismissal")
    }
    private func matchAll(_ tile:PaperTile)throws {
        let items=tile.anchors
        var cases=0
        for anchor in items {
            for zoom:CGFloat in [0.68,1,1.67,2.25,4.5] {
                let p=anchor.center(tile.size)
                func hit(_ path:[CGPoint],_ ms:Double=0.12) -> OptionAnchor? {
                    AnswerGesture.match(items,points:path,duration:ms,size:tile.size,scale:zoom)
                }
                let tick=[CGPoint(x:p.x-4/zoom,y:p.y-3/zoom),p,CGPoint(x:p.x+7/zoom,y:p.y-10/zoom)]
                guard hit([p])==anchor,hit([p],0.65)==nil,hit(tick)==(anchor.choice==0 ? nil:anchor),
                      hit([p,CGPoint(x:p.x+90/zoom,y:p.y)])==nil else {throw StudyError("match \(anchor) \(zoom)")}
                cases+=4
            }
        }
        let a=items[1],c=a.center(tile.size)
        let clone=OptionAnchor(n:a.n,choice:a.choice+1,page:a.page,x:a.x+0.001,y:a.y,w:a.w,h:a.h)
        try check(AnswerGesture.target([a,clone],c,size:tile.size,scale:1)==nil,"avoid ambiguous marks")
        let sm=CGSize(width:1000,height:1414)
        let narrow=[OptionAnchor(n:5,choice:1,page:1,x:0.1,y:0.10,w:0.013,h:0.009),
                    OptionAnchor(n:5,choice:3,page:1,x:0.1,y:0.11,w:0.013,h:0.009)]
        func mark(_ dx:CGFloat,_ dy:CGFloat)->OptionAnchor? {
            let center=narrow[1].center(sm)
            let tick=[CGPoint(x:center.x-4/0.728,y:center.y-3/0.728),center,
                      CGPoint(x:center.x+dx/0.728,y:center.y+dy/0.728)]
            return AnswerGesture.match(narrow,points:tick,duration:0.2,size:sm,scale:0.728)
        }
        try check(mark(7,-9)==narrow[1] && mark(3,-10)==nil,"tight rows and crossing check")
        try check(cases>=1000,"\(cases) hit, check, hold and line cases")
    }
}
#endif

import UIKit
import WebKit

struct StudyError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

@MainActor
protocol StudyBridge: AnyObject {
    func call(_ ticket: String, _ operation: String, _ payload: [String:Any]) async throws -> String
}

final class StudyController: UIViewController, WKNavigationDelegate, WKUIDelegate, StudyBridge, UIDocumentPickerDelegate {
    private let assets = StudyAssets()
    private var host: BundleHost?
    private var usesLegacy: Bool?
    private let originKey = "yu.pencil.library.origin"
    private var navigation: WKNavigation?
    private var startupStage = "S10"
    private let messenger = Messenger()
    private var web: WKWebView!
    #if SIM_CHECK
    var simWeb:WKWebView {web}
    #endif
    private var attempt = 0
    private var finished = false
    private var failed = false
    private let cover = UIView()
    private let hint = UILabel()
    private let retry = UIButton(type: .system)
    private var openFile: OutgoingFile?
    private var exportReply: ((Any?,String?) -> Void)?
    private var exportURL: URL?
    private(set) var activeTicket: String?
    #if SIM_CHECK
    var didTest = false
    // Process-local so a replacement controller cannot erase the first loss.
    // An explicit UI test relaunch starts a fresh process.
    private static var roundStarts=0
    private static var roundLoss:String?
    private var observingRound:Bool {
        let args=ProcessInfo.processInfo.arguments
        return args.contains("-FingerTests") && args.contains("-RecordedRounds") && args.contains("-RecordedLandscape")
    }
    var roundHostLost:Bool {observingRound && Self.roundLoss != nil}
    private func observeRoundHost(_ event:String,loss:Bool=false) {
        guard observingRound else {return}
        if event=="connect" {Self.roundStarts+=1}
        if Self.roundLoss==nil && (loss || Self.roundStarts>1) {
            Self.roundLoss=(event=="connect" && attempt==0) ? "controller":event
        }
        let stamp="round-host-\(Self.roundLoss ?? "intact")-\(Self.roundStarts)-\(event)"
        if roundHostLost {
            // Visible in the failure hierarchy even if the page has gone away.
            view.window?.accessibilityIdentifier=stamp
            web.accessibilityIdentifier=stamp
        }
        note("touch",stamp)
    }
    func webView(_ webView:WKWebView,didStartProvisionalNavigation navigation:WKNavigation!) {
        observeRoundHost("navigation",loss:didTest)
    }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!) {
        observeRoundHost("finished")
    }
    #endif

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        view.tintColor = .label
        OutgoingFile.cleanup()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.setURLSchemeHandler(assets, forURLScheme: StudyAssets.scheme)
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.allowsInlineMediaPlayback = true
        config.suppressesIncrementalRendering = false
        config.dataDetectorTypes = []
        let controller = config.userContentController
        messenger.owner = self
        controller.addScriptMessageHandler(messenger, contentWorld: .page, name: "yuPad")
        let stamp = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
        let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? ""
        let js = "try{if(!localStorage.getItem('yu-study:appearance'))localStorage.setItem('yu-study:appearance','light')}catch{};Object.defineProperty(window,'yuDevice',{value:Object.freeze({platform:'iPad',releaseEvent:true,version:'\(stamp)',build:'\(build)'})});document.documentElement?.setAttribute('data-yu-device','ipad');"
        let progress = """
        ;(()=>{const signal=stage=>window.webkit.messageHandlers.yuPad.postMessage({action:'startup',stage}).catch(()=>{});
        signal('S21');
        addEventListener('error',e=>signal(e.target?.tagName==='SCRIPT'?'S24':'S25'),true);
        addEventListener('unhandledrejection',()=>signal('S26'));
        addEventListener('DOMContentLoaded',()=>signal('S22'),{once:true});
        })();
        """
        controller.addUserScript(WKUserScript(source: js + progress, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.alwaysBounceHorizontal = false
        web.isOpaque = false
        web.backgroundColor = .clear
        web.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(web)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: safe.topAnchor), web.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: safe.leadingAnchor),web.trailingAnchor.constraint(equalTo: safe.trailingAnchor)])
        loading()
        NotificationCenter.default.addObserver(self, selector: #selector(activated), name: UIApplication.didBecomeActiveNotification, object: nil)
        connect()
    }
    func moveReader(to destination:UIView?){
        let target=destination ?? view!
        guard web.superview !== target else {return}
        web.removeFromSuperview()
        target.insertSubview(web,at:0)
        let guide=target.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo:guide.topAnchor),web.bottomAnchor.constraint(equalTo:guide.bottomAnchor),
            web.leadingAnchor.constraint(equalTo:guide.leadingAnchor),web.trailingAnchor.constraint(equalTo:guide.trailingAnchor)])
        target.layoutIfNeeded()
    }
    private func loading() {
        cover.backgroundColor = .systemBackground
        cover.frame = view.bounds
        cover.autoresizingMask = [.flexibleWidth,.flexibleHeight]
        view.addSubview(cover)
        let word = UILabel()
        word.text = "Yu: study"
        word.font = .systemFont(ofSize: 26, weight: .bold)
        hint.font = .systemFont(ofSize: 15)
        hint.textColor = .secondaryLabel
        hint.numberOfLines = 0
        hint.textAlignment = .center
        retry.setTitle("다시 열기", for: .normal)
        retry.addTarget(self, action: #selector(connect), for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [word,hint,retry])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        cover.addSubview(stack)
        NSLayoutConstraint.activate([stack.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: cover.centerYAnchor),stack.widthAnchor.constraint(lessThanOrEqualTo: cover.widthAnchor, multiplier: 0.8)])
    }
    @objc private func activated() {
        #if SIM_CHECK
        observeRoundHost(failed ? "active-after-failure":"active")
        #endif
        if failed && presentedViewController == nil { connect() }
    }
    @objc private func connect() {
        guard activeTicket == nil else { return }
        #if SIM_CHECK
        observeRoundHost("connect")
        #endif
        finished = false
        failed = false
        attempt += 1
        let current = attempt
        hint.text = nil
        retry.isHidden = true
        cover.alpha = 1
        cover.isHidden = false
        startupStage = "S10"
        guard assets.root != nil else { fail("앱 파일을 찾지 못했어요. · S01"); return }
        // Keep an existing 1.0.0 library on its original IndexedDB origin.
        // Detect it once before choosing the default for a fresh install.
        if let usesLegacy {
            loadLibrary(legacy:usesLegacy,current:current)
        } else if let value = UserDefaults.standard.string(forKey:originKey), ["bundle","legacy"].contains(value) {
            loadLibrary(legacy:value == "legacy",current:current)
        } else {
            web.configuration.websiteDataStore.fetchDataRecords(ofTypes:[WKWebsiteDataTypeIndexedDBDatabases]) { [weak self] records in
                guard let self, self.attempt == current else { return }
                let old = records.contains { $0.displayName == "127.0.0.1" || $0.displayName == BundleHost.authority }
                self.loadLibrary(legacy:old,current:current)
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now()+14) { [weak self] in
            guard let self, self.attempt == current, !self.finished, !self.failed else { return }
            self.fail("서재를 여는 데 시간이 걸리고 있어요. · \(self.startupStage)\n기존 자료를 유지한 채 다시 열 수 있어요.")
        }
    }
    private func loadLibrary(legacy:Bool,current:Int) {
        guard let root = assets.root else { return }
        usesLegacy = legacy
        if !legacy {
            startupStage = "S20"
            navigation = web.load(URLRequest(url:StudyAssets.home,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:20))
            return
        }
        startupStage = "S11"
        if host == nil { host = BundleHost(root:root) }
        host?.start { [weak self] ready in
            guard let self, self.attempt == current else { return }
            guard ready else { self.fail("기존 서재에 연결할 수 없어요. · S12"); return }
            self.startupStage = "S13"
            self.navigation = self.web.load(URLRequest(url:BundleHost.home,cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:20))
        }
    }
    private func owns(_ url: URL?) -> Bool {
        usesLegacy == true ? BundleHost.owns(url) : StudyAssets.owns(url)
    }
    private func fail(_ reason: String) {
        #if SIM_CHECK
        observeRoundHost("load-failed",loss:true)
        print("Boot failure", reason)
        note("boot",reason)
        web.evaluateJavaScript("[location.href,isSecureContext,typeof crypto.subtle,typeof crypto.randomUUID,typeof navigator.locks,typeof indexedDB,document.body?.innerText.slice(0,120)]") { [weak self] result,error in
            self?.note("boot",String(describing:result)+" "+String(describing:error))
        }
        #endif
        failed = true
        cover.isHidden = false
        cover.alpha = 1
        hint.text = reason
        retry.isHidden = false
    }
    private func ready() {
        UserDefaults.standard.set(usesLegacy == true ? "legacy" : "bundle",forKey:originKey)
        finished = true
        failed = false
        let c = cover
        UIView.animate(withDuration: UIAccessibility.isReduceMotionEnabled ? 0 : 0.17, animations: { c.alpha = 0 }) { _ in c.isHidden = c.alpha == 0 }
        #if SIM_CHECK
        observeRoundHost("ready",loss:didTest)
        if !didTest { didTest = true; runChecks() }
        #endif
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        let frame = action.targetFrame
        let inner = frame?.isMainFrame == false && (url?.scheme == "blob" || url?.absoluteString == "about:blank")
        decisionHandler((owns(url) && frame != nil) || inner ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if navigation === self.navigation, (error as NSError).code != NSURLErrorCancelled {
            fail("서재 화면을 불러오지 못했어요. · S30 (\((error as NSError).code))")
        }
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if navigation === self.navigation, (error as NSError).code != NSURLErrorCancelled {
            fail("서재 화면을 열지 못했어요. · S31 (\((error as NSError).code))")
        }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        #if SIM_CHECK
        observeRoundHost("wk-terminated",loss:true)
        #endif
        openFile = nil
        if activeTicket != nil {
            NotificationCenter.default.post(name: .studyHostLost, object: self)
            failed = true
        } else { connect() }
    }
    private func prompt(_ message: String, title: String, cancel: Bool, field: String? = nil, answer: @escaping (Bool,String?) -> Void) {
        let board=presentedViewController as? BoardController
        let owner:UIViewController=(board?.dock.shown==true ? board:nil) ?? self
        guard owner.presentedViewController == nil, owner.view.window != nil else { answer(false,nil); return }
        let a = UIAlertController(title: title, message: message, preferredStyle: .alert)
        if let field { a.addTextField { $0.text = field } }
        if cancel { a.addAction(UIAlertAction(title: "취소",style: .cancel) { _ in answer(false,nil) }) }
        a.addAction(UIAlertAction(title: "확인",style: .default) { [weak a] _ in answer(true,a?.textFields?.first?.text) })
        owner.present(a,animated:true)
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        prompt(message,title:"Yu: study",cancel:false) { _,_ in completionHandler() }
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        prompt(message,title:"Yu: study",cancel:true) { ok,_ in completionHandler(ok) }
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt message: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        prompt(message,title:"Yu: study",cancel:true,field:defaultText ?? "") { ok,text in completionHandler(ok ? text : nil) }
    }

    func call(_ ticket: String, _ operation: String, _ payload: [String:Any] = [:]) async throws -> String {
        guard ticket == activeTicket, !failed else { throw StudyError("학습 기록을 다시 연결해야 해요.") }
        var args: [String:Any] = ["token": ticket,"op":operation,"data":payload]
        if operation=="inkBatch",let json=payload["batchJSON"] as? String {args["data"]=json}
        let code = "return await window.yuStudyPadDispatch(token,op,data)"
        let v = try await web.callAsyncJavaScript(code, arguments: args, in: nil, contentWorld: .page)
        guard let result = v as? String else { throw StudyError("응답을 확인할 수 없어요.") }
        if result.hasPrefix("!:") { throw StudyError(String(result.dropFirst(2))) }
        return result
    }
    func leaveBoard(_ token: String, action: String, discardScope:String?) {
        guard activeTicket == token else { return }
        Task { [weak self] in
            guard let self else { return }
            defer {
                self.activeTicket = nil
                if self.failed { self.connect() }
                else if action=="omissions" {self.web.evaluateJavaScript("window.dispatchEvent(new Event('yu-board-closed'))",completionHandler:nil)}
            }
            var args:[String:Any]=["action":action]
            if let discardScope {args["scope"]=discardScope;args["discard"]=true}
            do { _ = try await self.call(token, "leave", args) }
            catch { if !self.failed { self.prompt(error.localizedDescription, title:"서재",cancel:false) { _,_ in } } }
        }
    }
    fileprivate func receive(_ message: WKScriptMessage, reply: @escaping (Any?,String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.webView === web, owns(message.frameInfo.request.url),
              let body = message.body as? [String:Any], let op = body["action"] as? String else {
            reply(nil,"허용되지 않은 요청이에요."); return
        }
        #if SIM_CHECK
        // A same-document departure may remove the original AX button entirely.
        if op=="roundProbeLoss",observingRound,let reason=body["reason"] as? String,
           ["route","pagehide","tap","confirmation"].contains(reason) {
            observeRoundHost("reader-"+reason,loss:true)
            reply("observed",nil)
            return
        }
        #endif
        do {
            switch op {
            case "startup":
                if !finished, let stage = body["stage"] as? String,
                   ["S21","S22","S24","S25","S26"].contains(stage), stage >= startupStage {
                    startupStage = stage
                }
            case "ready": ready()
            case "theme":
                overrideUserInterfaceStyle = body["dark"] as? Bool == true ? .dark : .light
            case "forgetRound":
                // The archive transaction committed. Drop only the two
                // device-local values owned by this original paper attempt.
                guard let scope=body["scope"] as? String,!scope.isEmpty,scope.utf8.count<=1024,
                      let hash=body["hash"] as? String,hash.utf8.count==64,hash.allSatisfy({ $0.isHexDigit }) else {
                    throw StudyError("풀이 회차를 확인하세요.")
                }
                let defaults=UserDefaults.standard
                defaults.removeObject(forKey:"yu.exam120.\(scope).\(hash)")
                defaults.removeObject(forKey:"yu.pen.position."+scope)
            case "open":
                guard activeTicket == nil, presentedViewController == nil,
                      let ticket = body["ticket"] as? String, UUID(uuidString:ticket) != nil else {
                    throw StudyError("열려 있는 화면을 닫고 다시 시도해 주세요.")
                }
                activeTicket = ticket
                openBoard(ticket)
            case "guide":
                if let ticket=body["ticket"] as? String,ticket==activeTicket,
                   let board=presentedViewController as? BoardController,let expanded=body["expanded"] as? Bool {
                    board.dock.setGuide(expanded)
                }
            case "export":
                guard exportReply == nil, openFile == nil else { throw StudyError("이전 저장을 마친 뒤 다시 시도해 주세요.") }
                openFile = try OutgoingFile(body)
            case "chunk": 
                guard let file = openFile else { throw StudyError("다시 저장해 주세요.") }
                try file.append(body)
            case "abort": openFile = nil
            case "save":
                guard let file = openFile, presentedViewController == nil else { throw StudyError("저장 화면을 열 수 없어요.") }
                let url = try file.finish()
                openFile = nil
                exportURL = url
                exportReply = reply
                if body["share"] as? Bool == true {
                    let sheet = UIActivityViewController(activityItems:[url],applicationActivities:nil)
                    sheet.popoverPresentationController?.sourceView = view
                    sheet.popoverPresentationController?.sourceRect = CGRect(x:view.bounds.midX,y:view.safeAreaInsets.top+16,width:1,height:1)
                    sheet.completionWithItemsHandler = { [weak self] _,ok,_,_ in self?.exportEnded(ok) }
                    present(sheet,animated:true)
                } else {
                    let picker = UIDocumentPickerViewController(forExporting:[url],asCopy:true)
                    picker.delegate = self
                    present(picker,animated:true)
                }
                return
            default: throw StudyError("알 수 없는 요청이에요.")
            }
            reply(true,nil)
        } catch {
            if ["save","chunk"].contains(op) { openFile = nil }
            reply(nil,error.localizedDescription)
        }
    }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) { exportEnded(false) }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { exportEnded(!urls.isEmpty) }
    private func exportEnded(_ done: Bool) {
        let response = exportReply
        exportReply = nil
        if let file = exportURL { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        exportURL = nil
        response?(done,nil)
    }
}

extension Notification.Name {
    static let studyHostLost = Notification.Name("YuStudyHostUnavailable")
}

private final class Messenger: NSObject, WKScriptMessageHandlerWithReply {
    weak var owner: StudyController?
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?,String?) -> Void) {
        guard let owner else { replyHandler(nil, "다시 열어 주세요."); return }
        owner.receive(message,reply:replyHandler)
    }
}

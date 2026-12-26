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
    private let host = BundleHost()
    private let messenger = Messenger()
    private var web: WKWebView!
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
    #endif

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        view.tintColor = .label
        OutgoingFile.cleanup()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.allowsInlineMediaPlayback = true
        config.suppressesIncrementalRendering = false
        config.dataDetectorTypes = []
        let controller = config.userContentController
        messenger.owner = self
        controller.addScriptMessageHandler(messenger, contentWorld: .page, name: "yuPad")
        let stamp = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
        let js = "try{if(!localStorage.getItem('yu-study:appearance'))localStorage.setItem('yu-study:appearance','light')}catch{};Object.defineProperty(window,'yuDevice',{value:Object.freeze({platform:'iPad',version:'\(stamp)'})});document.documentElement?.setAttribute('data-yu-device','ipad');"
        controller.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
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
        if failed && presentedViewController == nil { connect() }
    }
    @objc private func connect() {
        guard activeTicket == nil else { return }
        finished = false
        failed = false
        attempt += 1
        let current = attempt
        hint.text = nil
        retry.isHidden = true
        cover.alpha = 1
        cover.isHidden = false
        host.start { [weak self] ready in
            guard let self, self.attempt == current else { return }
            if ready {
                self.web.load(URLRequest(url: BundleHost.home, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20))
            } else { self.fail("기기의 학습 자료를 열 수 없어요.\n잠시 후 다시 시도해 주세요.") }
        }
        DispatchQueue.main.asyncAfter(deadline: .now()+14) { [weak self] in
            guard let self, self.attempt == current, !self.finished else { return }
            self.fail("서재를 여는 데 시간이 걸리고 있어요.\n기존 자료를 유지한 채 다시 열 수 있어요.")
        }
    }
    private func fail(_ reason: String) {
        #if SIM_CHECK
        print("Boot failure", reason)
        #endif
        failed = true
        cover.isHidden = false
        cover.alpha = 1
        hint.text = reason
        retry.isHidden = false
    }
    private func ready() {
        finished = true
        failed = false
        let c = cover
        UIView.animate(withDuration: UIAccessibility.isReduceMotionEnabled ? 0 : 0.17, animations: { c.alpha = 0 }) { _ in c.isHidden = c.alpha == 0 }
        #if SIM_CHECK
        if !didTest { didTest = true; runChecks() }
        #endif
    }
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        let frame = action.targetFrame
        let inner = frame?.isMainFrame == false && (url?.scheme == "blob" || url?.absoluteString == "about:blank")
        decisionHandler((BundleHost.owns(url) && frame != nil) || inner ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { fail("서재를 불러오지 못했어요.\n기록은 기기에 남아 있어요.") }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        openFile = nil
        if activeTicket != nil {
            NotificationCenter.default.post(name: .studyHostLost, object: self)
            failed = true
        } else { connect() }
    }
    private func prompt(_ message: String, title: String, cancel: Bool, field: String? = nil, answer: @escaping (Bool,String?) -> Void) {
        guard presentedViewController == nil, view.window != nil else { answer(false,nil); return }
        let a = UIAlertController(title: title, message: message, preferredStyle: .alert)
        if let field { a.addTextField { $0.text = field } }
        if cancel { a.addAction(UIAlertAction(title: "취소",style: .cancel) { _ in answer(false,nil) }) }
        a.addAction(UIAlertAction(title: "확인",style: .default) { [weak a] _ in answer(true,a?.textFields?.first?.text) })
        present(a,animated: true)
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
        let args: [String:Any] = ["token": ticket,"op":operation,"data":payload]
        let code = "return await window.yuStudyPadDispatch(token,op,data)"
        let v = try await web.callAsyncJavaScript(code, arguments: args, in: nil, contentWorld: .page)
        guard let result = v as? String else { throw StudyError("응답을 확인할 수 없어요.") }
        if result.hasPrefix("!:") { throw StudyError(String(result.dropFirst(2))) }
        return result
    }
    func leaveBoard(_ token: String, action: String) {
        guard activeTicket == token else { return }
        Task { [weak self] in
            guard let self else { return }
            defer {
                self.activeTicket = nil
                if self.failed { self.connect() }
            }
            do { _ = try await self.call(token, "leave", ["action":action]) }
            catch { if !self.failed { self.prompt(error.localizedDescription, title:"서재",cancel:false) { _,_ in } } }
        }
    }
    fileprivate func receive(_ message: WKScriptMessage, reply: @escaping (Any?,String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.webView === web, BundleHost.owns(message.frameInfo.request.url),
              let body = message.body as? [String:Any], let op = body["action"] as? String else {
            reply(nil,"허용되지 않은 요청이에요."); return
        }
        do {
            switch op {
            case "ready": ready()
            case "theme":
                overrideUserInterfaceStyle = body["dark"] as? Bool == true ? .dark : .light
            case "open":
                guard activeTicket == nil, presentedViewController == nil,
                      let ticket = body["ticket"] as? String, UUID(uuidString:ticket) != nil else {
                    throw StudyError("열려 있는 화면을 닫고 다시 시도해 주세요.")
                }
                activeTicket = ticket
                openBoard(ticket)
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

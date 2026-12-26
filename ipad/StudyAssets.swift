import WebKit
import Darwin

/// Serve the immutable, packaged study interface in-process. No DNS, port,
/// network interface or permission is required for a new library.
@MainActor
final class StudyAssets: NSObject, WKURLSchemeHandler {
    static let scheme = "yustudy"
    static let home = URL(string:"yustudy://localhost/yu-study/")!
    static func owns(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme == scheme && url.host == home.host && url.port == nil &&
            url.user == nil && url.password == nil &&
            (url.path == "/yu-study" || url.path.hasPrefix("/yu-study/"))
    }
    // Container launches may give Bundle.main to the outer application. Only
    // look in the current application and in the image containing this code.
    static func findRoot() -> URL? {
        let own = Bundle(for: StudyController.self)
        var images = [own.resourceURL, own.bundleURL, Bundle.main.resourceURL, Bundle.main.bundleURL,
                      Bundle.main.executableURL?.deletingLastPathComponent()]
        var info = Dl_info()
        if dladdr(#dsohandle, &info) != 0, let ptr = info.dli_fname {
            images.insert(URL(fileURLWithPath:String(cString:ptr)).deletingLastPathComponent(), at:0)
        }
        for image in images.compactMap({ $0 }) {
            let root = image.appendingPathComponent("Web",isDirectory:true).standardizedFileURL
            let index = root.appendingPathComponent("index.html")
            if let html = try? String(contentsOf:index,encoding:.utf8), html.contains("yu-study-build") {
                return root
            }
        }
        return nil
    }
    let root = StudyAssets.findRoot()
    private let mime = ["js":"application/javascript; charset=utf-8","mjs":"application/javascript; charset=utf-8",
        "html":"text/html; charset=utf-8","css":"text/css; charset=utf-8","json":"application/json",
        "wasm":"application/wasm","png":"image/png","woff2":"font/woff2","txt":"text/plain; charset=utf-8",
        "webmanifest":"application/manifest+json","svg":"image/svg+xml","pdf":"application/pdf"]

    func file(for url: URL) -> URL? {
        guard Self.owns(url), let root,
              let path = URLComponents(url:url,resolvingAgainstBaseURL:false)?.percentEncodedPath.removingPercentEncoding,
              path.hasPrefix("/yu-study/"), !path.contains("\\"), !path.contains("\0") else { return nil }
        let sub = String(path.dropFirst("/yu-study/".count))
        guard !sub.hasPrefix("/"), !sub.split(separator:"/").contains(where: { $0.hasPrefix(".") }) else { return nil }
        let file = root.appendingPathComponent(sub.isEmpty ? "index.html" : sub).standardizedFileURL
        guard file.path.hasPrefix(root.path+"/"), file.lastPathComponent != "sw.js" else { return nil }
        return file
    }
    // Small static files are mapped and delivered in a single main-actor turn.
    // No background completion can run after WebKit cancels a task.
    private var sending = Set<ObjectIdentifier>()
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let req = task.request
        guard let url = req.url, let file = file(for:url),
              req.httpMethod == "GET" || req.httpMethod == "HEAD",
              let data = try? Data(contentsOf:file, options:.mappedIfSafe) else {
            task.didFailWithError(URLError(.fileDoesNotExist)); return
        }
        let type = mime[file.pathExtension.lowercased()] ?? "application/octet-stream"
        let policy = "default-src 'self' yustudy: blob: data:; script-src 'self' yustudy: 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' yustudy: 'unsafe-inline'; worker-src 'self' yustudy: blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'none'"
        let headers = ["Content-Type":type,"Content-Length":String(data.count),"Content-Security-Policy":policy,
                       "Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
                       "Access-Control-Allow-Origin":"*"]
        guard let response = HTTPURLResponse(url:url,statusCode:200,httpVersion:"HTTP/1.1",headerFields:headers) else {
            task.didFailWithError(URLError(.badServerResponse)); return
        }
        let id = ObjectIdentifier(task)
        sending.insert(id)
        task.didReceive(response)
        if sending.contains(id), req.httpMethod != "HEAD" { task.didReceive(data) }
        if sending.remove(id) != nil { task.didFinish() }
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        sending.remove(ObjectIdentifier(task))
    }
}

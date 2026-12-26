import Foundation
import Network

/// A stable loopback origin gives the bundled library the same IndexedDB, worker,
/// Web Crypto and blob semantics off-line. The file root is immutable code only.
/// Never listen on a LAN interface or expose a path into the user's archive.
final class BundleHost {
    static let port: UInt16 = 48173
    static let authority = "127.0.0.1:\(port)"
    static let home = URL(string: "http://\(authority)/yu-study/")!
    static func owns(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme == "http" && url.host == "127.0.0.1" && url.port == Int(port) &&
            (url.path == "/yu-study" || url.path.hasPrefix("/yu-study/")) && url.user == nil && url.password == nil
    }

    private let queue = DispatchQueue(label: "yu.study.static", qos: .userInitiated)
    private var listener: NWListener?
    private let root: URL
    init(root: URL) { self.root = root }
    private let mime = ["js":"application/javascript; charset=utf-8","mjs":"application/javascript; charset=utf-8",
        "html":"text/html; charset=utf-8","css":"text/css; charset=utf-8","json":"application/json",
        "wasm":"application/wasm","png":"image/png","woff2":"font/woff2","txt":"text/plain; charset=utf-8",
        "webmanifest":"application/manifest+json","svg":"image/svg+xml","pdf":"application/pdf"]
    private var connections = [ObjectIdentifier:NWConnection]()

    func start(_ state: @escaping (Bool) -> Void) {
        queue.async { [self] in
            if let server = listener, case .ready = server.state {
                DispatchQueue.main.async { state(true) }
                return
            }
            listener?.cancel()
            listener = nil
            do {
                let options = NWParameters.tcp
                options.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .init(rawValue: Self.port)!)
                options.allowLocalEndpointReuse = true
                let server = try NWListener(using: options)
                listener = server
                server.newConnectionHandler = { [weak self] connection in self?.serve(connection) }
                server.stateUpdateHandler = { [weak self, weak server] event in
                    guard let self, let server, self.listener === server else { return }
                    switch event {
                    case .ready: DispatchQueue.main.async { state(true) }
                    case .failed, .waiting:
                        self.listener = nil
                        server.cancel()
                        DispatchQueue.main.async { state(false) }
                    default: break
                    }
                }
                server.start(queue: queue)
            } catch { DispatchQueue.main.async { state(false) } }
        }
    }
    private func serve(_ c: NWConnection) {
        guard connections.count < 64, case .hostPort(.ipv4(let ip), _) = c.endpoint,
              ip == IPv4Address.loopback else { c.cancel(); return }
        let id = ObjectIdentifier(c)
        connections[id] = c
        c.stateUpdateHandler = { [weak self] state in
            switch state {
            case .failed, .cancelled: self?.connections[id] = nil
            default: break
            }
        }
        c.start(queue: queue)
        queue.asyncAfter(deadline: .now() + 20) { [weak c] in c?.cancel() }
        receive(c, Data())
    }
    private func receive(_ c: NWConnection, _ prefix: Data) {
        c.receive(minimumIncompleteLength: 1, maximumLength: 8192) { [weak self] data, _, end, error in
            guard let self, error == nil, let data, prefix.count + data.count <= 16384 else { c.cancel(); return }
            let request = prefix + data
            guard request.range(of: Data([13,10,13,10])) != nil else {
                if end { c.cancel() } else { self.receive(c, request) }
                return
            }
            let lines = String(decoding: request, as: UTF8.self).components(separatedBy: "\r\n")
            let fields = lines[0].split(separator: " ")
            guard fields.count == 3, fields[0] == "GET" || fields[0] == "HEAD",
                  lines.dropFirst().contains(where: { $0.lowercased() == "host: " + Self.authority }),
                  fields[1].hasPrefix("/yu-study/"),
                  let path = String(fields[1].dropFirst(10).prefix { $0 != "?" }).removingPercentEncoding,
                  !path.contains("\\"), !path.contains("\0"), !path.split(separator: "/").contains("..") else {
                self.reject(c); return
            }
            let url = self.root.appendingPathComponent(path.isEmpty ? "index.html" : path).standardizedFileURL
            guard url.path.hasPrefix(self.root.path+"/"), url.lastPathComponent != "sw.js",
                  let bytes = try? Data(contentsOf: url, options: .mappedIfSafe) else { self.reject(c); return }
            let type = self.mime[url.pathExtension.lowercased()] ?? "application/octet-stream"
            let policy = "default-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'none'"
            let headers = [
                "HTTP/1.1 200 OK", "Connection: close", "Content-Type: \(type)", "Content-Length: \(bytes.count)",
                "Cache-Control: no-store", "X-Content-Type-Options: nosniff", "Referrer-Policy: no-referrer",
                "Cross-Origin-Resource-Policy: same-origin", "Content-Security-Policy: \(policy)", "", ""
            ].joined(separator: "\r\n")
            var reply = Data(headers.utf8)
            if fields[0] == "GET" { reply.append(bytes) }
            self.send(c, reply)
        }
    }
    private func reject(_ c: NWConnection) {
        send(c, Data("HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n".utf8))
    }
    private func send(_ c: NWConnection, _ data: Data) {
        c.send(content: data, completion: .contentProcessed { _ in c.cancel() })
    }
    deinit { listener?.cancel() }
}

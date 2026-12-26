#if SIM_CHECK
import UIKit
import WebKit

extension StudyController {
    func runChecks() {
        Task {
            do {
                let web = view.subviews.compactMap { $0 as? WKWebView }.first!
                let result = try await web.callAsyncJavaScript("""
                    const ok=window.isSecureContext&&crypto.subtle&&crypto.randomUUID&&document.querySelector('nav button')&&window.indexedDB;
                    if(!ok)throw Error("Startup check");
                    const w=URL.createObjectURL(new Blob(['postMessage(42)'],{type:'application/javascript'}));
                    const msg=await new Promise((r,e)=>{const worker=new Worker(w);worker.onmessage=x=>{r(x.data);worker.terminate()};worker.onerror=()=>e(Error('worker'))});
                    URL.revokeObjectURL(w);
                    return [msg,document.title,document.body.innerText.slice(0,52)].join(' ');
                    """,arguments:[:],in:nil,contentWorld:.page)
                note("passed", result as? String ?? "?")
            } catch { note("failed", String(describing:error)) }
        }
    }
    func note(_ name: String, _ message: String) {
        let url = FileManager.default.urls(for:.documentDirectory,in:.userDomainMask)[0].appendingPathComponent(name+".txt")
        try? message.write(to:url,atomically:true,encoding:.utf8)
    }
}
#endif

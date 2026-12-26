import UIKit
import WebKit
import PDFKit
import PencilKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        #if SIM_CHECK
        let window = ProbeWindow(windowScene:scene)
        #else
        let window = UIWindow(windowScene: scene)
        #endif
        let root = StudyController()
        window.rootViewController = root
        self.window = window
        window.makeKeyAndVisible()
    }
}


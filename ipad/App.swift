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
        let window = UIWindow(windowScene: scene)
        let root = StudyController()
        window.rootViewController = root
        self.window = window
        window.makeKeyAndVisible()
    }
}

final class StudyController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let label = UILabel()
        label.text = "Yu: study"
        label.font = .systemFont(ofSize: 26, weight: .bold)
        label.sizeToFit()
        label.center = view.center
        label.autoresizingMask = [.flexibleLeftMargin, .flexibleTopMargin, .flexibleRightMargin, .flexibleBottomMargin]
        view.addSubview(label)
    }
    #if SIM_CHECK
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        let url = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("passed.txt")
        try? "Ready".write(to: url, atomically: true, encoding: .utf8)
    }
    #endif
}

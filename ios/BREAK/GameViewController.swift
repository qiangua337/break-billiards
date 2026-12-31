import UIKit
import WebKit

enum PoolSite {
    // Both navigation and the invitation bridge are pinned to this origin.
    static let home: URL? = {
        guard let raw = Bundle.main.object(forInfoDictionaryKey: "BREAKSiteURL") as? String,
              let url = URL(string: raw),
              url.scheme?.lowercased() == "https",
              let host = url.host, !host.isEmpty,
              (url.port ?? 443) == 443, url.user == nil, url.password == nil,
              url.query == nil, url.fragment == nil,
              url.path.isEmpty || url.path == "/" else { return nil }
        return url
    }()

    static func trusted(_ url: URL) -> Bool {
        guard let host = home?.host?.lowercased() else { return false }
        return url.scheme?.lowercased() == "https" && url.host?.lowercased() == host
            && (url.port ?? 443) == 443 && url.user == nil && url.password == nil
    }

    static func invite(_ text: String) -> URL? {
        guard text.utf8.count < 512,
              let url = URL(string: text), trusted(url),
              url.path == "/",
              let query = url.query,
              query.range(of: #"^room=[0-9]{6}$"#, options: .regularExpression) != nil,
              let fragment = url.fragment,
              fragment.range(of: #"^pair=[a-f0-9]{32}$"#, options: .regularExpression) != nil
        else { return nil }
        return url
    }
}

// The script lives outside the website's JavaScript world. Only a real button
// tap in the top-level document is forwarded to the native sharing sheet.
final class InvitationBridge: NSObject, WKScriptMessageHandlerWithReply {
    weak var owner: GameViewController?

    func userContentController(_ userContentController: WKUserContentController,
                               didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.name == "breakInvite",
              message.frameInfo.securityOrigin.protocol == "https",
              message.frameInfo.securityOrigin.host.lowercased() == PoolSite.home?.host?.lowercased(),
              let origin = message.frameInfo.request.url, PoolSite.trusted(origin),
              let owner = owner, let payload = message.body as? [String: String],
              let raw = payload["url"], let url = PoolSite.invite(raw),
              let action = payload["action"] else {
            replyHandler(nil, "无效的好友链接")
            return
        }
        switch action {
        case "copy":
            UIPasteboard.general.string = url.absoluteString
            replyHandler(true, nil)
        case "share":
            guard owner.presentedViewController == nil else {
                replyHandler(nil, "请先关闭上一个窗口")
                return
            }
            owner.share(url)
            replyHandler(true, nil)
        default:
            replyHandler(nil, "不支持的操作")
        }
    }
}

final class GameViewController: UIViewController, WKNavigationDelegate {
    private var game: WKWebView!
    private let bridge = InvitationBridge()
    private let retry = UIButton(type: .system)
    private let status = UIActivityIndicatorView(style: .large)
    private var interrupted = false

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { true }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }

    override func viewDidLoad() {
        super.viewDidLoad()
        let background = UIColor(red: 0.035, green: 0.086, blue: 0.16, alpha: 1)
        view.backgroundColor = background

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        bridge.owner = self
        if let file = Bundle.main.url(forResource: "Invite", withExtension: "js"),
           let js = try? String(contentsOf: file, encoding: .utf8) {
            let content = config.userContentController
            content.addScriptMessageHandler(bridge, contentWorld: .defaultClient, name: "breakInvite")
            content.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentEnd,
                                               forMainFrameOnly: true, in: .defaultClient))
        }

        game = WKWebView(frame: .zero, configuration: config)
        game.navigationDelegate = self
        game.isOpaque = false
        game.backgroundColor = background
        game.scrollView.backgroundColor = background
        game.scrollView.bounces = false
        game.scrollView.contentInsetAdjustmentBehavior = .never
        game.allowsBackForwardNavigationGestures = false

        retry.configuration = .filled()
        retry.setTitle("暂时连不上球房，点此重试", for: .normal)
        retry.isHidden = true
        retry.addTarget(self, action: #selector(reloadTable), for: .touchUpInside)
        status.color = .white
        status.hidesWhenStopped = true

        let views: [UIView] = [game, status, retry]
        for item in views {
            item.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(item)
        }
        NSLayoutConstraint.activate([
            game.topAnchor.constraint(equalTo: view.topAnchor),
            game.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            game.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            game.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            status.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            status.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            retry.centerXAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerXAnchor),
            retry.centerYAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerYAnchor),
            retry.heightAnchor.constraint(greaterThanOrEqualToConstant: 48)
        ])
        reloadTable()
    }

    @objc private func reloadTable() {
        guard let home = PoolSite.home else {
            retry.setTitle("请检查 Info.plist 中的 BREAKSiteURL", for: .normal)
            retry.isEnabled = false
            markFailure()
            return
        }
        interrupted = false
        retry.isHidden = true
        status.startAnimating()
        game.load(URLRequest(url: home, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 45))
    }

    private func markFailure(_ error: Error? = nil) {
        if let e = error as NSError?, e.domain == NSURLErrorDomain && e.code == NSURLErrorCancelled { return }
        interrupted = true
        status.stopAnimating()
        retry.isHidden = false
    }

    func share(_ url: URL) {
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        if let pop = sheet.popoverPresentationController {
            pop.sourceView = view
            pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
        }
        present(sheet, animated: true)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard action.targetFrame?.isMainFrame == true,
              let url = action.request.url, PoolSite.trusted(url) else {
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse,
                 decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        guard response.isForMainFrame, response.canShowMIMEType,
              let http = response.response as? HTTPURLResponse,
              let url = http.url, PoolSite.trusted(url),
              (200...299).contains(http.statusCode) else {
            decisionHandler(.cancel)
            markFailure()
            return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard !interrupted else { return }
        status.stopAnimating()
        retry.isHidden = true
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        markFailure(error)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        markFailure(error)
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        markFailure()
    }
}

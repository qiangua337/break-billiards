package club.breakgame.billiards.community;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Display;
import android.view.DisplayCutout;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;

@SuppressWarnings("deprecation")
public final class GameActivity extends Activity {
    private static final String LOCAL = "https://appassets.androidplatform.net";
    private static final String PRACTICE = LOCAL + "/";
    private static final String OPEN_CLOUD = LOCAL + "/open-cloud";
    private static final int NIGHT = 0xff0a1323;
    private static final int MINT = 0xff60efc8;
    private FrameLayout root;
    private WebView game;
    private Documents documents;
    private ScrollView status;
    private TextView headline, body;
    private Button retry, solo;
    private volatile boolean offline;
    private boolean failed, backPending;
    private boolean practiceReady;
    private int navigation, checking = -1;
    private String cloudSuffix = "";
    private final Runnable timeout = () -> fail("连接超时", "请检查网络，稍后重新连接。");

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(NIGHT);
        configureWindow();
        game = new WebView(this);
        game.setBackgroundColor(NIGHT);
        game.setOverScrollMode(View.OVER_SCROLL_NEVER);
        game.setHorizontalScrollBarEnabled(false);
        game.setVerticalScrollBarEnabled(false);
        WebSettings s = game.getSettings();
        s.setUserAgentString(s.getUserAgentString()+" BreakAndroid/1.8");
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setSupportMultipleWindows(false);
        s.setSupportZoom(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(game, false);
        documents = new Documents(this, game);
        game.setWebChromeClient(documents);
        game.setWebViewClient(new Client());
        root.addView(game, new FrameLayout.LayoutParams(-1,-1));
        status = buildStatus();
        root.addView(status, new FrameLayout.LayoutParams(-1,-1));
        setContentView(root);
        root.requestApplyInsets();
        hideBars();
        if (Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        // The packaged hall always works without an account or a public server.
        // The web origin remains available as an explicit, separate destination.
        open(Endpoint.FALLBACK && (state == null || state.getBoolean("offline",true)));
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private ScrollView buildStatus() {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        scroll.setBackground(new GradientDrawable(GradientDrawable.Orientation.TL_BR,
            new int[]{0xff103941, NIGHT, 0xff172044}));
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setGravity(Gravity.CENTER);
        layout.setPadding(dp(24),dp(16),dp(24),dp(16));
        scroll.addView(layout, new ScrollView.LayoutParams(-1,-2));
        label(layout, "BREAK  /  台球俱乐部", 15, MINT);
        headline = label(layout, "", 23, Color.WHITE);
        body = label(layout, "", 15, 0xffc3d4e3);
        retry = button(layout, "重新连接", true);
        retry.setOnClickListener(v -> open(offline));
        solo = button(layout, "进入内置大厅", false);
        solo.setOnClickListener(v -> open(true));
        return scroll;
    }

    private TextView label(LinearLayout host, String content, int size, int color) {
        TextView t = new TextView(this);
        t.setText(content); t.setTextSize(size); t.setTextColor(color);
        t.setGravity(Gravity.CENTER); t.setPadding(0,dp(6),0,dp(6)); t.setMaxWidth(dp(420));
        host.addView(t);
        return t;
    }

    private Button button(LinearLayout host, String title, boolean primary) {
        Button b = new Button(this);
        b.setText(title); b.setTextSize(16); b.setTextColor(primary ? NIGHT : Color.WHITE);
        b.setAllCaps(false);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(primary ? MINT : 0xff203449); bg.setCornerRadius(dp(14));
        b.setBackground(bg);
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(dp(210),dp(48));
        p.topMargin = dp(10); host.addView(b,p);
        return b;
    }

    private void open(boolean local) {
        navigation++;
        practiceReady = false;
        if (local) cloudSuffix = "";
        game.removeCallbacks(timeout);
        game.stopLoading();
        documents.disconnect();
        offline = local;
        failed = false;
        status.setVisibility(View.VISIBLE);
        headline.setText(local ? "正在准备球桌" : "正在连接云端球房");
        body.setText(local ? "左侧下拉出杆，右侧滑动微调角度" : "首次加载可能需要一点时间，连接失败可重试。");
        retry.setVisibility(View.GONE);
        solo.setVisibility(Endpoint.FALLBACK && !local ? View.VISIBLE : View.GONE);
        game.postDelayed(timeout, local ? 24000 : 60000);
        game.loadUrl(local ? PRACTICE : Endpoint.HOME + cloudSuffix);
    }

    private void fail(String reason, String hint) {
        if (isDestroyed() || failed) return;
        failed = true;
        game.removeCallbacks(timeout);
        documents.disconnect();
        headline.setText(reason);
        body.setText(hint);
        retry.setVisibility(View.VISIBLE);
        solo.setVisibility(Endpoint.FALLBACK && !offline ? View.VISIBLE : View.GONE);
        status.setVisibility(View.VISIBLE);
    }

    private void privateSite() {
        fail("云端尚未开放", "请先在内置大厅玩 AI 或通过好友链接加入对局。");
    }

    // The packaged page may request only a small set of game destinations.
    // Never take an origin or an arbitrary encoded URL from the invitation.
    static String cloudRoute(String url) {
        if (url == null || !url.startsWith(OPEN_CLOUD)) return null;
        String suffix = url.substring(OPEN_CLOUD.length());
        return suffix.isEmpty() || suffix.matches("[?](?:friends=1|room=[0-9]{6}(?:#pair=[0-9a-f]{32})?)")
            ? suffix : null;
    }

    private boolean handoff(WebView view, String url) {
        if (!offline || !practiceReady || failed) return false;
        final String route = cloudRoute(url);
        if (route == null) return false;
        final int page = navigation;
        view.post(() -> {
            if (page != navigation || !offline || failed || isFinishing() || isDestroyed()) return;
            cloudSuffix = route;
            open(false);
        });
        return true;
    }

    private boolean allowed(Uri u) {
        if (u == null || !"https".equalsIgnoreCase(u.getScheme()) || u.getUserInfo() != null) return false;
        if (offline) return PRACTICE.equals(u.toString());
        return Endpoint.HOST.equalsIgnoreCase(u.getHost()) &&
            (u.getPort() < 0 ? 443 : u.getPort()) == Endpoint.PORT;
    }

    private final class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            // A tap in the public room can open the system share sheet.
            // No arbitrary intents, destinations, recipients or message bodies.
            final String link = req.getUrl().toString();
            final String share = Endpoint.ORIGIN + "/share-break-invite";
            if (link.startsWith(share)) {
                String invitation = link.substring(share.length());
                if (!offline && !failed && req.isForMainFrame() && req.hasGesture() &&
                        view.getUrl()!=null && allowed(Uri.parse(view.getUrl())) &&
                        invitation.matches("[?]room=[0-9]{6}#pair=[a-f0-9]{32}")) {
                    Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain");
                    send.putExtra(Intent.EXTRA_TEXT, Endpoint.HOME + invitation);
                    try { startActivity(Intent.createChooser(send, "分享台球邀请")); }
                    catch (android.content.ActivityNotFoundException ex) {
                        Toast.makeText(GameActivity.this, "请改用复制链接", Toast.LENGTH_SHORT).show();
                    }
                }
                return true;
            }
            if (req.isForMainFrame() && PRACTICE.equals(view.getUrl()) &&
                    handoff(view, req.getUrl().toString())) return true;
            if (allowed(req.getUrl())) return false;
            if (!offline && req.isForMainFrame()) privateSite();
            return true;
        }
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            Uri url = req.getUrl();
            if (!offline && allowed(url)) return null;
            if (!req.isForMainFrame() && ("data".equals(url.getScheme()) || "blob".equals(url.getScheme()))) return null;
            if (offline && !req.isForMainFrame() && "wss".equals(url.getScheme()) &&
                    "/ws".equals(url.getPath()) && url.getUserInfo()==null &&
                    (url.getPort()==-1 || url.getPort()==443) && url.getHost()!=null &&
                    url.getHost().matches("[a-z0-9-]{3,63}\\.(?:trycloudflare\\.com|(?:app\\.)?lhr\\.life)"))
                return null;
            if (offline && req.isForMainFrame() && PRACTICE.equals(url.toString())) {
                try {
                    Map<String,String> headers = new HashMap<>();
                    headers.put("Cache-Control","no-store");
                    headers.put("Content-Security-Policy","worker-src 'none'; object-src 'none'; frame-src 'none'; connect-src wss://*.trycloudflare.com wss://*.lhr.life");
                    return new WebResourceResponse("text/html", "UTF-8", 200, "OK",
                        headers, getAssets().open("offline.html"));
                } catch (IOException ignored) { }
            }
            return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",null,
                new ByteArrayInputStream(new byte[0]));
        }
        @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
            if (allowed(Uri.parse(url))) {
                navigation++;
                practiceReady = false;
                documents.disconnect();
            } else if (handoff(view,url)) {
                view.stopLoading();
            } else if (!"about:blank".equals(url)) {
                view.stopLoading();
                if (!offline) privateSite();
            }
        }
        @Override public void onPageCommitVisible(WebView view, String url) {
            checkDocument(view, url);
        }
        @Override public void onPageFinished(WebView view, String url) {
            checkDocument(view, url);
        }
        private void checkDocument(WebView view, String url) {
            if (checking == navigation || url == null || !allowed(Uri.parse(url)) || !current(navigation)) return;
            checking = navigation;
            ready(navigation,0);
        }
        private boolean current(int page) {
            // The game strips invitation parameters with history.replaceState.
            // Only a new main document, not a query/fragment change, invalidates this check.
            if (failed || page != navigation || isFinishing() || isDestroyed()) return false;
            final String url = game.getUrl();
            return url != null && allowed(Uri.parse(url));
        }
        private void ready(int page,int tries) {
            if (!current(page)) return;
            String check="(function(){var button=document.getElementById('machine');"
                +"var login=document.getElementById('login');"
                +"return !!((button&&button.onclick)||(login&&login.onsubmit));})()";
            game.evaluateJavascript(check, result -> {
                if (!current(page)) return;
                if (!"true".equals(result)) {
                    if (tries < (offline ? 90 : 260)) game.postDelayed(()->ready(page,tries+1),230);
                    else fail("未能载入游戏","请先更新 Android 系统 WebView，再重新进入内置大厅。");
                    return;
                }
                game.removeCallbacks(timeout);
                practiceReady = offline;
                cloudSuffix = "";
                documents.attach(Uri.parse(offline ? LOCAL : Endpoint.ORIGIN));
                status.setVisibility(View.GONE);
                game.requestFocus();
                hideBars();
            });
        }
        @Override public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError error) {
            if (req.isForMainFrame() && allowed(req.getUrl()))
                fail("暂时无法打开球房", "请检查网络连接，并确认 Android 系统 WebView 已更新。");
        }
        @Override public void onReceivedHttpError(WebView view, WebResourceRequest req, WebResourceResponse response) {
            if (!req.isForMainFrame() || !allowed(req.getUrl())) return;
            int code = response.getStatusCode();
            if (code == 401 || code == 403) privateSite();
            else fail("球房暂时不可用", "服务返回 " + code + "，请稍后重试。");
        }
        // The platform default cancels SSL errors. Never proceed past a certificate error.
    }

    private void configureWindow() {
        Window window = getWindow();
        WindowManager.LayoutParams params = window.getAttributes();
        if (Build.VERSION.SDK_INT >= 28)
            params.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        Display display = getWindowManager().getDefaultDisplay();
        Display.Mode current = display.getMode();
        float refresh = current.getRefreshRate();
        for (Display.Mode mode : display.getSupportedModes()) {
            if (mode.getPhysicalWidth() == current.getPhysicalWidth() &&
                mode.getPhysicalHeight() == current.getPhysicalHeight() && mode.getRefreshRate() <= 144.5f)
                refresh = Math.max(refresh, mode.getRefreshRate());
        }
        params.preferredRefreshRate = refresh;
        window.setAttributes(params);
        if (Build.VERSION.SDK_INT >= 30) window.setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((v,insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets safe = insets.getInsets(WindowInsets.Type.displayCutout() | WindowInsets.Type.systemBars() |
                    WindowInsets.Type.mandatorySystemGestures() | WindowInsets.Type.ime() |
                    WindowInsets.Type.captionBar());
                v.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            }
            if (Build.VERSION.SDK_INT >= 28) {
                DisplayCutout cutout = insets.getDisplayCutout();
                if (cutout != null) v.setPadding(cutout.getSafeInsetLeft(),cutout.getSafeInsetTop(),
                    cutout.getSafeInsetRight(),cutout.getSafeInsetBottom());
                else v.setPadding(0,0,0,0);
            }
            return insets;
        });
        hideBars();
    }

    private void hideBars() {
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) {
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                c.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_FULLSCREEN |
                View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    private void back() {
        if (backPending) return;
        if (status.getVisibility() == View.VISIBLE) {
            if (!offline && Endpoint.FALLBACK) open(true); else finish();
            return;
        }
        backPending = true;
        game.evaluateJavascript("(function(){var d=document.querySelector('dialog[open]');"
            + "if(d){if(d.dispatchEvent(new Event('cancel',{cancelable:true})))d.close();return true;}"
            + "var h=document.getElementById('home');if(h&&!document.body.classList.contains('atHome'))"
            + "{h.click();return true;}return false;})()", handled -> {
            backPending = false;
            if (isFinishing() || isDestroyed() || "true".equals(handled)) return;
            if (offline) {
                new AlertDialog.Builder(this).setTitle("内置球房")
                    .setMessage("本机记录会保留。在线球房可直接邀请好友，换设备前请导出战绩。")
                    .setPositiveButton("在线球房",(d,w)->open(false))
                    .setNegativeButton("继续游戏",null)
                    .setNeutralButton("退出游戏",(d,w)->finish()).show();
            } else if (Endpoint.FALLBACK) {
                new AlertDialog.Builder(this).setTitle("云端球房")
                    .setMessage("回到内置大厅时，在线球房的本机记录会保留。")
                    .setPositiveButton("内置大厅",(d,w)->open(true))
                    .setNegativeButton("继续游戏",null)
                    .setNeutralButton("退出游戏",(d,w)->finish()).show();
            } else moveTaskToBack(true);
        });
    }

    @Override public void onBackPressed() { back(); }
    @Override public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config); configureWindow(); root.requestApplyInsets();
    }
    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused); if (focused) hideBars();
    }
    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out); out.putBoolean("offline", offline);
    }
    @Override protected void onActivityResult(int request, int code, Intent data) {
        super.onActivityResult(request, code, data);
        documents.result(request, code, data);
    }
    @Override protected void onPause() {
        game.onPause(); CookieManager.getInstance().flush(); super.onPause();
    }
    @Override protected void onResume() { super.onResume(); game.onResume(); hideBars(); }
    @Override protected void onDestroy() {
        navigation++;
        game.removeCallbacks(timeout); documents.destroy();
        root.removeView(game); game.destroy(); super.onDestroy();
    }
}

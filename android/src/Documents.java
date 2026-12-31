package club.breakgame.billiards.community;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebView;
import android.widget.Toast;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

// The system picker grants access to one selected document. There is no
// storage permission, persistent URI grant, arbitrary path or native JS API.
final class Documents extends WebChromeClient {
    private static final int IMPORT = 41, EXPORT = 42;
    private static final int LIMIT = 128 * 1024 * 1024;
    private final Activity activity;
    private final WebView view;
    private ValueCallback<Uri[]> upload;
    private WebMessagePort port;
    private final ExecutorService writer = Executors.newSingleThreadExecutor();
    private boolean choosing, writing, awaiting;
    private OutputStream output; // access on writer only
    private int stored;
    private int generation;

    Documents(Activity activity, WebView view) {
        this.activity = activity;
        this.view = view;
    }

    void disconnect() {
        generation++;
        if (port != null) { port.close(); port = null; }
        if (upload != null) { upload.onReceiveValue(null); upload = null; }
        choosing = awaiting = false;
        if (writing) {
            writing = false;
            writer.execute(this::closeFile);
        }
    }

    void destroy() {
        disconnect();
        writer.shutdown();
    }

    void attach(Uri origin) {
        if (port != null) return;
        final int page = generation;
        final String nonce = UUID.randomUUID().toString();
        try (InputStream in = activity.getAssets().open("export.js")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] data = new byte[4096];
            int n;
            while ((n = in.read(data)) != -1) out.write(data, 0, n);
            String script = out.toString("UTF-8").replace("__PORT_NONCE__", nonce);
            view.evaluateJavascript(script, installed -> {
                if (page != generation || !"true".equals(installed) || port != null) return;
                WebMessagePort[] pair = view.createWebMessageChannel();
                port = pair[0];
                port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                    @Override public void onMessage(WebMessagePort p, WebMessage m) {
                        if (page == generation && port != null) receive(m.getData());
                    }
                });
                view.postWebMessage(new WebMessage(nonce, new WebMessagePort[]{ pair[1] }), origin);
            });
        } catch (IOException e) {
            toast("导出组件加载失败，请重新打开游戏");
        }
    }

    private void receive(String value) {
        if (value == null || value.isEmpty()) return;
        if ("L".equals(value)) {
            toast("备份超过 128 MB，请分批同步");
        } else if (value.charAt(0) == 'S' && value.length() <= 97 && !choosing && !writing) {
            String name = value.substring(1).replaceAll("[^\\p{L}\\p{N}._ -]", "_");
            if (!name.endsWith(".json")) name = "BREAK-records.json";
            choosing = true;
            try {
                Intent save = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/json")
                    .putExtra(Intent.EXTRA_TITLE, name);
                activity.startActivityForResult(save, EXPORT);
            } catch (ActivityNotFoundException e) {
                choosing = false;
                tell("cancel");
                toast("此设备无法打开系统文件管理器");
            }
        } else if (writing && awaiting) {
            awaiting = false;
            int page = generation;
            writer.execute(() -> {
                try {
                    if ("E".equals(value)) {
                        output.close(); output = null;
                        update(page,"done");
                    } else if (value.charAt(0) == 'D' && value.length() <= 65537) {
                        byte[] bytes = Base64.decode(value.substring(1), Base64.NO_WRAP);
                        stored += bytes.length;
                        if (stored > LIMIT || bytes.length == 0) throw new IOException();
                        output.write(bytes);
                        update(page,"next");
                    } else throw new IOException();
                } catch (IOException | IllegalArgumentException failure) {
                    closeFile(); update(page,"cancel");
                }
            });
        }
    }

    private void closeFile() {
        if (output != null) {
            try { output.close(); } catch (IOException ignored) { }
            output = null;
        }
    }
    private void tell(String data) {
        if (port != null) port.postMessage(new WebMessage(data));
    }
    private void update(int page, String event) {
        activity.runOnUiThread(() -> {
            if (page != generation || port == null) return;
            if ("next".equals(event)) { awaiting = true; tell(event); return; }
            writing = false;
            if ("done".equals(event)) toast("战绩备份已保存");
            else { tell("cancel"); toast("保存失败，请换一个文件夹重试"); }
        });
    }

    @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> callback, FileChooserParams params) {
        if (upload != null) upload.onReceiveValue(null);
        upload = callback;
        Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, new String[] {
                "application/json", "text/json", "text/plain", "application/octet-stream"
            });
        try {
            activity.startActivityForResult(open, IMPORT);
        } catch (ActivityNotFoundException e) {
            upload = null;
            callback.onReceiveValue(null);
            toast("此设备无法打开系统文件选择器");
        }
        return true;
    }

    void result(int request, int code, Intent data) {
        Uri uri = code == Activity.RESULT_OK && data != null ? data.getData() : null;
        boolean granted = uri != null && ContentResolver.SCHEME_CONTENT.equals(uri.getScheme());
        if (request == IMPORT && upload != null) {
            ValueCallback<Uri[]> callback = upload;
            upload = null;
            callback.onReceiveValue(granted ? new Uri[]{uri} : null);
        } else if (request == EXPORT && choosing) {
            choosing = false;
            if (!granted) { tell("cancel"); return; }
            writing = true;
            int page = generation;
            writer.execute(() -> {
                try {
                    stored = 0;
                    output = activity.getContentResolver().openOutputStream(uri, "w");
                    if (output == null) throw new IOException();
                    update(page,"next");
                } catch (IOException | SecurityException e) {
                    closeFile(); update(page,"cancel");
                }
            });
        }
    }

    private void toast(String message) {
        activity.runOnUiThread(() -> {
            if (!activity.isDestroyed()) Toast.makeText(activity, message, Toast.LENGTH_SHORT).show();
        });
    }
}

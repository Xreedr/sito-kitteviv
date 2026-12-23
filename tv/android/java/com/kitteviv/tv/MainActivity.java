package com.kitteviv.tv;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import org.json.JSONException;
import org.json.JSONObject;

/** La finestra: disegna quello che dice Rust e gli passa i tasti. Le decisioni stanno tutte in src/. */
public class MainActivity extends Activity {
    static { System.loadLibrary("kitteviv"); }

    static native void nativeStart(String dir, String lang);
    static native String nativeNext();
    static native void nativeEvent(String event);

    // Il player è incorporato nel sito: la sua pagina nell'app ha lo stesso indirizzo.
    private static final String SITE = "https://kitteviv.com/";

    private static MainActivity current; // la finestra aperta adesso, se c'è
    private static boolean pumping;
    private static final Handler main = new Handler(Looper.getMainLooper());

    private FrameLayout root;
    private WebView ui, player;
    private View pointer, full;
    private WebChromeClient.CustomViewCallback fullDone;
    private boolean ready, appKeys = true;
    private final List<String> waiting = new ArrayList<>();
    private float x, y;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        current = this;
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true); // solo nelle prove
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(14, 15, 28));
        setContentView(root);
        ui = web();
        ui.setBackgroundColor(Color.TRANSPARENT);
        ui.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView v, String url) {
                ready = true;
                for (String c : waiting) draw(c);
                waiting.clear();
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { recreate(); return true; }
        });
        root.addView(ui, fill());
        pointer = new View(this);
        GradientDrawable dot = new GradientDrawable();
        dot.setShape(GradientDrawable.OVAL);
        dot.setColor(Color.rgb(244, 193, 82));
        dot.setStroke(dp(2), Color.rgb(8, 8, 17));
        pointer.setBackground(dot);
        pointer.setVisibility(View.GONE);
        root.addView(pointer, new FrameLayout.LayoutParams(dp(18), dp(18)));
        ui.loadUrl("file:///android_asset/ui.html");

        nativeStart(getFilesDir().getAbsolutePath(), Locale.getDefault().toLanguageTag());
        if (!pumping) {
            pumping = true;
            new Thread(() -> {
                for (;;) {
                    String command = nativeNext();
                    if (command == null || command.isEmpty()) return;
                    main.post(() -> { if (current != null) current.obey(command); });
                }
            }, "comandi").start();
        }
    }

    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
    private static FrameLayout.LayoutParams fill() { return new FrameLayout.LayoutParams(-1, -1); }

    private WebView web() {
        WebView w = new WebView(this);
        w.setFocusable(false);
        w.setVerticalScrollBarEnabled(false);
        w.setHorizontalScrollBarEnabled(false);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setTextZoom(100);
        return w;
    }

    private void obey(String command) {
        try {
            JSONObject c = new JSONObject(command);
            switch (c.getString("do")) {
                case "play": play(c.getString("html")); break;
                case "stop": stop(); break;
                case "keys": appKeys = c.getBoolean("app"); if (appKeys) { leaveFull(); pointer.setVisibility(View.GONE); } break;
                case "exit": finish(); break;
                default: draw(command);
            }
        } catch (JSONException e) { throw new IllegalStateException(e); }
    }
    private void draw(String command) {
        if (!ready) { waiting.add(command); return; }
        ui.evaluateJavascript("run(" + command.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029") + ")", null);
    }

    // ── Player ──

    private void play(String html) {
        stop();
        appKeys = false;
        player = web();
        player.setFocusable(true);
        player.setBackgroundColor(Color.BLACK);
        WebSettings s = player.getSettings();
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        player.setWebViewClient(new WebViewClient() {
            // Una TV non ha schede né browser: la finestra resta sul player.
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return r.isForMainFrame(); }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { nativeEvent("key:Back"); return true; }
        });
        player.setWebChromeClient(new WebChromeClient() {
            @Override public void onShowCustomView(View v, CustomViewCallback done) {
                leaveFull();
                full = v;
                fullDone = done;
                root.addView(v, 1, fill());
            }
            @Override public void onHideCustomView() { leaveFull(); }
        });
        root.addView(player, 0, fill());
        player.requestFocus();
        player.loadDataWithBaseURL(SITE, html, "text/html", "utf-8", null);
        x = root.getWidth() / 2f;
        y = root.getHeight() / 2f;
        main.postDelayed(ask, 1000);
    }
    private final Runnable ask = this::askPlayer;
    /** Ogni secondo si chiede alla pagina del player a che minuto è. */
    private void askPlayer() {
        if (player == null) return;
        player.evaluateJavascript("window.take?take():null", answer -> {
            if (answer != null && !answer.equals("null")) nativeEvent("player:" + answer);
        });
        main.postDelayed(ask, 1000);
    }
    private void stop() {
        main.removeCallbacks(ask);
        appKeys = true;
        pointer.setVisibility(View.GONE);
        if (player == null) return;
        leaveFull();
        root.removeView(player);
        player.destroy();
        player = null;
    }
    private void leaveFull() {
        if (full == null) return;
        root.removeView(full);
        full = null;
        fullDone.onCustomViewHidden();
    }

    // ── Telecomando ──

    @Override public boolean dispatchKeyEvent(KeyEvent e) {
        int code = e.getKeyCode();
        String name = name(code);
        int c = e.getUnicodeChar();
        boolean media = code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || code == KeyEvent.KEYCODE_MEDIA_PLAY || code == KeyEvent.KEYCODE_MEDIA_PAUSE;
        if (media && player != null) return player.dispatchKeyEvent(new KeyEvent(e.getAction(), KeyEvent.KEYCODE_SPACE));
        if (name == null && c < 33) return super.dispatchKeyEvent(e); // volume, spegnimento…
        if (e.getAction() != KeyEvent.ACTION_DOWN) return true;
        if (name == null) { nativeEvent("char:" + new String(Character.toChars(c))); return true; }
        // Tenendo premuto OK o Indietro si conta una volta sola.
        if (e.getRepeatCount() > 0 && (name.equals("Ok") || name.equals("Back"))) return true;
        if (!appKeys) {
            if (name.equals("Back") && full != null) { leaveFull(); return true; }
            if (move(name, e.getRepeatCount())) return true;
        }
        nativeEvent("key:" + name);
        return true;
    }
    private static String name(int code) {
        switch (code) {
            case KeyEvent.KEYCODE_DPAD_UP: return "Up";
            case KeyEvent.KEYCODE_DPAD_DOWN: return "Down";
            case KeyEvent.KEYCODE_DPAD_LEFT: return "Left";
            case KeyEvent.KEYCODE_DPAD_RIGHT: return "Right";
            case KeyEvent.KEYCODE_DPAD_CENTER: case KeyEvent.KEYCODE_ENTER: case KeyEvent.KEYCODE_NUMPAD_ENTER: case KeyEvent.KEYCODE_BUTTON_A: return "Ok";
            case KeyEvent.KEYCODE_BACK: case KeyEvent.KEYCODE_ESCAPE: case KeyEvent.KEYCODE_BUTTON_B: return "Back";
            case KeyEvent.KEYCODE_DEL: return "Erase";
            case KeyEvent.KEYCODE_MEDIA_NEXT: case KeyEvent.KEYCODE_CHANNEL_UP: return "Next";
            default: return null;
        }
    }

    private final Runnable hide = () -> pointer.setVisibility(View.GONE);
    private boolean move(String name, int repeat) {
        float step = dp(10) + Math.min(repeat, 12) * dp(3); // tenendo premuto accelera
        switch (name) {
            case "Up": y -= step; break;
            case "Down": y += step; break;
            case "Left": x -= step; break;
            case "Right": x += step; break;
            case "Ok": break;
            default: return false;
        }
        x = Math.max(1, Math.min(root.getWidth() - 2, x));
        y = Math.max(1, Math.min(root.getHeight() - 2, y));
        pointer.setX(x - pointer.getWidth() / 2f);
        pointer.setY(y - pointer.getHeight() / 2f);
        pointer.setVisibility(View.VISIBLE);
        main.removeCallbacks(hide);
        main.postDelayed(hide, 4000);
        View target = full != null ? full : player;
        if (target == null) return true;
        if (name.equals("Ok")) {
            long now = SystemClock.uptimeMillis();
            touch(target, now, now, MotionEvent.ACTION_DOWN);
            main.postDelayed(() -> touch(target, now, SystemClock.uptimeMillis(), MotionEvent.ACTION_UP), 60);
        }
        return true;
    }
    private void touch(View target, long down, long now, int action) {
        if (target != player && target != full) return; // chiuso nel frattempo
        MotionEvent e = MotionEvent.obtain(down, now, action, x, y, 0);
        e.setSource(android.view.InputDevice.SOURCE_TOUCHSCREEN);
        target.dispatchTouchEvent(e);
        e.recycle();
    }

    // ── Vita dell'app ──

    @Override protected void onPause() {
        super.onPause();
        nativeEvent("pause");
        if (player != null) player.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        if (player != null) player.onResume();
        nativeEvent("resume");
    }
    @Override protected void onDestroy() {
        stop();
        if (current == this) current = null;
        ui.destroy();
        super.onDestroy();
    }
}

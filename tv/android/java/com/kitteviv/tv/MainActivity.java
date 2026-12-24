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
    private boolean byKeys; // il player capisce i tasti: niente puntatore
    private boolean inside; // i tasti arrivano già al player
    private final java.util.ArrayDeque<Step> steps = new java.util.ArrayDeque<>(); // quello che il player deve ancora ricevere
    private boolean busy;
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

    private int dp(float n) { return Math.round(n * getResources().getDisplayMetrics().density); }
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
                case "play": play(c.getString("html"), c.getBoolean("keys")); break;
                case "stop": stop(); break;
                case "press": org.json.JSONArray keys = c.getJSONArray("keys"); for (int i = 0; i < keys.length(); i++) press(code(keys.getString(i))); break;
                case "menu": menu(); break;
                case "hover": hover(); break;
                case "rest": rest(); break;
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

    private void play(String html, boolean keys) {
        stop();
        appKeys = false;
        byKeys = keys;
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
        // Il player di VixSrc riempie già lo schermo: senza lo schermo intero vero, rest può usarne il tasto.
        player.setWebChromeClient(keys ? new WebChromeClient() : new WebChromeClient() {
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
        inside = busy = false;
        steps.clear();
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
        if (name == null && c < 33) return super.dispatchKeyEvent(e); // volume, spegnimento…
        if (e.getAction() != KeyEvent.ACTION_DOWN) return true;
        if (name == null) { nativeEvent("char:" + new String(Character.toChars(c))); return true; }
        // Tenendo premuto OK o Indietro si conta una volta sola.
        if (e.getRepeatCount() > 0 && (name.equals("Ok") || name.equals("Back") || name.equals("Play"))) return true;
        if (!appKeys) {
            if (name.equals("Back") && full != null) { leaveFull(); return true; }
            if (!byKeys && move(name, e.getRepeatCount())) return true;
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
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE: case KeyEvent.KEYCODE_MEDIA_PLAY: case KeyEvent.KEYCODE_MEDIA_PAUSE: return "Play";
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD: return "Forward";
            case KeyEvent.KEYCODE_MEDIA_REWIND: return "Rewind";
            default: return null;
        }
    }

    // Il player di VixSrc si comanda da tastiera. Quali tasti mandargli lo decide src/app.rs.
    private static int code(String key) {
        switch (key) {
            case "ok": return KeyEvent.KEYCODE_SPACE;
            case "left": return KeyEvent.KEYCODE_DPAD_LEFT;
            case "right": return KeyEvent.KEYCODE_DPAD_RIGHT;
            case "up": return KeyEvent.KEYCODE_DPAD_UP;
            case "down": return KeyEvent.KEYCODE_DPAD_DOWN;
            case "enter": return KeyEvent.KEYCODE_ENTER;
            default: throw new IllegalArgumentException(key);
        }
    }
    /** Un passo alla volta: il prossimo parte quando questo dice di aver finito, non dopo un tempo fisso. Una TV lenta ci mette di più. */
    private interface Step { void run(WebView p, Runnable done); }
    private void queue(Step step) { steps.add(step); if (!busy) next(player); }
    private void next(WebView p) {
        if (p != player || p == null) return; // chiuso nel frattempo
        Step step = steps.poll();
        busy = step != null;
        if (busy) { step.run(p, () -> next(p)); return; }
        main.removeCallbacks(ask); // il minuto nuovo si vuole subito
        main.postDelayed(ask, 400);
    }
    private void press(int code) {
        if (player == null) return;
        // Il primo Tab entra nel player: senza, i tasti resterebbero nella nostra pagina.
        // Nelle altre fonti Tab sceglierebbe un loro pulsante: lì si entra e basta.
        if (!inside) {
            inside = true;
            queue((p, done) -> {
                if (byKeys) key(p, KeyEvent.KEYCODE_TAB); else p.evaluateJavascript("document.querySelector('iframe').focus()", null);
                untilInside(p, 40, done);
            });
        }
        queue((p, done) -> { key(p, code); done.run(); });
        if (!byKeys) hover();
    }
    private void untilInside(WebView p, int tries, Runnable done) {
        main.postDelayed(() -> {
            if (p != player) return;
            p.evaluateJavascript("document.activeElement.tagName=='IFRAME'", yes -> {
                if ("true".equals(yes) || tries == 0) main.postDelayed(done, 100); else untilInside(p, tries - 1, done);
            });
        }, 100);
    }
    /** Apre le impostazioni del player: il loro pulsante è sempre allo stesso numero di Tab dall'inizio. */
    private void menu() {
        if (player == null) return;
        WebView p = player;
        p.evaluateJavascript("!!window.CSSLayerBlockRule", wide -> { // vedi player_page: senza, la barra è stretta e ha meno pulsanti
            if (p != player) return;
            inside = true; // anche se i tasti sono ancora fuori: rest li riporta comunque all'inizio
            rest();
            for (int i = 0; i < ("true".equals(wide) ? 7 : 4); i++) press(KeyEvent.KEYCODE_TAB);
            press(KeyEvent.KEYCODE_ENTER);
        });
    }
    /** Resta solo il video: chiude il menu aperto, toglie la selezione e nasconde la barra del player. */
    private void rest() {
        if (player == null || !inside) return;
        press(KeyEvent.KEYCODE_ESCAPE);
        // Dopo un Tab il player tiene fissa la barra. La nasconde subito solo con Esc a schermo intero, che si accende con F.
        // Due volte, perché se era già acceso il primo F lo spegne.
        for (int i = 0; i < 2; i++) { press(KeyEvent.KEYCODE_F); press(KeyEvent.KEYCODE_ESCAPE); }
        inside = false;
        queue((p, done) -> main.postDelayed(() -> {
            if (p == player) p.evaluateJavascript("document.body.tabIndex=-1;document.activeElement.blur();document.body.focus()", x -> main.postDelayed(done, 50));
        }, 100));
    }
    private void key(View target, int code) {
        if (target != player && target != full) return; // chiuso nel frattempo
        long now = SystemClock.uptimeMillis();
        target.dispatchKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_DOWN, code, 0));
        target.dispatchKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_UP, code, 0));
        // Con le frecce il WebView rende selezionabile ogni riquadro cliccabile, e Tab si perderebbe fra pezzi invisibili.
        // Un tocco lo riporta com'era: fuori dallo schermo e annullato, quindi non preme niente.
        for (int action : new int[] { MotionEvent.ACTION_DOWN, MotionEvent.ACTION_CANCEL }) send(target, now, now, action, -9, -9);
    }

    // Le altre fonti non si comandano con i tasti: lì resta il puntatore.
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
    /** Un mouse che passa sul video: il player della terza fonte nasconde i suoi pulsanti solo dopo averlo visto. */
    private void hover() {
        for (int i = 0; i < 2; i++) {
            int shift = dp(20) * i;
            main.postDelayed(() -> {
                if (player == null || pointer.getVisibility() == View.VISIBLE) return;
                long now = SystemClock.uptimeMillis();
                MotionEvent e = MotionEvent.obtain(now, now, MotionEvent.ACTION_HOVER_MOVE, root.getWidth() / 2f + shift, root.getHeight() / 3f, 0);
                e.setSource(android.view.InputDevice.SOURCE_MOUSE);
                player.dispatchGenericMotionEvent(e);
                e.recycle();
            }, 300 + 200 * i);
        }
    }
    private void touch(View target, long down, long now, int action) {
        if (target != player && target != full) return; // chiuso nel frattempo
        send(target, down, now, action, x, y);
    }
    private static void send(View target, long down, long now, int action, float x, float y) {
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

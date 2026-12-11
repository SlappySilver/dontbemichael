package com.dontbemichael.phone;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.journeyapps.barcodescanner.ScanIntentResult;
import com.journeyapps.barcodescanner.ScanOptions;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;


/** One screen: set up (scan or type the address), the office in a WebView, or "PC not reachable". */
public class MainActivity extends Activity {
    private static final String PREFS = "pc";
    private static final String KEY_BASE = "base";

    private SharedPreferences prefs;
    private FrameLayout root;
    private ScrollView setup;
    private LinearLayout offline;
    private WebView web;
    private TextView setupNote, offlineWhy;
    private EditText addr, code;
    private volatile String base; // read off the main thread too (shouldInterceptRequest)
    private String pending;       // a pairing code the PC has not seen yet
    private boolean fresh;        // the next finished page starts a new back history
    private OfficeLink link;
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private static final InputStream WAITING = new ByteArrayInputStream(new byte[0]); // asked for, not answered yet
    private final Map<String, InputStream> streams = new ConcurrentHashMap<>(); // the page's reads (not what it sends), closed when the app leaves the screen
    private volatile boolean onScreen;
    private volatile byte[] newPage;  // just fetched, newer than the one on screen: the reload takes it as it is


    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        prefs = getSharedPreferences(PREFS, MODE_PRIVATE);
        link = OfficeLink.get(this);
        base = prefs.getString(KEY_BASE, null);
        root = new FrameLayout(this);
        root.setBackgroundResource(R.color.bg);
        // Edge to edge (forced from Android 15): keep our own content out of the bars and the cutout.
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, in) -> {
            Insets i = in.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        setContentView(root);
        buildSetup();
        buildOffline();
        buildWeb();
        if (base == null) show(setup);
        else if (b != null && web.restoreState(b) != null) show(web);
        else openOffice();
        alertsIntent(getIntent()); // notify
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        ScanIntentResult r = ScanIntentResult.parseActivityResult(res, data);
        if (r.getContents() != null) connect(r.getContents(), null);
    }

    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); if (web != null && base != null) web.saveState(out); }
    @Override protected void onResume() {
        super.onResume();
        onScreen = true;
        link.hurry();
        link.watcher = there -> runOnUiThread(() -> network(there));
        if (web != null) { web.onResume(); again(); }
        root.removeCallbacks(retry); root.post(retry);
        alertsResume(); // notify
    }
    /** The live stream runs only while the app is on screen. */
    @Override protected void onPause() { alertsPause(); /* notify */ onScreen = false; link.watcher = null; if (web != null) web.onPause(); closeStreams(); super.onPause(); }

    /** The page opens its live stream again, at once. */
    private void again() { web.evaluateJavascript("window.dispatchEvent(new Event('online'))", null); }

    /** Wi-Fi, mobile data or nothing: the office finds its way by itself. */
    private void network(boolean there) {
        if (web == null || base == null) return;
        if (!there) closeStreams(); // the page says at once that the PC is out of reach
        else if (offline.getVisibility() == View.VISIBLE) openOffice();
        else again();
    }
    @Override protected void onDestroy() { if (web != null) { root.removeView(web); web.destroy(); } super.onDestroy(); }

    @Override public void onBackPressed() {
        if (web.getVisibility() == View.VISIBLE && web.canGoBack()) web.goBack(); else super.onBackPressed();
    }

    // ── alerts (notify): everything of the alerts in this screen is in this block and its five one-line calls ──
    private String openPlace; // where a tapped alert wants the page to go

    private void alertsIntent(Intent i) { String p = i == null ? null : i.getStringExtra("place"); if (AlertRules.has(AlertRules.PLACES, p)) { openPlace = p; i.removeExtra("place"); alertsReady(); } }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); alertsIntent(i); }
    private void alertsPause() { AlertsBridge.onScreen(false); }
    private void alertsResume() { AlertsBridge.onScreen(true); alertsReady(); }
    /** The office is shown, or this phone was just paired: start the service if it should run, go to a tapped place. */
    private void alertsReady() {
        if (web == null || web.getVisibility() != View.VISIBLE) return;
        AlertService.sync(this);
        if (fresh) return; // the page is still loading: onPageFinished comes back here
        if (openPlace != null) {
            // The page may still be starting: ask again for a few seconds until it has dbmOpen.
            web.evaluateJavascript("(function t(n){if(window.dbmOpen)dbmOpen('" + openPlace + "');else if(n>0)setTimeout(function(){t(n-1)},300)})(20)", null);
            openPlace = null;
        }
    }
    /** The page has the office (a first state came in): now Android's own question can come up, not before. */
    private void askNotify() {
        if (onScreen && link.paired() && !prefs.getBoolean("askedNotify", false) && android.os.Build.VERSION.SDK_INT >= 33) {
            prefs.edit().putBoolean("askedNotify", true).apply();
            if (checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 7);
        }
    }

    // ── screens ──
    private void show(View v) {
        if (v == offline) { root.removeCallbacks(retry); root.postDelayed(retry, RETRY_MS); }
        if (v == offline) offlineWhy.setText(pending != null ? "Check that your PC is on with Don\u2019t Be Michael open, and that this phone is on the same Wi-Fi. The first connection works only there." : "Check that your PC is on with Don\u2019t Be Michael open, and that this phone " + (link.hasRelay() ? "has internet." : "is on your home Wi-Fi. This phone is paired for home only."));
        for (View x : new View[]{setup, offline, web}) x.setVisibility(x == v ? View.VISIBLE : View.GONE);
    }

    private int dp(int n) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, n, getResources().getDisplayMetrics())); }

    private TextView text(String s, int sp, int colorRes, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s); t.setTextSize(sp); t.setTextColor(getColor(colorRes)); t.setGravity(Gravity.CENTER);
        if (bold) t.setTypeface(t.getTypeface(), android.graphics.Typeface.BOLD);
        return t;
    }

    private Button button(String s, boolean primary, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(s); b.setAllCaps(false); b.setTextSize(17); b.setMinHeight(dp(56));
        b.setTextColor(getColor(primary ? R.color.on_accent : R.color.accent));
        b.setBackgroundTintList(android.content.res.ColorStateList.valueOf(getColor(primary ? R.color.accent : R.color.field)));
        b.setOnClickListener(l);
        return b;
    }

    private EditText field(String hint, int type) {
        EditText e = new EditText(this);
        e.setHint(hint); e.setInputType(type); e.setSingleLine(true); e.setTextSize(16); // 16 sp: no zoom on focus
        e.setTextColor(getColor(R.color.ink)); e.setHintTextColor(getColor(R.color.ink2)); e.setMinHeight(dp(52));
        return e;
    }

    private LinearLayout.LayoutParams gap() {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(12); return p;
    }

    private void buildSetup() {
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL); col.setGravity(Gravity.CENTER_HORIZONTAL);
        col.setPadding(dp(24), dp(32), dp(24), dp(32));
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.mipmap.ic_launcher); logo.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        col.addView(logo, new LinearLayout.LayoutParams(dp(88), dp(88)));
        col.addView(text("Don\u2019t Be Michael", 24, R.color.ink, true), gap());
        col.addView(text("See your office on this phone. On your PC, open Settings, then Phone view, turn it on and press Pair a phone. For this step this phone must be on the same Wi-Fi as your PC.", 16, R.color.ink2, false), gap());
        setupNote = text("", 15, R.color.bad, true); setupNote.setVisibility(View.GONE);
        col.addView(setupNote, gap());
        col.addView(button("Scan the code", true, v -> { setupNote.setVisibility(View.GONE); startActivityForResult(new ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt("Point at the code on your PC").setBeepEnabled(false).setOrientationLocked(false).createScanIntent(this), 49374); }), gap());
        LinearLayout typed = new LinearLayout(this);
        typed.setOrientation(LinearLayout.VERTICAL); typed.setVisibility(View.GONE);
        addr = field("PC address, like 192.168.1.20:41234", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        code = field("Pairing code", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        typed.addView(addr, gap()); typed.addView(code, gap());
        typed.addView(button("Connect", true, v -> connect(addr.getText().toString(), code.getText().toString().trim())), gap());
        Button toggle = button("Type the address instead", false, null);
        toggle.setOnClickListener(v -> { typed.setVisibility(View.VISIBLE); toggle.setVisibility(View.GONE); addr.requestFocus(); });
        col.addView(toggle, gap());
        col.addView(typed, gap());
        setup = new ScrollView(this);
        setup.setFillViewport(true);
        setup.addView(col, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(setup, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private void buildOffline() {
        offline = new LinearLayout(this);
        offline.setOrientation(LinearLayout.VERTICAL); offline.setGravity(Gravity.CENTER);
        offline.setPadding(dp(24), dp(24), dp(24), dp(24));
        offline.addView(text("PC not reachable", 22, R.color.ink, true));
        offlineWhy = text("", 16, R.color.ink2, false);
        offline.addView(offlineWhy, gap());
        offline.addView(button("Try again", true, v -> { link.hurry(); openOffice(); }), gap());
        offline.addView(button("Forget this PC and scan again", false, v -> forget(null)), gap());
        root.addView(offline, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private static final int RETRY_MS = 15_000;
    /** While "PC not reachable" is on screen: look for the PC behind it, and show the office once its page is here. */
    private final Runnable retry = new Runnable() {
        @Override public void run() {
            if (!onScreen || base == null || offline.getVisibility() != View.VISIBLE) return; // onResume starts it again
            pool.execute(() -> {
                byte[] b = null;
                try { b = fetchPage(); } catch (IOException away) { /* the next try */ }
                final byte[] got = b;
                runOnUiThread(() -> {
                    if (!onScreen || base == null || offline.getVisibility() != View.VISIBLE) return;
                    if (got == null) { root.removeCallbacks(this); root.postDelayed(this, RETRY_MS); } else { newPage = got; openOffice(); }
                });
            });
        }
    };

    // ── the office ──
    private void closeStreams() { for (InputStream i : streams.values()) try { i.close(); } catch (IOException ignored) { /* already gone */ } streams.clear(); }

    /** Runs `r` on a worker only when the paired page itself is showing: the bridge answers nobody else. */
    private void forPage(Runnable r) {
        runOnUiThread(() -> { if (web != null && base != null && Address.sameOrigin(base, web.getUrl())) pool.execute(r); });
    }

    private void push(String id, String kind, String val) {
        runOnUiThread(() -> { if (web != null) web.evaluateJavascript("window.__dbmNative&&window.__dbmNative(" + id + ",'" + kind + "','" + val + "')", null); });
    }

    private static final java.util.regex.Pattern API = java.util.regex.Pattern.compile("/api/(pair|state|events|alerts|say|answer|leave)(\\?after=[0-9]{1,12})?");

    private final class Bridge {
        /** The page hands over its pairing token (empty: none). The app keeps it to call the PC while the page is not open. */
        /** True when this pairing took the relay's details from the scanned code. */
        @JavascriptInterface public boolean relay() { return link.hasRelay(); }
        @JavascriptInterface public void token(String t) { forPage(() -> { link.token(t != null && t.matches("[A-Za-z0-9_-]{20,200}") ? t : null); runOnUiThread(MainActivity.this::alertsReady); /* notify */ }); }
        /** The page's calls go through OfficeLink (home, else the relay); the answer comes back piece by piece through __dbmNative. */
        @JavascriptInterface public void call(String id, String method, String path, String body) {
            if (id == null || !id.matches("[0-9]{1,9}")) return;
            boolean post = "POST".equals(method);
            if (path == null || !API.matcher(path).matches() || !(post || "GET".equals(method)) || (body != null && body.length() > 100_000)) { push(id, "e", ""); return; }
            if (!post) streams.put(id, WAITING); // before anything else, so a stop that comes early is not lost
            forPage(() -> {
                InputStream in = null;
                try {
                    if (!post && !onScreen) throw new IOException("not on screen");
                    OfficeLink.Response r = path.equals("/api/pair") ? link.trade(body == null ? "" : body) : link.call(method, path, post ? (body == null ? "" : body) : null);
                    in = r.body;
                    if (r.status == 200 && path.equals("/api/pair")) runOnUiThread(MainActivity.this::alertsReady); // notify: paired natively here, the alerts start now
                    if (!post && !streams.replace(id, WAITING, in)) throw new IOException("stopped");
                    push(id, "h", String.valueOf(r.status));
                    byte[] buf = new byte[8192]; int n;
                    while ((n = in.read(buf)) >= 0) push(id, "d", android.util.Base64.encodeToString(buf, 0, n, android.util.Base64.NO_WRAP));
                    push(id, "x", "");
                    if (r.status == 200 && path.equals("/api/state")) root.postDelayed(MainActivity.this::askNotify, 700); // notify: after the page has drawn it
                } catch (IOException e) { push(id, "e", ""); }
                finally { streams.remove(id, in == null ? WAITING : in); if (in != null) try { in.close(); } catch (IOException ignored) { /* done */ } }
            });
        }
        @JavascriptInterface public void stop(String id) { InputStream i = id == null ? null : streams.remove(id); if (i != null) try { i.close(); } catch (IOException ignored) { /* done */ } }

        /** The page calls this when it is not paired (any more) or the owner chose to forget this PC. */
        @JavascriptInterface public void unpaired(String why) { runOnUiThread(() -> { if (Address.sameOrigin(base, web.getUrl())) forget("pairFailed".equals(why) ? "That code did not work. Make a new one on your PC and scan again." : "gone".equals(why) ? "This phone was disconnected from your PC. Make a new code there and scan it." : null); }); }
    }

    private void buildWeb() {
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);       // the office page is a React app
        s.setDomStorageEnabled(true);       // keeps the pairing token on this phone
        s.setAllowFileAccess(false); s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false); s.setAllowUniversalAccessFromFileURLs(false);
        s.setGeolocationEnabled(false); s.setMediaPlaybackRequiresUserGesture(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportMultipleWindows(false); s.setJavaScriptCanOpenWindowsAutomatically(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web.addJavascriptInterface(new Bridge(), "DbmApp");
        web.addJavascriptInterface(new AlertsBridge(this, () -> Address.sameOrigin(base, web.getUrl())), "DbmAlerts"); // notify
        web.setBackgroundColor(getColor(R.color.bg));
        web.setVerticalScrollBarEnabled(false); web.setHorizontalScrollBarEnabled(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String u = r.getUrl().toString();
                if (Address.sameOrigin(base, u)) return false;
                String sch = r.getUrl().getScheme();
                // Only a link the owner tapped opens the browser; a redirect goes nowhere.
                if (r.isRedirect()) show(offline);
                if (r.hasGesture() && !r.isRedirect() && ("http".equals(sch) || "https".equals(sch))) { try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception ignored) { /* no browser */ } }
                return true; // never leaves the paired address inside the app
            }
            /** Nothing is fetched from anywhere but the paired PC. */
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                String u = r.getUrl().toString();
                String path = r.getUrl().getPath();
                if (Address.sameOrigin(base, u) && "GET".equals(r.getMethod()) && (path == null || path.isEmpty() || path.equals("/"))) { WebResourceResponse p = page(); closeStreams(); return p; } // the page before this one cannot stop its own streams
                // With a key, the page itself calls nobody: a stranger's machine may sit at that address on another Wi-Fi.
                return (Address.sameOrigin(base, u) && !link.hasRelay()) || u.startsWith("data:") || u.startsWith("blob:") ? null
                    : new WebResourceResponse("text/plain", "utf-8", 403, "Blocked", null, new ByteArrayInputStream(new byte[0]));
            }
            /** Something else answers at that address now. */
            @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) {
                if (r.isForMainFrame()) show(offline);
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) show(offline);
            }
            @Override public void onPageFinished(WebView v, String url) {
                if (!Address.sameOrigin(base, url) || web.getVisibility() != View.VISIBLE) return;
                pending = null;
                if (fresh) { fresh = false; web.clearHistory(); }
                alertsReady(); // notify (after the page has finished, so a tapped place can be asked for)
            }
        });
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    }

    private File pageFile() { return new File(getFilesDir(), "page.html"); }

    private static final int PAGE_MAX = 8 * 1024 * 1024, KEPT_AFTER_MS = 1200;

    /** The office page from the PC, kept when it is whole; null when the PC gave none. */
    private byte[] fetchPage() throws IOException {
        String from = base;
        OfficeLink.Response r = link.call("GET", "/", null);
        byte[] b = OfficeLink.readAll(r.body, PAGE_MAX);
        if (r.status != 200 || r.type == null || !r.type.startsWith("text/html") || !new String(b, java.nio.charset.StandardCharsets.UTF_8).trim().endsWith("</html>")) return null;
        File tmp = File.createTempFile("page", ".tmp", getFilesDir());
        java.nio.file.Files.write(tmp.toPath(), b);
        if (from == null || !from.equals(base) || !tmp.renameTo(pageFile())) tmp.delete();
        return b;
    }

    /** The PC's page, or the last good one when the PC is slow or out of reach: that one is replaced as soon as a newer one is in. */
    private WebResourceResponse page() {
        byte[] ready = newPage; newPage = null;
        if (ready != null) return html(ready);
        byte[] kept = null;
        try { kept = java.nio.file.Files.readAllBytes(pageFile().toPath()); } catch (IOException none) { /* first start */ }
        final byte[] old = kept;
        Future<byte[]> f = pool.submit(this::fetchPage);
        try {
            byte[] b = f.get(old != null ? KEPT_AFTER_MS : 45_000, TimeUnit.MILLISECONDS);
            return b != null ? html(b) : old != null ? html(old) : answer(503, "text/plain", new byte[0]);
        } catch (TimeoutException slow) {
            if (old == null) return answer(503, "text/plain", new byte[0]);
            pool.execute(() -> {
                try {
                    byte[] b = f.get(60, TimeUnit.SECONDS);
                    if (b == null || java.util.Arrays.equals(b, old)) return;
                    newPage = b;
                    // Not while the owner is writing something: then the new page comes with the next start.
                    runOnUiThread(() -> { if (web != null && base != null) web.evaluateJavascript("if(![...document.querySelectorAll('textarea')].some(t=>t.value))location.reload()", null); });
                } catch (Exception ignored) { /* the kept page stays and keeps trying for the office itself */ }
            });
            return html(old);
        } catch (Exception failed) { return old != null ? html(old) : answer(503, "text/plain", new byte[0]); } // none kept: onReceivedHttpError shows "PC not reachable"
    }

    private WebResourceResponse html(byte[] b) { return answer(200, "text/html", b); }

    /** The page carries everything in itself and talks only through the bridge: no address of its own, no socket, no worker. */
    private static final String ALONE = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'";

    private WebResourceResponse answer(int status, String type, byte[] body) {
        Map<String, String> h = new HashMap<>(); h.put("Cache-Control", "no-store");
        if (link.hasRelay()) h.put("Content-Security-Policy", ALONE);
        return new WebResourceResponse(type.split(";")[0].trim(), "utf-8", status, status == 200 ? "OK" : "Unavailable", h, new ByteArrayInputStream(body));
    }

    private void connect(String raw, String codeIn) {
        if (Address.isDownload(raw)) { fail("That code is for downloading this app. On your PC press Pair a phone, then scan the code it shows."); return; }
        Address.Parsed p = Address.parse(raw, BuildConfig.DEBUG);
        if (p == null) { fail(codeIn == null ? "That is not a pairing code. On your PC, open Settings, then Phone view, and press Pair a phone." : "That is not a home network address. It should look like 192.168.1.20:41234."); return; }
        String c = codeIn != null && !codeIn.isEmpty() ? codeIn : p.code;
        if (c == null) { fail("This code has no pairing code in it. Make a new one on your PC."); return; }
        if (!c.matches("[A-Za-z0-9_-]{1,64}")) { fail("That pairing code is not right."); return; }
        // A code typed by hand has no relay details: it pairs for home only.
        boolean typed = codeIn != null && !codeIn.isEmpty();
        newPage = null; pageFile().delete(); // a page kept from another pairing is not used again
        link.pair(p.base, typed ? null : p.h, typed ? null : p.k, typed ? null : p.t);
        base = p.base;
        pending = c;
        addr.setText(""); code.setText(""); // a code works once: none is left in the fields
        openOffice();
    }

    private void openOffice() {
        if (base == null) { show(setup); return; }
        show(web);
        fresh = true;
        web.loadUrl(pending == null ? base : base + "#code=" + pending);
    }

    private void fail(String msg) { setupNote.setText(msg); setupNote.setVisibility(View.VISIBLE); show(setup); }

    private void forget(String note) {
        base = null; pending = null; newPage = null;
        link.forget(); AlertService.sync(this); AlertService.clear(this); /* notify */ closeStreams(); pageFile().delete();
        web.loadUrl("about:blank");
        web.clearHistory(); web.clearCache(true);
        android.webkit.WebStorage.getInstance().deleteAllData(); // the pairing token
        if (note != null) fail(note); else { setupNote.setVisibility(View.GONE); show(setup); }
    }
}

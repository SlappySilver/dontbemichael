package com.dontbemichael.phone;

import android.util.Base64;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import okio.ByteString;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.security.SecureRandom;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * The away way to the PC: one locked WebSocket to the relay per process, several requests at once.
 * Used only through OfficeLink. Everything that goes in is locked (RelayCrypto); the relay sees sizes and times only.
 */
final class RelayLink {
    private static final int MAX_WAITING = 4 * 1024 * 1024; // unread bytes one answer may hold
    static final int HEAD_WAIT_MS = 15_000, SILENT_MS = 60_000, IDLE_MS = 3 * 60_000, PING_MS = 55_000;

    /** One answer: the head, then pieces until the end. */
    static final class Answer {
        final int status; final String type; final InputStream body;
        Answer(int status, String type, InputStream body) { this.status = status; this.type = type; this.body = body; }
    }

    private static RelayLink one;
    static synchronized RelayLink get() { if (one == null) one = new RelayLink(); return one; }

    private static final byte[] END = new byte[0];
    private final SecureRandom rnd = new SecureRandom();
    private final OkHttpClient http = new OkHttpClient.Builder().readTimeout(0, TimeUnit.MILLISECONDS).connectTimeout(10, TimeUnit.SECONDS)
        .pingInterval(PING_MS, TimeUnit.MILLISECONDS) // free at the relay; no pong means the socket is dead
        .followRedirects(false).followSslRedirects(false) // the ticket goes to the relay only
        // No compression: locked bytes do not shrink, and a small message must not unpack into a huge one.
        .addInterceptor(c -> c.proceed(c.request().newBuilder().removeHeader("Sec-WebSocket-Extensions").build()).newBuilder().removeHeader("Sec-WebSocket-Extensions").build())
        .build();
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor(r -> { Thread t = new Thread(r, "relay-timer"); t.setDaemon(true); return t; });
    private final Map<String, Req> reqs = new ConcurrentHashMap<>();

    // all guarded by this
    private WebSocket ws;
    private String cfgKey;           // host|k|t this socket was made for
    private boolean peerUp;
    private byte[] myHello, k;
    private RelayCrypto.Channel chan; // set once both hellos are known
    private long lastUse, nextTryAt;
    private int failures;
    private long counter;

    private final class Req {
        final String id; volatile int status; volatile String type; volatile IOException err;
        final LinkedBlockingQueue<byte[]> q = new LinkedBlockingQueue<>();
        final java.util.concurrent.CountDownLatch head = new java.util.concurrent.CountDownLatch(1);
        final java.util.concurrent.atomic.AtomicInteger waiting = new java.util.concurrent.atomic.AtomicInteger();
        volatile boolean done;
        Req(String id) { this.id = id; }
        void fail(IOException e) { if (done) return; err = e; done = true; head.countDown(); q.add(END); }
    }

    /** The reply body: reads until the end; a quiet stream, a lost relay or a PC that went throws. */
    private final class Body extends InputStream {
        private final Req r; private byte[] cur = new byte[0]; private int at;
        Body(Req r) { this.r = r; }
        @Override public int read() throws IOException { byte[] b = new byte[1]; int n = read(b, 0, 1); return n < 0 ? -1 : b[0] & 255; }
        @Override public int read(byte[] b, int off, int len) throws IOException {
            while (at >= cur.length) {
                if (cur == END) return -1;
                try { cur = r.q.poll(SILENT_MS, TimeUnit.MILLISECONDS); } catch (InterruptedException e) { throw new IOException("interrupted"); }
                at = 0;
                if (cur != null) r.waiting.addAndGet(-cur.length);
                if (cur == null) { stop(r); throw new IOException("quiet for too long"); }
                if (cur == END) { if (r.err != null) throw r.err; return -1; }
            }
            int n = Math.min(len, cur.length - at);
            System.arraycopy(cur, at, b, off, n); at += n;
            return n;
        }
        @Override public void close() { stop(r); }
    }

    /** Forget the connection and any wait (the network changed, or the owner pressed Try again). */
    synchronized void reset() { nextTryAt = 0; failures = 0; close(new IOException("network changed")); }

    /** Try again now, without dropping a socket that works. */
    synchronized void hurry() { nextTryAt = 0; failures = 0; }

    /** Never on the main thread. `auth` is the Authorization header value for the PC's own checks. */
    Answer request(String host, String key, String ticket, boolean debug, String method, String path, String auth, String json) throws IOException {
        Req r = new Req(nextId());
        RelayCrypto.Channel c = ready(host, key, ticket, debug);
        reqs.put(r.id, r);
        try {
            JSONObject o = new JSONObject();
            o.put("t", "req").put("id", r.id).put("method", method).put("path", path).put("auth", auth == null ? JSONObject.NULL : auth).put("body", json == null ? JSONObject.NULL : json);
            send(c, o.toString());
        } catch (JSONException e) { reqs.remove(r.id); throw new IOException("bad request"); }
        catch (IOException e) { reqs.remove(r.id); throw e; }
        try { if (!r.head.await(HEAD_WAIT_MS, TimeUnit.MILLISECONDS)) { stop(r); synchronized (this) { if (chan == c) close(new IOException("the PC did not answer")); } throw new IOException("the PC did not answer"); } }
        catch (InterruptedException e) { stop(r); throw new IOException("interrupted"); }
        if (r.err != null && r.status == 0) { reqs.remove(r.id); throw r.err; }
        return new Answer(r.status, r.type, new Body(r));
    }

    private synchronized String nextId() { return String.valueOf(++counter); }

    private void send(RelayCrypto.Channel c, String text) throws IOException {
        byte[] plain = text.getBytes(java.nio.charset.StandardCharsets.UTF_8);
        // lock and send in one step, so the counter order is the wire order; never an old session's message on a new socket
        synchronized (this) {
            lastUse = System.currentTimeMillis();
            if (ws == null || chan != c || !ws.send(ByteString.of(c.lock(plain)))) throw new IOException("relay not connected");
        }
    }

    private void stop(Req r) {
        if (reqs.remove(r.id) == null) return;
        r.fail(new IOException("stopped"));
        try { RelayCrypto.Channel c; synchronized (this) { c = chan; } if (c != null) send(c, new JSONObject().put("t", "stop").put("id", r.id).toString()); } catch (Exception ignored) { /* the socket is gone */ }
    }

    /** Opens the socket if needed and waits for the PC's hello. */
    private RelayCrypto.Channel ready(String host, String key, String ticket, boolean debug) throws IOException {
        String url = Address.relayUrl(host, debug);
        if (url == null || !Address.keyOk(key)) throw new IOException("no relay for this phone");
        long until = System.currentTimeMillis() + 12_000;
        synchronized (this) {
            String want = host + "|" + key + "|" + ticket;
            if (ws != null && !want.equals(cfgKey)) close(new IOException("relay changed"));
            if (ws == null) {
                if (System.currentTimeMillis() < nextTryAt) throw new IOException("the relay is not answering, waiting before the next try");
                open(url, key, ticket, want);
            }
            lastUse = System.currentTimeMillis();
            while (chan == null) {
                long left = until - System.currentTimeMillis();
                if (ws == null) throw new IOException("could not reach the relay");
                if (left <= 0) throw new IOException(peerUp ? "the PC did not answer" : "your PC is not connected to the relay");
                try { wait(left); } catch (InterruptedException e) { throw new IOException("interrupted"); }
            }
            return chan;
        }
    }

    private void open(String url, String key, String ticket, String want) {
        cfgKey = want; k = Base64.decode(key, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
        peerUp = false; myHello = null; chan = null;
        String room = RelayCrypto.room(k);
        final WebSocket[] me = new WebSocket[1];
        me[0] = http.newWebSocket(new Request.Builder().url(url + "/v1/" + room + "?role=phone").header("Authorization", "Bearer " + ticket).build(), new WebSocketListener() {
            @Override public void onOpen(WebSocket w, Response r) { synchronized (RelayLink.this) { if (ws == w) schedule(w); } }
            @Override public void onMessage(WebSocket w, String text) { onText(w, text); }
            @Override public void onMessage(WebSocket w, ByteString b) { onBytes(w, b.toByteArray()); }
            @Override public void onClosing(WebSocket w, int code, String why) { w.close(1000, null); onGone(w, code == 4000); } // 4000: another phone took this room, do not fight over it
            @Override public void onClosed(WebSocket w, int code, String why) { onGone(w, false); }
            @Override public void onFailure(WebSocket w, Throwable t, Response r) { onGone(w, true); }
        });
        ws = me[0];
    }

    /** A growing wait, 1 s up to 5 min, with a little randomness. */
    private void backoff() {
        long base = Math.min(300_000L, 1000L << Math.min(failures, 9));
        nextTryAt = System.currentTimeMillis() + base / 2 + (long) (rnd.nextDouble() * base / 2);
        failures++;
    }

    private synchronized void onGone(WebSocket w, boolean failed) {
        if (ws != w) return;
        if (failed) backoff();
        close(new IOException(failed ? "lost the relay" : "the relay closed"));
    }

    /** Ends this socket (if any) and fails everything waiting on it. Caller holds the lock. */
    private void close(IOException why) {
        WebSocket w = ws; ws = null; chan = null; myHello = null; peerUp = false; k = null;
        if (w != null) w.cancel();
        for (Req r : reqs.values()) r.fail(why);
        reqs.clear();
        notifyAll();
    }

    private synchronized void onText(WebSocket w, String text) {
        if (ws != w || text.equals("pong")) return;
        try {
            String peer = new JSONObject(text).optString("peer", "");
            if (peer.equals("up")) {
                // A (new) PC: new hellos on both sides, and nothing from the old session counts.
                chan = null; for (Req r : reqs.values()) r.fail(new IOException("the PC came back")); reqs.clear();
                peerUp = true; myHello = new byte[RelayCrypto.HELLO]; rnd.nextBytes(myHello); pcHello = null;
                w.send(ByteString.of(myHello));
            } else if (peer.equals("down")) {
                peerUp = false; chan = null; myHello = null; pcHello = null;
                for (Req r : reqs.values()) r.fail(new IOException("your PC went away"));
                reqs.clear();
            }
        } catch (JSONException ignored) { /* not ours */ }
        notifyAll();
    }

    private byte[] pcHello;

    private void onBytes(WebSocket w, byte[] b) {
        RelayCrypto.Channel c;
        synchronized (this) {
            if (ws != w) return;
            if (chan == null) { // the PC's hello
                if (myHello == null || b.length != RelayCrypto.HELLO) { return; }
                pcHello = b;
                chan = RelayCrypto.Channel.phone(RelayCrypto.keys(k, myHello, pcHello));
                notifyAll();
                return;
            }
            c = chan;
        }
        try { handle(new JSONObject(new String(c.unlock(b), java.nio.charset.StandardCharsets.UTF_8))); }
        catch (Exception | StackOverflowError e) { synchronized (this) { if (ws == w) { w.close(1008, "check failed"); onGone(w, true); } } }
    }

    private void handle(JSONObject o) throws JSONException {
        Req r = reqs.get(o.optString("id"));
        if (r == null) return;
        switch (o.optString("t")) {
            case "head": r.status = o.getInt("status"); r.type = o.optString("type", null); r.head.countDown(); break;
            case "data": {
                byte[] b = Base64.decode(o.getString("b64"), Base64.DEFAULT);
                if (b.length == 0) break;
                if (r.waiting.addAndGet(b.length) > MAX_WAITING) stop(r); else r.q.add(b);
                break;
            }
            case "end": reqs.remove(r.id); r.done = true; r.head.countDown(); r.q.add(END); break;
            default: break;
        }
    }

    /** Closes after a few idle minutes when nothing uses it. */
    private void schedule(WebSocket w) {
        timer.schedule(() -> {
            boolean idle;
            synchronized (RelayLink.this) {
                if (ws != w) return;
                failures = 0; // it held for a while: the next loss starts with short waits again
                idle = reqs.isEmpty() && System.currentTimeMillis() - lastUse > IDLE_MS;
                if (idle) close(new IOException("idle"));
            }
            if (idle) return;
            schedule(w);
        }, PING_MS, TimeUnit.MILLISECONDS);
    }
}

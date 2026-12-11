package com.dontbemichael.phone;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.SystemClock;
import android.util.Base64;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/** The one way from this app to the paired PC. One per process, shared by the screen and the alerts. */
final class OfficeLink {
    static final class Response {
        final int status;
        final String type;
        final InputStream body; // a live stream stays open until it is closed
        Response(int status, String type, InputStream body) { this.status = status; this.type = type; this.body = body; }
    }

    /** Told when the network went (false) or a way to the PC may have changed (true). Not on the main thread. */
    interface Watcher { void network(boolean there); }

    private static OfficeLink one;
    static synchronized OfficeLink get(Context c) { if (one == null) one = new OfficeLink(c.getApplicationContext()); return one; }

    private static final int HOME_WAIT_MS = 2000, ANSWER_MS = 15_000, STREAM_MS = 60_000, RECHECK_MS = 60_000;
    private final SharedPreferences prefs;
    private final ConnectivityManager cm;
    private final SecureRandom rnd = new SecureRandom();
    private final Set<HttpURLConnection> homeCalls = ConcurrentHashMap.newKeySet();
    private final Object probe = new Object(); // one check of the home address at a time
    volatile Watcher watcher;
    /** The alerts' own ear for a network change: set whether or not the screen is up; runs after startOver, so the new try finds the old ways gone. */
    volatile Runnable alsoChanged;

    // Home counts only on the network where the PC proved it holds our key: elsewhere another machine may sit at the same address.
    private volatile Network proven;
    private volatile Network notHome;
    private volatile long checkedAt, recheckAt;
    private volatile int pairing; // moves on with every pair/forget, so a check of the old pairing cannot count for the new one
    private Network current;

    private OfficeLink(Context c) {
        prefs = c.getSharedPreferences("pc", Context.MODE_PRIVATE);
        cm = (ConnectivityManager) c.getSystemService(Context.CONNECTIVITY_SERVICE);
        current = cm.getActiveNetwork();
        try {
            cm.registerDefaultNetworkCallback(new ConnectivityManager.NetworkCallback() {
                @Override public void onAvailable(Network n) { if (n.equals(current)) return; current = n; changed(true); }
                @Override public void onLost(Network n) { if (n.equals(current)) { current = null; changed(false); } }
            });
        } catch (RuntimeException ignored) { /* no callback: every call still looks at the network it goes out on */ }
    }

    private void changed(boolean there) {
        startOver();
        Watcher w = watcher;
        if (w != null) w.network(there);
        Runnable a = alsoChanged;
        if (a != null) a.run();
    }

    /** Nothing that was known about the ways to the PC counts any more; open connections end now instead of hanging. */
    private void startOver() {
        pairing++;
        proven = null; notHome = null;
        for (HttpURLConnection h : homeCalls) h.disconnect();
        homeCalls.clear();
        RelayLink.get().reset();
    }

    /** The owner is looking: no long wait before the next try. */
    void hurry() { recheckAt = 0; RelayLink.get().hurry(); }

    /** Keeps the relay details from the pairing code (all three, or none: then this phone pairs for home only). */
    void pair(String base, String host, String key, String ticket) {
        SharedPreferences.Editor e = prefs.edit().putString("base", base).remove("token").remove("rh").remove("rk").remove("rt");
        if (host != null && key != null && ticket != null) e.putString("rh", host).putString("rk", key).putString("rt", ticket);
        e.commit();
        startOver();
    }

    /** Forget the PC: address, token and relay details. */
    void forget() { prefs.edit().remove("base").remove("token").remove("rh").remove("rk").remove("rt").commit(); startOver(); }

    boolean hasRelay() { return prefs.getString("rh", null) != null; }

    /** True once this phone has a PC and a token. */
    boolean paired() { return prefs.getString("base", null) != null && prefs.getString("token", null) != null; }

    /** The page hands its token over after pairing; null forgets it. */
    void token(String t) { if (t == null || t.isEmpty()) prefs.edit().remove("token").apply(); else prefs.edit().putString("token", t).apply(); }

    /**
     * Never on the main thread. `path` starts with /. `json` is null for a GET. A live stream that breaks throws on read: call again.
     * Home when the PC proved itself on this network, else the relay. A call may reach the PC twice when the connection breaks
     * in the middle: the PC takes a message once by its id, and the same answer once.
     */
    Response call(String method, String path, String json) throws IOException {
        String base = prefs.getString("base", null), token = prefs.getString("token", null);
        if (base == null) throw new IOException("not paired");
        if (!hasRelay()) return home(null, base, method, path, json, token);
        if (token == null) { // the code is traded at home only
            Network n = homeNetwork(true);
            if (n == null) throw new IOException("your PC is not at this address here");
            return home(n, base, method, path, json, null);
        }
        IOException first = null;
        Network n = homeNetwork(false);
        if (n != null) {
            try { return home(n, base, method, path, json, token); }
            catch (IOException e) { first = e; if (n.equals(proven)) proven = null; }
        }
        try { return viaRelay(method, path, json, token); }
        catch (IOException e) { if (first == null) first = e; }
        n = homeNetwork(SystemClock.elapsedRealtime() - checkedAt > 10_000);
        if (n == null) throw first;
        return home(n, base, method, path, json, token);
    }

    /**
     * Trades the pairing code, at home only. The PC's answer brings the token and a new ticket: the lasting key is made from the
     * code's key and the token, so a photo of the code is worth nothing afterwards. Returns what the PC said.
     */
    Response trade(String json) throws IOException {
        String base = prefs.getString("base", ""), rk = prefs.getString("rk", "");
        prefs.edit().remove("token").commit();
        Response r = call("POST", "/api/pair", json);
        byte[] b = readAll(r.body, 64 * 1024);
        if (r.status == 200) {
            try {
                JSONObject o = new JSONObject(new String(b, StandardCharsets.UTF_8));
                String token = o.optString("token", ""), t = o.optString("t", "");
                if (o.optBoolean("ok") && token.matches("[A-Za-z0-9_-]{20,200}")) {
                    if (!base.equals(prefs.getString("base", "")) || !rk.equals(prefs.getString("rk", ""))) throw new IOException("the pairing was given up");
                    SharedPreferences.Editor e = prefs.edit().putString("token", token);
                    if (hasRelay() && t.matches("[A-Za-z0-9_-]{20,200}")) e.putString("rk", RelayCrypto.pairedKey(rk, token)).putString("rt", t);
                    else e.remove("rh").remove("rk").remove("rt");
                    e.commit();
                    startOver();
                }
            } catch (JSONException e) { throw new IOException("not an answer from the PC"); }
        }
        return new Response(r.status, r.type, new ByteArrayInputStream(b));
    }

    static byte[] readAll(InputStream in, int max) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        if (in == null) return o.toByteArray();
        try (InputStream i = in) {
            byte[] b = new byte[8192]; int n;
            while ((n = i.read(b)) >= 0) { if (o.size() + n > max) throw new IOException("too big"); o.write(b, 0, n); }
        }
        return o.toByteArray();
    }

    // -- home --
    /** The network on which the PC has proved itself, or null. A miss is kept for a minute, then looked at again beside the running work. */
    private Network homeNetwork(boolean now) {
        Network n = cm.getActiveNetwork();
        if (n == null) return null;
        if (n.equals(proven)) return n;
        NetworkCapabilities c = cm.getNetworkCapabilities(n);
        // Mobile data never leads home (a VPN may).
        if (c != null && c.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) && !c.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return null;
        if (!now && n.equals(notHome)) {
            if (SystemClock.elapsedRealtime() >= recheckAt) {
                recheckAt = SystemClock.elapsedRealtime() + RECHECK_MS;
                new Thread(() -> { if (check(n, true)) { Watcher w = watcher; if (w != null) w.network(true); } }, "home-check").start();
            }
            return null;
        }
        return check(n, now) ? n : null;
    }

    private boolean check(Network n, boolean again) {
        synchronized (probe) {
            if (n.equals(proven)) return true;
            if (!again && n.equals(notHome)) return false; // another call just looked
            int was = pairing;
            boolean ok = proves(n);
            if (was != pairing) return false;
            checkedAt = SystemClock.elapsedRealtime(); recheckAt = checkedAt + RECHECK_MS;
            if (ok) { proven = n; notHome = null; } else notHome = n;
            return ok;
        }
    }

    /** A random number goes out, nothing else; only our PC can answer it with the key from the pairing. */
    private boolean proves(Network n) {
        HttpURLConnection h = null;
        try {
            byte[] r = new byte[16]; rnd.nextBytes(r);
            String nonce = Base64.encodeToString(r, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
            String want = RelayCrypto.homeProof(Base64.decode(prefs.getString("rk", ""), Base64.URL_SAFE), nonce);
            h = (HttpURLConnection) n.openConnection(new URL(prefs.getString("base", "") + "api/home?n=" + nonce));
            h.setConnectTimeout(HOME_WAIT_MS); h.setReadTimeout(HOME_WAIT_MS); h.setInstanceFollowRedirects(false); h.setUseCaches(false);
            if (h.getResponseCode() != 200) return false;
            org.json.JSONArray p = new JSONObject(new String(readAll(h.getInputStream(), 8192), StandardCharsets.UTF_8)).getJSONArray("p");
            boolean ok = false;
            for (int i = 0; i < p.length(); i++) ok |= java.security.MessageDigest.isEqual(want.getBytes(StandardCharsets.UTF_8), p.getString(i).getBytes(StandardCharsets.UTF_8));
            return ok;
        } catch (IOException | JSONException | RuntimeException e) { return false; }
        finally { if (h != null) h.disconnect(); }
    }

    /** `n` is the proven network (the call can go out on no other), or null for a pairing without a key. */
    private Response home(Network n, String base, String method, String path, String json, String token) throws IOException {
        URL u = new URL(base + path.substring(1));
        HttpURLConnection h = (HttpURLConnection) (n == null ? u.openConnection() : n.openConnection(u));
        homeCalls.add(h);
        try {
            h.setConnectTimeout(n == null ? 5000 : HOME_WAIT_MS); h.setInstanceFollowRedirects(false);
            h.setReadTimeout(path.startsWith("/api/events") || path.startsWith("/api/alerts") ? STREAM_MS : ANSWER_MS);
            h.setRequestMethod(method);
            if (token != null) h.setRequestProperty("Authorization", "Bearer " + token);
            if (json != null) {
                h.setDoOutput(true); h.setRequestProperty("Content-Type", "application/json");
                try (OutputStream o = h.getOutputStream()) { o.write(json.getBytes(StandardCharsets.UTF_8)); }
            }
            int s = h.getResponseCode();
            InputStream in = s >= 400 ? h.getErrorStream() : h.getInputStream();
            if (in == null) in = new ByteArrayInputStream(new byte[0]);
            return new Response(s, h.getContentType(), new FilterInputStream(in) {
                @Override public void close() { homeCalls.remove(h); h.disconnect(); } // a live stream has no end to read up to
            });
        } catch (IOException | RuntimeException e) {
            homeCalls.remove(h); h.disconnect();
            throw e instanceof IOException ? (IOException) e : new IOException(e);
        }
    }

    private Response viaRelay(String method, String path, String json, String token) throws IOException {
        RelayLink.Answer a = RelayLink.get().request(prefs.getString("rh", null), prefs.getString("rk", null), prefs.getString("rt", null), BuildConfig.DEBUG,
            method, path, "Bearer " + token, json);
        return new Response(a.status, a.type, a.body);
    }
}

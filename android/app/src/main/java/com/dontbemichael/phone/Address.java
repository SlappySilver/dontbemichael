package com.dontbemichael.phone;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Which addresses the app may open: plain http to a private home address (or Tailscale's 100.64.0.0/10), nothing else. */
final class Address {
    private Address() {}

    private static final Pattern LINK = Pattern.compile("^(?:http://)?(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})(?::(\\d{1,5}))?(/[^#?\\s]*)?(?:#(.*))?$");

    static final class Parsed {
        final String base;   // http://ip:port/
        final String code;   // may be null
        final String h, k, t; // the relay's host, key (base64url, 32 bytes) and ticket: all three or all null
        Parsed(String base, String code, String h, String k, String t) { this.base = base; this.code = code; this.h = h; this.k = k; this.t = t; }
    }

    /** A plain host name for the relay (never an address with a path or credentials). A debug build may also take 10.0.2.2:port or localhost:port for a local relay. */
    static boolean hostOk(String h, boolean debug) {
        if (h == null) return false;
        if (h.matches("[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+") && h.length() <= 253) return true;
        return debug && h.matches("(10\\.0\\.2\\.2|127\\.0\\.0\\.1|localhost):\\d{1,5}");
    }

    /** The socket address for a host that passed hostOk: always wss, except a debug build's local relay. */
    static String relayUrl(String h, boolean debug) {
        if (!hostOk(h, debug)) return null;
        return (h.contains(":") ? "ws://" : "wss://") + h;
    }

    static boolean keyOk(String k) {
        try { return k != null && k.matches("[A-Za-z0-9_-]{43}") && java.util.Base64.getUrlDecoder().decode(k).length == 32; } catch (IllegalArgumentException e) { return false; }
    }

    static boolean isPrivate(int a, int b) {
        return a == 10 || (a == 172 && b >= 16 && b <= 31) || (a == 192 && b == 168) || (a == 100 && b >= 64 && b <= 127);
    }

    /** Parses what the code or the owner typed. Returns null when it is not an address the app may open. */
    static Parsed parse(String raw, boolean allowLoopback) {
        if (raw == null) return null;
        Matcher m = LINK.matcher(raw.trim());
        if (!m.matches()) return null;
        int[] o = new int[4];
        for (int i = 0; i < 4; i++) { o[i] = Integer.parseInt(m.group(i + 1)); if (o[i] > 255) return null; }
        boolean ok = isPrivate(o[0], o[1]) || (allowLoopback && o[0] == 127);
        if (!ok) return null;
        int port = m.group(5) == null ? 80 : Integer.parseInt(m.group(5));
        if (port < 1 || port > 65535) return null;
        String path = m.group(6);
        if (path != null && !path.equals("/")) return null; // the office lives at the root
        String code = null, h = null, k = null, t = null;
        String frag = m.group(7);
        if (frag != null) {
            for (String part : frag.split("&")) {
                if (part.startsWith("h=")) { h = part.substring(2); continue; }
                if (part.startsWith("k=")) { k = part.substring(2); continue; }
                if (part.startsWith("t=")) { t = part.substring(2); continue; }
                String p = part.startsWith("code=") ? part.substring(5) : part.startsWith("pair=") ? part.substring(5) : null;
                if (p == null && !part.contains("=")) p = part;
                if (p != null && code == null && p.matches("[A-Za-z0-9_-]{1,64}")) code = p;
            }
        }
        // All three or none: a code without them (or with a wrong one) pairs for home only.
        if (!(hostOk(h, allowLoopback) && keyOk(k) && t != null && t.matches("[A-Za-z0-9_-]{20,200}"))) { h = null; k = null; t = null; }
        return new Parsed("http://" + o[0] + "." + o[1] + "." + o[2] + "." + o[3] + (port == 80 ? "" : ":" + port) + "/", code, h, k, t);
    }

    /** The desktop's other code: the one that downloads this app. */
    static boolean isDownload(String raw) { return raw != null && raw.trim().matches("https?://[^/]+/app\\.apk"); }

    /** True when `url` belongs to the paired address (same scheme, host and port). */
    static boolean sameOrigin(String base, String url) {
        if (base == null || url == null) return false;
        return url.equals(base.substring(0, base.length() - 1)) || url.startsWith(base);
    }
}

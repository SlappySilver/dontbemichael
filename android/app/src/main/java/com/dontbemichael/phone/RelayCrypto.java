package com.dontbemichael.phone;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** The locking of the away connection; the same bytes as src/shared/relayCrypto.ts (test vectors in test/fixtures/relay-vectors.json). */
final class RelayCrypto {
    private RelayCrypto() {}

    static final int HELLO = 16, TAG = 16, MAX_FRAME = 128 * 1024;

    static byte[] hmac(byte[] key, byte[] data) {
        try { Mac m = Mac.getInstance("HmacSHA256"); m.init(new SecretKeySpec(key, "HmacSHA256")); return m.doFinal(data); }
        catch (GeneralSecurityException e) { throw new IllegalStateException(e); }
    }

    /** First 32 hex characters of HMAC-SHA256(k, "dbm-room"). */
    static String room(byte[] k) {
        byte[] h = hmac(k, "dbm-room".getBytes(StandardCharsets.US_ASCII));
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < 16; i++) b.append(String.format("%02x", h[i] & 255));
        return b.toString();
    }

    private static String b64(byte[] b) { return java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(b); }

    /** What the PC answers on a home address to the random number n: base64url HMAC-SHA256(k, "dbm-home|" + n). */
    static String homeProof(byte[] k, String n) { return b64(hmac(k, ("dbm-home|" + n).getBytes(StandardCharsets.US_ASCII))); }

    /** The key kept after pairing (base64url in and out): a photo of the code gives k, never the token. */
    static String pairedKey(String k, String token) { return b64(hmac(java.util.Base64.getUrlDecoder().decode(k), ("dbm-paired|" + token).getBytes(StandardCharsets.US_ASCII))); }

    /** HKDF-SHA256, one 32-byte block (all this app needs). */
    static byte[] hkdf(byte[] ikm, byte[] salt, String info) {
        byte[] prk = hmac(salt, ikm);
        byte[] i = info.getBytes(StandardCharsets.US_ASCII);
        byte[] in = new byte[i.length + 1];
        System.arraycopy(i, 0, in, 0, i.length); in[i.length] = 1;
        return hmac(prk, in);
    }

    /** {p2c, c2p} from k and the two hellos. */
    static byte[][] keys(byte[] k, byte[] phoneHello, byte[] pcHello) {
        if (phoneHello.length != HELLO || pcHello.length != HELLO) throw new IllegalArgumentException("hello must be 16 bytes");
        byte[] salt = new byte[2 * HELLO];
        System.arraycopy(phoneHello, 0, salt, 0, HELLO); System.arraycopy(pcHello, 0, salt, HELLO, HELLO);
        return new byte[][]{hkdf(k, salt, "dbm p2c"), hkdf(k, salt, "dbm c2p")};
    }

    /** The phone's side: sends p2c, reads c2p. Dead after the first failed message. */
    static final class Channel {
        private final byte[] sendKey, recvKey;
        private long sent, seen;
        private boolean dead;
        Channel(byte[] sendKey, byte[] recvKey) { this.sendKey = sendKey; this.recvKey = recvKey; }
        static Channel phone(byte[][] keys) { return new Channel(keys[0], keys[1]); }

        private static byte[] nonce(long n) { return ByteBuffer.allocate(12).putInt(0).putLong(n).array(); }

        synchronized byte[] lock(byte[] plain) throws IOException {
            if (dead) throw new IOException("channel closed");
            if (plain.length > MAX_FRAME - TAG) throw new IOException("message too big");
            try {
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(sendKey, "AES"), new GCMParameterSpec(128, nonce(sent)));
                byte[] out = c.doFinal(plain);
                sent++;
                return out;
            } catch (GeneralSecurityException e) { dead = true; throw new IOException("lock failed"); }
        }

        /** Throws on a wrong, repeated, skipped or reordered message; the caller then closes the socket. */
        synchronized byte[] unlock(byte[] frame) throws IOException {
            if (dead) throw new IOException("channel closed");
            try {
                if (frame.length < TAG || frame.length > MAX_FRAME) throw new GeneralSecurityException("bad size");
                Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
                c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(recvKey, "AES"), new GCMParameterSpec(128, nonce(seen)));
                byte[] plain = c.doFinal(frame);
                seen++;
                return plain;
            } catch (GeneralSecurityException e) { dead = true; throw new IOException("locked message failed the check"); }
        }
    }
}

package com.dontbemichael.phone;

import static org.junit.Assert.*;

import org.junit.Test;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Against the same vectors file the TypeScript side uses (test/fixtures/relay-vectors.json). */
public class RelayCryptoTest {
    private static final String J;
    static {
        try { J = new String(Files.readAllBytes(Paths.get("../../test/fixtures/relay-vectors.json")), StandardCharsets.UTF_8); }
        catch (IOException e) { throw new RuntimeException(e); }
    }
    private static String field(String name) { Matcher m = Pattern.compile("\"" + name + "\":\\s*\"([^\"]*)\"").matcher(J); assertTrue(name, m.find()); return m.group(1); }
    private static byte[] hex(String s) { byte[] b = new byte[s.length() / 2]; for (int i = 0; i < b.length; i++) b[i] = (byte) Integer.parseInt(s.substring(2 * i, 2 * i + 2), 16); return b; }
    private static String hexOf(byte[] b) { StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format("%02x", x & 255)); return s.toString(); }
    /** The {plain, locked} pairs of one list ("phoneToPc" or "pcToPhone"). */
    private static List<String[]> list(String name) {
        int at = J.indexOf("\"" + name + "\"");
        String part = J.substring(at, J.indexOf(']', at));
        Matcher m = Pattern.compile("\"plain_utf8\":\\s*\"((?:[^\"\\\\]|\\\\.)*)\",\\s*\"locked\":\\s*\"([0-9a-f]*)\"").matcher(part);
        List<String[]> out = new ArrayList<>();
        while (m.find()) out.add(new String[]{m.group(1).replace("\\\"", "\""), m.group(2)});
        return out;
    }

    @Test public void roomAndKeysMatchTheVectors() {
        byte[] k = Base64.getUrlDecoder().decode(field("k_base64url"));
        assertEquals(field("k_hex"), hexOf(k));
        assertEquals(field("room"), RelayCrypto.room(k));
        byte[][] keys = RelayCrypto.keys(k, hex(field("phoneHello")), hex(field("pcHello")));
        assertEquals(field("key_p2c"), hexOf(keys[0]));
        assertEquals(field("key_c2p"), hexOf(keys[1]));
    }

    @Test public void homeProofAndPairedKeyMatchTheVectors() {
        assertEquals(field("homeProof"), RelayCrypto.homeProof(hex(field("k_hex")), field("homeNumber")));
        assertEquals(field("pairedKey"), RelayCrypto.pairedKey(field("k_base64url"), field("pairToken")));
    }

    @Test public void lockAndUnlockMatchTheVectors() throws Exception {
        byte[] k = hex(field("k_hex"));
        byte[][] keys = RelayCrypto.keys(k, hex(field("phoneHello")), hex(field("pcHello")));
        List<String[]> up = list("phoneToPc"), down = list("pcToPhone");
        assertEquals(3, up.size()); assertEquals(3, down.size());
        RelayCrypto.Channel ch = RelayCrypto.Channel.phone(keys);
        for (String[] v : up) assertEquals(v[1], hexOf(ch.lock(v[0].getBytes(StandardCharsets.UTF_8))));
        for (String[] v : down) assertEquals(v[0], new String(ch.unlock(hex(v[1])), StandardCharsets.UTF_8));
    }

    @Test public void repeatGapAndTamperAreRefused() throws Exception {
        byte[][] keys = RelayCrypto.keys(hex(field("k_hex")), hex(field("phoneHello")), hex(field("pcHello")));
        List<String[]> down = list("pcToPhone");
        RelayCrypto.Channel gap = RelayCrypto.Channel.phone(keys);
        try { gap.unlock(hex(down.get(1)[1])); fail("a skipped message must fail"); } catch (IOException expected) { /* ok */ }
        try { gap.unlock(hex(down.get(0)[1])); fail("dead after a failure"); } catch (IOException expected) { /* ok */ }
        RelayCrypto.Channel rep = RelayCrypto.Channel.phone(keys);
        rep.unlock(hex(down.get(0)[1]));
        try { rep.unlock(hex(down.get(0)[1])); fail("a repeat must fail"); } catch (IOException expected) { /* ok */ }
        byte[] bad = hex(down.get(0)[1]); bad[0] ^= 1;
        try { RelayCrypto.Channel.phone(keys).unlock(bad); fail("a changed byte must fail"); } catch (IOException expected) { /* ok */ }
    }
}

package com.dontbemichael.phone;

import static org.junit.Assert.*;

import com.google.zxing.BinaryBitmap;
import com.google.zxing.LuminanceSource;
import com.google.zxing.RGBLuminanceSource;
import com.google.zxing.common.HybridBinarizer;
import com.google.zxing.qrcode.QRCodeReader;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import org.junit.Test;

public class AddressTest {
    @Test public void acceptsHomeAddressesAndTailscale() {
        for (String ok : new String[]{"192.168.1.20:41234", "http://10.0.2.2:8787/", "172.16.0.5:1", "172.31.255.1:2", "100.64.0.1:3", "100.127.255.254:3"})
            assertNotNull(ok, Address.parse(ok, false));
    }

    @Test public void refusesEverythingElse() {
        for (String bad : new String[]{"https://192.168.1.20:1/", "8.8.8.8:80", "172.32.0.1:1", "172.15.0.1:1", "100.63.0.1:1", "100.128.0.1:1", "192.169.1.1:1", "192.168.1.20:70000", "192.168.1.20:0",
                "192.168.1.256:1", "example.com", "http://192.168.1.20.evil.com/", "http://192.168.1.20:80@evil.com/", "192.168.1.20/path", "127.0.0.1:8787", "file:///etc/passwd", "javascript:alert(1)", "", null})
            assertNull(String.valueOf(bad), Address.parse(bad, false));
        assertNotNull(Address.parse("127.0.0.1:8787", true)); // debug builds only
    }

    @Test public void readsTheCodeFromTheLink() {
        Address.Parsed p = Address.parse("http://192.168.1.20:41234/#code=AbC123xyz", false);
        assertEquals("http://192.168.1.20:41234/", p.base);
        assertEquals("AbC123xyz", p.code);
        assertNull(Address.parse("192.168.1.20:41234", false).code);
    }

    @Test public void knowsTheDownloadCode() {
        assertTrue(Address.isDownload("http://192.168.1.20:41234/app.apk"));
        assertFalse(Address.isDownload("http://192.168.1.20:41234/#code=AbC123xyz"));
        assertNull(Address.parse("http://192.168.1.20:41234/app.apk", false));
    }

    @Test public void staysOnThePairedAddress() {
        String b = "http://192.168.1.20:41234/";
        assertTrue(Address.sameOrigin(b, b));
        assertTrue(Address.sameOrigin(b, "http://192.168.1.20:41234/api/state"));
        assertFalse(Address.sameOrigin(b, "http://192.168.1.20:41235/"));
        assertFalse(Address.sameOrigin(b, "http://192.168.1.20:412340/"));
        assertFalse(Address.sameOrigin(b, "https://evil.com/"));
        assertFalse(Address.sameOrigin(b, "http://192.168.1.20:41234.evil.com/"));
    }

    /** The desktop's own code (module matrix from the desktop's generator), drawn as a picture and decoded the way the scanner does. */
    @Test public void decodesTheDesktopCodeFromAPicture() throws Exception {
        BufferedReader r = new BufferedReader(new InputStreamReader(getClass().getResourceAsStream("/code.txt")));
        int n = Integer.parseInt(r.readLine().trim());
        int cell = 6, quiet = 4, size = (n + 2 * quiet) * cell;
        int[] px = new int[size * size];
        java.util.Arrays.fill(px, 0xFFFFFFFF);
        for (int y = 0; y < n; y++) {
            String line = r.readLine();
            for (int x = 0; x < n; x++) if (line.charAt(x) == '1')
                for (int dy = 0; dy < cell; dy++) for (int dx = 0; dx < cell; dx++) px[((y + quiet) * cell + dy) * size + (x + quiet) * cell + dx] = 0xFF000000;
        }
        LuminanceSource src = new RGBLuminanceSource(size, size, px);
        String text = new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(src))).getText();
        Address.Parsed p = Address.parse(text, false);
        assertNotNull(p);
        assertEquals("http://192.168.1.20:41234/", p.base);
        assertEquals("AbC123xyz", p.code);
    }

    private static final String K = "AQIDBAUGBwgJCgsMDQ4PEBESExQVFhcYGRobHB0eHyA", T = "NGbnSyYrk4Yre0PTHza-eS_ZXyUxLCQr7er_IgLteDs";

    @Test public void relayPartsAreTakenOnlyAsAWholeSet() {
        Address.Parsed p = Address.parse("http://192.168.1.20:41234/#code=AbC123&h=relay.example.workers.dev&k=" + K + "&t=" + T, false);
        assertEquals("AbC123", p.code); assertEquals("relay.example.workers.dev", p.h); assertEquals(K, p.k); assertEquals(T, p.t);
        for (String bad : new String[]{"&h=relay.example.com&k=" + K, "&h=relay.example.com&t=" + T, "&k=" + K + "&t=" + T,
                "&h=relay.example.com&k=AQID&t=" + T, "&h=evil.com/x&k=" + K + "&t=" + T, "&h=a.com:8080&k=" + K + "&t=" + T, "&h=user@a.com&k=" + K + "&t=" + T}) {
            Address.Parsed q = Address.parse("192.168.1.20:41234/#code=AbC123" + bad, false);
            assertEquals("AbC123", q.code); assertNull(bad, q.h); assertNull(q.k); assertNull(q.t);
        }
        assertNull(Address.parse("192.168.1.20:41234", false).h);
    }

    @Test public void onlyADebugBuildMayUseALocalRelayWithoutTls() {
        assertEquals("wss://relay.example.com", Address.relayUrl("relay.example.com", false));
        assertEquals("wss://relay.example.com", Address.relayUrl("relay.example.com", true));
        for (String local : new String[]{"10.0.2.2:8788", "localhost:8788", "127.0.0.1:1"}) {
            assertNull(local, Address.relayUrl(local, false));
            assertEquals("ws://" + local, Address.relayUrl(local, true));
        }
        assertNull(Address.relayUrl("evil.com:80", true));
        // In a release build the code never gets as far as keeping such a host.
        assertNull(Address.parse("192.168.1.20:41234/#code=AbC123&h=10.0.2.2:8788&k=" + K + "&t=" + T, false).h);
        assertEquals("10.0.2.2:8788", Address.parse("192.168.1.20:41234/#code=AbC123&h=10.0.2.2:8788&k=" + K + "&t=" + T, true).h);
    }
}

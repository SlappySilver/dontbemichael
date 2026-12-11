package com.dontbemichael.phone;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.Random;

/** Listens to the paired PC for alerts while the app is closed. Alerts come straight from the PC, not through Google. */
public class AlertService extends Service {
    private static final String QUIET = "quiet", GROUP = "dbm-";
    private static final int QUIET_ID = 1;
    /** Android shows at most 50 per app and drops the newest: the oldest alert makes room instead. */
    private static final int SLOTS = 40;
    /** In deep sleep the waits below stand still, so an alarm looks at the connection this often. */
    private static final long LOOK_MS = 15 * 60_000L;
    private static final String LOOK = "look";
    private static volatile boolean starting; // asked for, not up yet: stopping it now would crash the app

    /** Starts or stops the service to match the owner's choices. Starting needs the app on screen or a boot/update broadcast. */
    static void sync(Context c) {
        boolean run = AlertRules.running(OfficeLink.get(c).paired(), AlertsBridge.flag(c, "on"), AlertsBridge.anyKind(c));
        Intent i = new Intent(c, AlertService.class);
        try { if (run) { starting = true; c.startForegroundService(i); } else if (!starting) c.stopService(i); } catch (RuntimeException e) { starting = false; /* not allowed from the background right now */ }
    }

    /** Forget which alert was the last: the next connection starts from now. */
    static void startOver(Context c) { c.getSharedPreferences("alertstate", MODE_PRIVATE).edit().remove("last").commit(); }

    /** Takes every alert out of the phone's list: their texts belong to a PC this phone is no longer connected to. */
    static void clear(Context c) { synchronized (POSTING) { c.getSystemService(NotificationManager.class).cancelAll(); } }

    private static final Object POSTING = new Object(); // an alert on its way out must not come after the clearing
    private final Object lock = new Object();
    private volatile long heardAt;
    private volatile boolean stop, kicked;
    private volatile InputStream live;
    private Thread thread;
    private ConnectivityManager net;
    private ConnectivityManager.NetworkCallback cb;
    private NotificationManager nm;
    private SharedPreferences state;

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent i, int flags, int id) {
        nm = getSystemService(NotificationManager.class);
        makeChannels();
        Notification n = quiet(shown != null ? shown : "Waiting for your PC"); // a second start must not reset the text
        if (Build.VERSION.SDK_INT >= 34) startForeground(QUIET_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE); else startForeground(QUIET_ID, n);
        starting = false;
        if (!AlertRules.running(OfficeLink.get(this).paired(), AlertsBridge.flag(this, "on"), AlertsBridge.anyKind(this))) { stopSelf(); return START_NOT_STICKY; }
        if (thread == null) {
            state = getSharedPreferences("alertstate", MODE_PRIVATE);
            net = getSystemService(ConnectivityManager.class);
            cb = new ConnectivityManager.NetworkCallback() {
                private Network seen;
                @Override public void onAvailable(Network n) {
                    boolean changed = seen != null && !seen.equals(n);
                    seen = n;
                    if (changed) drop();
                    kick();
                }
            };
            net.registerDefaultNetworkCallback(cb);
            OfficeLink.get(this).alsoChanged = () -> { drop(); kick(); }; // after the link has started over: look again at once
            thread = new Thread(this::loop, "alerts");
            thread.start();
        }
        long now = SystemClock.elapsedRealtime();
        getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, now + LOOK_MS, look());
        if (i != null && LOOK.equals(i.getAction()) && now - heardAt > 90_000) { // nothing from the PC for two beats: connect again
            getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dbm:look").acquire(15_000);
            drop(); kick();
        }
        return START_STICKY;
    }

    @Override public void onDestroy() {
        stop = true; kick();
        OfficeLink.get(this).alsoChanged = null;
        drop();
        getSystemService(AlarmManager.class).cancel(look());
        if (net != null && cb != null) try { net.unregisterNetworkCallback(cb); } catch (RuntimeException ignored) { /* not registered */ }
    }

    private PendingIntent look() { return PendingIntent.getForegroundService(this, 2, new Intent(this, AlertService.class).setAction(LOOK), PendingIntent.FLAG_IMMUTABLE); }

    /** Closes the live stream, away from the main thread: closing can touch the network. */
    private void drop() {
        InputStream s = live;
        if (s != null) new Thread(() -> { try { s.close(); } catch (IOException | RuntimeException ignored) { /* already closed */ } }).start();
    }

    private void kick() { synchronized (lock) { kicked = true; lock.notifyAll(); } }

    private void pause(long ms) {
        synchronized (lock) {
            long end = SystemClock.elapsedRealtime() + ms, left; // not the clock on the wall: that one can be set
            while (!kicked && !stop && (left = end - SystemClock.elapsedRealtime()) > 0) try { lock.wait(left); } catch (InterruptedException e) { return; }
            kicked = false;
        }
    }

    private void loop() {
        Random rnd = new Random();
        int attempt = 0;
        while (!stop) {
            boolean heard = false;
            try {
                String base = OfficeLink.get(this).paired() ? getSharedPreferences("pc", MODE_PRIVATE).getString("base", "") : "";
                if (!base.equals(state.getString("lastBase", ""))) state.edit().putString("lastBase", base).remove("last").commit(); // another PC: its ids start over
                String last = state.getString("last", null);
                OfficeLink.Response r = OfficeLink.get(this).call("GET", "/api/alerts" + (last == null ? "" : "?after=" + Uri.encode(last)), null);
                if (r.status == 401) { if (r.body != null) r.body.close(); RelayLink.get().reset(); clear(this); stopSelf(); return; } // not paired any more
                if (r.status != 200 || r.body == null) { if (r.body != null) r.body.close(); throw new IOException("status " + r.status); }
                live = r.body;
                if (stop) { r.body.close(); return; }
                status("Connected to your office");
                try (BufferedReader in = new BufferedReader(new InputStreamReader(r.body, StandardCharsets.UTF_8))) {
                    AlertRules.Sse sse = new AlertRules.Sse();
                    String line;
                    while (!stop && (line = in.readLine()) != null) {
                        heard = true; attempt = 0; heardAt = SystemClock.elapsedRealtime();
                        String data = sse.feed(line);
                        if (data != null) handle(data);
                        else if (line.isEmpty() && sse.id != null && state.getString("last", null) == null) state.edit().putString("last", sse.id).commit();
                    }
                }
            } catch (SocketTimeoutException e) {
                if (heard) { attempt = 0; continue; } // a quiet stream: ask again at once
            } catch (IOException | RuntimeException e) {
                /* PC away or the stream broke: wait, then ask again from the last id */
            } finally { live = null; }
            if (stop) return;
            status("Waiting for your PC");
            pause(AlertRules.backoffMs(attempt++, rnd.nextDouble()));
        }
    }

    private void handle(String json) {
        try {
            JSONObject o = new JSONObject(json);
            String id = o.getString("id"), kind = o.optString("kind"), place = o.optString("place");
            if (!AlertRules.newer(id, state.getString("last", null))) return; // already seen: no double alert
            state.edit().putString("last", id).commit(); // counts as seen, wanted or not
            if (!AlertRules.has(AlertRules.KINDS, kind) || !AlertsBridge.flag(this, "on") || !AlertsBridge.flag(this, kind)) return;
            if (!AlertRules.has(AlertRules.PLACES, place)) place = "office";
            if (AlertsBridge.watching(place)) return; // the owner is looking at it
            post(kind, place, o.optString("title"), o.optString("body"));
        } catch (Exception e) { /* a bad event is skipped */ }
    }

    private void post(String kind, String place, String title, String body) {
        Intent open = new Intent(this, MainActivity.class).putExtra("place", place).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int slot = state.getInt("slot", 0), nid = 1000 + slot;
        state.edit().putInt("slot", (slot + 1) % SLOTS).apply();
        PendingIntent tap = PendingIntent.getActivity(this, nid, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String g = GROUP + kind;
        // A locked phone that hides private notifications shows only this.
        Notification locked = new Notification.Builder(this, kind).setSmallIcon(R.drawable.ic_stat).setContentTitle(getString(R.string.app_name)).setContentText(label(kind)).build();
        Notification.Builder b = new Notification.Builder(this, kind).setVisibility(Notification.VISIBILITY_PRIVATE).setPublicVersion(locked).setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(body)
            .setStyle(new Notification.BigTextStyle().bigText(body)).setContentIntent(tap).setAutoCancel(true).setGroup(g);
        Notification summary = new Notification.Builder(this, kind).setSmallIcon(R.drawable.ic_stat).setContentTitle(label(kind)).setContentIntent(tap).setGroup(g).setGroupSummary(true).setAutoCancel(true).build();
        synchronized (POSTING) {
            if (stop || !OfficeLink.get(this).paired()) return;
            nm.notify(nid, b.build());
            nm.notify(100 + java.util.Arrays.asList(AlertRules.KINDS).indexOf(kind), summary);
        }
        SystemClock.sleep(450); // Android drops updates that come faster than five a second
    }

    private static String label(String kind) { return kind.equals("question") ? "Questions for you" : kind.equals("done") ? "Finished work" : kind.equals("stuck") ? "Stuck workers" : "Michael\u2019s replies"; }

    private void makeChannels() {
        for (String k : AlertRules.KINDS) {
            NotificationChannel ch = new NotificationChannel(k, label(k), k.equals("question") ? NotificationManager.IMPORTANCE_HIGH : NotificationManager.IMPORTANCE_DEFAULT);
            nm.createNotificationChannel(ch);
        }
        nm.createNotificationChannel(new NotificationChannel(QUIET, "Connection to your office", NotificationManager.IMPORTANCE_MIN));
    }

    private Notification quiet(String text) {
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, QUIET).setSmallIcon(R.drawable.ic_stat).setContentTitle(text).setOngoing(true).setShowWhen(false).setContentIntent(open).build();
    }

    private String shown;
    private void status(String text) { if (!text.equals(shown)) { shown = text; nm.notify(QUIET_ID, quiet(text)); } }
}

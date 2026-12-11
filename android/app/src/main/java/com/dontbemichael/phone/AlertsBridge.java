package com.dontbemichael.phone;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.JavascriptInterface;

import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;

/** `DbmAlerts` for the office page: which alerts to show. Kept on this phone. Answers only the paired page. */
final class AlertsBridge {
    private static final String PREFS = "alerts";
    // The page reports where it is; the service stays quiet about what is open right now.
    private static volatile boolean onScreen;
    private static volatile String place;

    static void onScreen(boolean b) { onScreen = b; }
    static boolean watching(String p) { return onScreen && p != null && p.equals(place); }
    /** A switch; all true until the owner turns one off. */
    static boolean flag(Context c, String name) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(name, true); }
    static boolean anyKind(Context c) { for (String k : AlertRules.KINDS) if (flag(c, k)) return true; return false; }

    private final Activity a;
    private final BooleanSupplier pairedPage; // run on the main thread, the same check as the DbmApp bridge
    AlertsBridge(Activity a, BooleanSupplier pairedPage) { this.a = a; this.pairedPage = pairedPage; }

    private boolean ok() {
        FutureTask<Boolean> f = new FutureTask<>(pairedPage::getAsBoolean);
        a.runOnUiThread(f);
        try { return f.get(2, TimeUnit.SECONDS); } catch (Exception e) { return false; }
    }

    @JavascriptInterface public String get() {
        if (!ok()) return "{}";
        boolean allowed = a.getSystemService(NotificationManager.class).areNotificationsEnabled();
        return AlertRules.choiceJson(flag(a, "on"), flag(a, "question"), flag(a, "done"), flag(a, "stuck"), flag(a, "reply"), allowed, sleepOk());
    }

    @JavascriptInterface public void set(String name, boolean value) {
        if (!ok() || !(name.equals("on") || AlertRules.has(AlertRules.KINDS, name))) return;
        SharedPreferences p = a.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        boolean was = flag(a, "on") && anyKind(a);
        p.edit().putBoolean(name, value).commit();
        if (!was && flag(a, "on") && anyKind(a)) AlertService.startOver(a); // what happened while it was off stays quiet
        a.runOnUiThread(() -> AlertService.sync(a));
    }

    @JavascriptInterface public void openSettings() {
        if (!ok()) return;
        a.runOnUiThread(() -> { try { a.startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, a.getPackageName())); } catch (Exception ignored) { /* no settings screen */ } });
    }

    /** Android lets this app keep its connection while the phone sleeps. */
    private boolean sleepOk() { return a.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(a.getPackageName()); }

    /** Opens Android's own question; the owner answers it there. */
    @JavascriptInterface public void allowSleep() {
        if (!ok() || sleepOk()) return;
        a.runOnUiThread(() -> { try { a.startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + a.getPackageName()))); } catch (Exception ignored) { /* no such screen */ } });
    }

    @JavascriptInterface public void seeing(String p) {
        if (ok() && AlertRules.has(AlertRules.PLACES, p)) place = p;
    }
}

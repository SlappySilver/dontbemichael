package com.dontbemichael.phone;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Debug builds only: `am broadcast -n .../.DebugPair --es base http://10.0.2.2:PORT/ --es token T` (until the page hands the token over). */
public class DebugPair extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
        c.getSharedPreferences("pc", Context.MODE_PRIVATE).edit().putString("base", i.getStringExtra("base")).putString("token", i.getStringExtra("token")).commit();
        AlertService.sync(c);
    }
}

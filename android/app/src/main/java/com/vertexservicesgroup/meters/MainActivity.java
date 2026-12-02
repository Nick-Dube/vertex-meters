package com.vertexservicesgroup.meters;

import android.content.Intent;
import android.net.Uri;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.os.Build;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

/**
 * Tapping a meter tag while the app is closed or in the background:
 * Android delivers an NDEF_DISCOVERED intent straight to this activity (no "open with" sheet).
 * We turn it into a normal VIEW deep link so Capacitor's App plugin (appUrlOpen / getLaunchUrl)
 * picks it up, and append the chip's UID so the reading can still be NFC-verified.
 * A uid parameter on links from anywhere else (browser, email) is stripped, so it can't be faked.
 */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        normalise(getIntent());
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        normalise(intent);
        super.onNewIntent(intent);
    }

    private void normalise(Intent intent) {
        if (intent == null || intent.getData() == null) return;
        Uri clean = stripUid(intent.getData());

        if (NfcAdapter.ACTION_NDEF_DISCOVERED.equals(intent.getAction())) {
            Tag tag = Build.VERSION.SDK_INT >= 33
                ? intent.getParcelableExtra(NfcAdapter.EXTRA_TAG, Tag.class)
                : intent.getParcelableExtra(NfcAdapter.EXTRA_TAG);
            Uri.Builder b = clean.buildUpon();
            if (tag != null && tag.getId() != null) b.appendQueryParameter("uid", hex(tag.getId()));
            intent.setData(b.build());
            intent.setAction(Intent.ACTION_VIEW);
        } else {
            intent.setData(clean);
        }
    }

    private static Uri stripUid(Uri uri) {
        if (uri.getQueryParameter("uid") == null) return uri;
        Uri.Builder b = uri.buildUpon().clearQuery();
        for (String name : uri.getQueryParameterNames()) {
            if ("uid".equals(name)) continue;
            for (String v : uri.getQueryParameters(name)) b.appendQueryParameter(name, v);
        }
        return b.build();
    }

    private static String hex(byte[] bytes) {
        StringBuilder sb = new StringBuilder();
        for (byte x : bytes) sb.append(String.format("%02X", x));
        return sb.toString();
    }
}

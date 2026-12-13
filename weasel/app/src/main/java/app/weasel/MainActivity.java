package app.weasel;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.speech.tts.TextToSpeech;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.window.OnBackInvokedDispatcher;
import android.webkit.JavascriptInterface;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.text.InputType;
import android.webkit.WebChromeClient;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebViewClient;
import android.webkit.WebSettings;
import android.webkit.WebView;

import java.util.Locale;

/**
 * Weasel – schlanke Hülle um die Fahransicht (assets/index.html).
 * Java liefert: GPS-Positionen, Sprachausgabe, Speicher, Bildschirm bleibt an.
 */
public class MainActivity extends Activity implements LocationListener {

    private static final int ANFRAGE_GPS = 1;

    private WebView web;
    private TextToSpeech tts;
    private volatile String sprache = "en";     // Oberflächensprache aus weasel.js (en / de / ro)

    private String ok() { return "OK"; }
    private String abbrechen() { return "de".equals(sprache) ? "Abbrechen" : "ro".equals(sprache) ? "Anulează" : "Cancel"; }
    private Locale stimme() {
        return "de".equals(sprache) ? Locale.GERMANY : "ro".equals(sprache) ? new Locale("ro", "RO") : Locale.UK;
    }
    /** Stimme auf die Sprache stellen; fehlt sie auf dem Telefon, bleibt Englisch. */
    private void stelleStimme() {
        if (tts == null || !ttsBereit) return;
        int r = tts.setLanguage(stimme());
        if (r == TextToSpeech.LANG_MISSING_DATA || r == TextToSpeech.LANG_NOT_SUPPORTED) tts.setLanguage(Locale.UK);
    }
    private volatile boolean ttsBereit = false;
    private LocationManager lm;
    private SharedPreferences speicher;
    private Location letzteBekannte;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        speicher = getSharedPreferences("weasel", Context.MODE_PRIVATE);
        lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);

        web = new WebView(this);
        WebSettings ws = web.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setAllowFileAccess(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        // Weasel ist selbst dunkel: Android soll die Seite im Dunkelmodus nicht umfärben (sonst wird das Logo hell)
        if (Build.VERSION.SDK_INT >= 33) ws.setAlgorithmicDarkeningAllowed(false);
        web.addJavascriptInterface(new Bruecke(), "Android");
        // Eigene Dialoge für alert/confirm/prompt – ohne die Android-Zeile „Auf der Seite file:// steht:“
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsAlert(WebView v, String url, String text, JsResult r) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(text)
                        .setPositiveButton(ok(), (d, w) -> r.confirm())
                        .setOnCancelListener(d -> r.confirm())
                        .show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView v, String url, String text, JsResult r) {
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(text)
                        .setPositiveButton(ok(), (d, w) -> r.confirm())
                        .setNegativeButton(abbrechen(), (d, w) -> r.cancel())
                        .setOnCancelListener(d -> r.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsPrompt(WebView v, String url, String text, String vorgabe, JsPromptResult r) {
                EditText eingabe = new EditText(MainActivity.this);
                eingabe.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
                eingabe.setSingleLine(true);
                if (vorgabe != null) { eingabe.setText(vorgabe); eingabe.selectAll(); }
                FrameLayout rahmen = new FrameLayout(MainActivity.this);
                int abstand = (int) (22 * getResources().getDisplayMetrics().density);
                rahmen.setPadding(abstand, abstand / 3, abstand, 0);
                rahmen.addView(eingabe);
                AlertDialog dialog = new AlertDialog.Builder(MainActivity.this)
                        .setTitle(text)
                        .setView(rahmen)
                        .setPositiveButton(ok(), (d, w) -> r.confirm(eingabe.getText().toString()))
                        .setNegativeButton(abbrechen(), (d, w) -> r.cancel())
                        .setOnCancelListener(d -> r.cancel())
                        .create();
                dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE);
                dialog.show();
                eingabe.requestFocus();
                return true;
            }
        });
        // Eigene Seiten in der App, alles andere (z. B. Google-Maps-Link) im passenden Programm öffnen
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri u = req.getUrl();
                if ("file".equals(u.getScheme())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception e) {
                    js("window.weaselMeldung && weaselMeldung('Cannot open this link')");
                }
                return true;
            }

            // Nach jedem Seitenwechsel (Home ↔ Planer) die zuletzt bekannte Position sofort nachreichen
            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                // Seiten-Prozess vom System beendet: neu anlegen statt abzustürzen, die Fahrt kommt über ?wieder=1 zurück
                recreate();
                return true;
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (letzteBekannte != null) sende(letzteBekannte, quelleVon(letzteBekannte, true));
            }
        });

        // Inhalte nicht unter Status- und Navigationsleiste legen
        web.setOnApplyWindowInsetsListener((v, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets b = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime());
                v.setPadding(b.left, b.top, b.right, b.bottom);
            } else {
                v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });

        // Zurück-Taste: im Planer zurück zur Startseite, sonst App in den Hintergrund
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::zurueck);
        }

        setContentView(web);
        // vom System neu angelegt (im Hintergrund beendet, Bildschirm geändert): die Seite holt die laufende Fahrt zurück
        web.loadUrl("file:///android_asset/index.html" + (savedInstanceState != null ? "?wieder=1" : ""));

        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                tts.setAudioAttributes(new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build());
                ttsBereit = true;
                stelleStimme();
            }
        });

        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION}, ANFRAGE_GPS);
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] rechte, int[] ergebnis) {
        super.onRequestPermissionsResult(code, rechte, ergebnis);
        if (code == ANFRAGE_GPS) starteGps();
    }

    @Override
    protected void onResume() {
        super.onResume();
        js("window.weaselWieder && weaselWieder()");   // Seite: Position nach der Pause neu einordnen
        starteGps();
        letztesGps = SystemClock.elapsedRealtime();
        gpsGeduld = 30000;
        wache.removeCallbacks(gpsWache);
        wache.postDelayed(gpsWache, 5000);
    }

    // GPS-Wache: Kommen im Vordergrund keine Messungen mehr, GPS neu anfordern (dasselbe, was sonst nur ein
    // App-Wechsel tat). Nach 10 s Stille, danach immer seltener – in der Tiefgarage soll das GPS in Ruhe suchen.
    private final Handler wache = new Handler(Looper.getMainLooper());
    private long letztesGps, gpsGeduld;
    private final Runnable gpsWache = new Runnable() {
        @Override
        public void run() {
            if (SystemClock.elapsedRealtime() - letztesGps > gpsGeduld) {
                gpsGeduld = Math.min(gpsGeduld * 2, 120000);
                letztesGps = SystemClock.elapsedRealtime();
                lm.removeUpdates(MainActivity.this);
                fordereGps();
            }
            wache.postDelayed(this, 5000);
        }
    };

    // ---- GPS-Mitschnitt: jede rohe Messung als Zeile in Android/data/app.weasel/files/gps/JJJJ-MM-TT.csv
    // (nur auf dem Telefon; Dateien älter als 14 Tage werden gelöscht)
    private volatile boolean mitschnitt = true;
    private java.io.Writer mitschnittDatei;
    private String mitschnittTag = "";
    private int mitschnittZeilen = 0;

    private void schreibeMitschnitt(Location l) {
        if (!mitschnitt) return;
        try {
            String tag = new java.text.SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new java.util.Date());
            if (mitschnittDatei == null || !tag.equals(mitschnittTag)) {
                schliesseMitschnitt();
                java.io.File ordner = new java.io.File(getExternalFilesDir(null), "gps");
                if (!ordner.isDirectory() && !ordner.mkdirs()) return;
                java.io.File[] alte = ordner.listFiles();
                if (alte != null) for (java.io.File f : alte)
                    if (System.currentTimeMillis() - f.lastModified() > 14L * 86400000L) f.delete();
                java.io.File datei = new java.io.File(ordner, tag + ".csv");
                boolean neu = !datei.exists();
                mitschnittDatei = new java.io.BufferedWriter(new java.io.FileWriter(datei, true));
                if (neu) mitschnittDatei.write("zeit_ms,alter_ms,quelle,lat,lng,genau_m,richtung,richtung_genau,tempo_ms,tempo_genau\n");
                mitschnittTag = tag;
            }
            long alter = (SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1000000L;
            mitschnittDatei.write(String.format(Locale.US, "%d,%d,%s,%.7f,%.7f,%.1f,%.1f,%.1f,%.2f,%.2f\n",
                    System.currentTimeMillis(), alter, l.getProvider(), l.getLatitude(), l.getLongitude(),
                    l.hasAccuracy() ? l.getAccuracy() : -1f, l.hasBearing() ? l.getBearing() : -1f,
                    l.hasBearingAccuracy() ? l.getBearingAccuracyDegrees() : -1f,
                    l.hasSpeed() ? l.getSpeed() : -1f, l.hasSpeedAccuracy() ? l.getSpeedAccuracyMetersPerSecond() : -1f));
            if (++mitschnittZeilen % 10 == 0) mitschnittDatei.flush();
        } catch (Exception e) {
            schliesseMitschnitt();
        }
    }

    private void schliesseMitschnitt() {
        try { if (mitschnittDatei != null) mitschnittDatei.close(); } catch (Exception ignoriert) { }
        mitschnittDatei = null;
    }

    @Override
    protected void onPause() {
        super.onPause();
        schliesseMitschnitt();
        wache.removeCallbacks(gpsWache);
        lm.removeUpdates(this);
        js("window.weaselPause && weaselPause()");
        // Zeitpunkt sofort hier sichern (nicht erst über JS): beim Öffnen kommt die App so wieder, wie sie war,
        // wenn sie vor weniger als 12 h benutzt wurde – auch wenn das System sie inzwischen ganz beendet hat
        speicher.edit().putString("pauseZeit", String.valueOf(System.currentTimeMillis())).apply();
    }

    @Override
    protected void onDestroy() {
        if (tts != null) tts.shutdown();
        web.destroy();
        super.onDestroy();
    }

    /** Zurück-Taste: erst die Seite fragen (Karte → Home, Planer → Home), sonst App in den Hintergrund. */
    private void zurueck() {
        web.evaluateJavascript("(window.weaselZurueck && window.weaselZurueck()) ? 'ja' : 'nein'", wert -> {
            if (!"\"ja\"".equals(wert)) moveTaskToBack(true);
        });
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        zurueck();
    }

    /**
     * Standort: sofort die letzte bekannte Position (schnell, evtl. älter), dazu laufend
     * GPS (genau, braucht freien Himmel) und Netzwerk-Ortung über WLAN/Mobilfunk
     * (ungenauer, aber auch in Gebäuden sofort da). Die Seite bekommt die Quelle mit.
     */
    private void starteGps() {
        if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
                && checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            js("window.weaselGps && weaselGps('No location permission')");
            return;
        }
        for (String p : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, "fused"}) {
            try {
                Location l = lm.getLastKnownLocation(p);
                if (l != null && (letzteBekannte == null || l.getTime() > letzteBekannte.getTime())) letzteBekannte = l;
            } catch (Exception ignoriert) { /* Anbieter gibt es auf diesem Gerät nicht */ }
        }
        if (letzteBekannte != null) sende(letzteBekannte, quelleVon(letzteBekannte, true));

        fordereGps();
    }

    private void fordereGps() {
        boolean irgendwas = false;
        try {
            lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000, 0, this);
            irgendwas = true;
        } catch (Exception ignoriert) { }
        try {
            if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 5000, 0, this);
                irgendwas = true;
            }
        } catch (Exception ignoriert) { }
        js(irgendwas ? "window.weaselGps && weaselGps('suche')" : "window.weaselGps && weaselGps('Location unavailable')");
    }

    /** gps = echtes GPS, netz = WLAN/Mobilfunk, alt = gespeicherte letzte Position */
    private static String quelleVon(Location l, boolean alt) {
        if (alt && System.currentTimeMillis() - l.getTime() > 60000) return "alt";
        return LocationManager.GPS_PROVIDER.equals(l.getProvider()) ? "gps" : "netz";
    }

    private void sende(Location l, String quelle) {
        // letzter Wert: Alter der Messung in Sekunden (nach einer Pause kann die letzte bekannte Position veraltet sein)
        long alter = Math.max(0, (SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1000000000L);
        js(String.format(Locale.US, "window.weaselPosition && weaselPosition(%.7f,%.7f,%.1f,%.1f,%.2f,'%s',%d)",
                l.getLatitude(), l.getLongitude(),
                l.hasAccuracy() ? l.getAccuracy() : -1f,
                l.hasBearing() ? l.getBearing() : -1f,
                l.hasSpeed() ? l.getSpeed() : -1f, quelle, alter));
    }

    @Override
    public void onLocationChanged(Location l) {
        letzteBekannte = l;
        schreibeMitschnitt(l);
        if (LocationManager.GPS_PROVIDER.equals(l.getProvider())) { letztesGps = SystemClock.elapsedRealtime(); gpsGeduld = 10000; }
        sende(l, quelleVon(l, false));
    }

    @Override public void onProviderEnabled(String p) { js("window.weaselGps && weaselGps('suche')"); }
    @Override public void onProviderDisabled(String p) {
        if (LocationManager.GPS_PROVIDER.equals(p)) js("window.weaselGps && weaselGps('GPS is switched off')");
    }
    @Override public void onStatusChanged(String p, int s, Bundle b) { }

    private void js(String code) {
        runOnUiThread(() -> web.evaluateJavascript(code, null));
    }

    /** Schnittstelle für weasel.js (window.Android). */
    private class Bruecke {
        @JavascriptInterface
        public void sprich(String text) {
            if (ttsBereit) tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "weasel");
        }

        @JavascriptInterface
        public void setzeSprache(String code) {
            sprache = code == null ? "en" : code;
            runOnUiThread(MainActivity.this::stelleStimme);
        }

        @JavascriptInterface
        public void teile(String text) {
            Intent i = new Intent(Intent.ACTION_SEND);
            i.setType("text/plain");
            i.putExtra(Intent.EXTRA_TEXT, text);
            runOnUiThread(() -> startActivity(Intent.createChooser(i, "Share link")));
        }

        /** Die Seite bekommt keine Bilder mehr: Ansicht kurz aus- und einblenden, wie bei einem App-Wechsel. */
        @JavascriptInterface
        public void weckeAnzeige() {
            runOnUiThread(() -> {
                web.setVisibility(android.view.View.INVISIBLE);
                web.post(() -> { web.setVisibility(android.view.View.VISIBLE); web.invalidate(); });
            });
        }

        @JavascriptInterface
        public void gpsMitschnitt(boolean an) {
            runOnUiThread(() -> { mitschnitt = an; if (!an) schliesseMitschnitt(); });
        }

        @JavascriptInterface
        public void vibriere(int ms) {
            Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (v != null && v.hasVibrator()) v.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
        }

        @JavascriptInterface
        public void speichere(String schluessel, String wert) {
            speicher.edit().putString(schluessel, wert).apply();
        }

        @JavascriptInterface
        public String lade(String schluessel) {
            return speicher.getString(schluessel, null);
        }
    }
}

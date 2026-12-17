package com.eyesense.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    private static final int PERM_CODE = 100;
    private TextToSpeech tts;
    private boolean webViewSetup = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        this.getBridge().getWebView().getSettings().setDomStorageEnabled(true);
        this.getBridge().getWebView().getSettings().setJavaScriptEnabled(true);
        this.getBridge().getWebView().getSettings().setAllowFileAccess(true);
        this.getBridge().getWebView().getSettings().setAllowContentAccess(true);

        // TTS başlat
        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                int result = tts.setLanguage(new Locale("tr", "TR"));
                if (result == TextToSpeech.LANG_NOT_SUPPORTED || result == TextToSpeech.LANG_MISSING_DATA) {
                    tts.setLanguage(new Locale("en", "US"));
                }
            }
        });

        // JavaScript bridge
        getBridge().getWebView().post(() -> {
            getBridge().getWebView().addJavascriptInterface(new Object() {
                @android.webkit.JavascriptInterface
                public void speak(String text) {
                    if (tts != null && text != null && !text.isEmpty()) {
                        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, null);
                    }
                }

                @android.webkit.JavascriptInterface
                public void setLanguage(String lang) {
                    if (tts != null) {
                        Locale locale = "tr".equals(lang)
                                ? new Locale("tr", "TR")
                                : new Locale("en", "US");
                        int result = tts.setLanguage(locale);
                        if (result == TextToSpeech.LANG_NOT_SUPPORTED || result == TextToSpeech.LANG_MISSING_DATA) {
                            tts.setLanguage(new Locale("en", "US"));
                        }
                    }
                }
            }, "AndroidTTS");
        });

        // İzinleri sadece bir kere iste
        String[] perms = {
                Manifest.permission.CAMERA,
                Manifest.permission.RECORD_AUDIO,
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.POST_NOTIFICATIONS
        };

        boolean needRequest = false;
        for (String p : perms) {
            if (ContextCompat.checkSelfPermission(this, p) != PackageManager.PERMISSION_GRANTED) {
                needRequest = true;
                break;
            }
        }

        if (needRequest) {
            ActivityCompat.requestPermissions(this, perms, PERM_CODE);
        } else {
            setupWebView();
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (!webViewSetup) setupWebView();
    }

    private void setupWebView() {
        if (webViewSetup) return;
        webViewSetup = true;

        WebView wv = getBridge().getWebView();
        WebSettings ws = wv.getSettings();
        ws.setMediaPlaybackRequiresUserGesture(false);

        // Konum için gerekli
        ws.setGeolocationEnabled(true);

        wv.setWebChromeClient(new WebChromeClient() {
            // Kamera/mikrofon izni — otomatik ver, tekrar sorma
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> request.grant(request.getResources()));
            }

            // Konum izni — otomatik ver
            @Override
            public void onGeolocationPermissionsShowPrompt(String origin,
                                                           GeolocationPermissions.Callback callback) {
                callback.invoke(origin, true, true);
            }
        });
    }

    // onResume'da setupWebView ÇAĞIRILMIYOR — yeşil ışık sorunu bu yüzdendi
    @Override
    public void onResume() {
        super.onResume();
    }

    @Override
    public void onDestroy() {
        if (tts != null) {
            tts.stop();
            tts.shutdown();
        }
        super.onDestroy();
    }
}
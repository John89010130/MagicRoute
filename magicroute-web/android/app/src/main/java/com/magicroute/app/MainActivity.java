package com.magicroute.app;

import android.app.PictureInPictureParams;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.os.Build;
import android.os.Bundle;
import android.util.Rational;
import android.webkit.JavascriptInterface;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean isDeliveryActive = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // CRÍTICO: registrar o plugin Capacitor ANTES de super.onCreate()
        registerPlugin(MagicPipPlugin.class);
        super.onCreate(savedInstanceState);
        setupPipBridge();
    }

    @Override
    public void onStart() {
        super.onStart();
        setupPipBridge();
    }

    private void setupPipBridge() {
        try {
            if (bridge != null && bridge.getWebView() != null) {
                bridge.getWebView().addJavascriptInterface(new AndroidPipInterface(), "AndroidPip");
            }
        } catch (Exception e) {
            e.printStackTrace();
        }
    }

    public void setDeliveryActiveState(final boolean active) {
        isDeliveryActive = active;
        runOnUiThread(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
                            .setAspectRatio(new Rational(16, 9));
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        builder.setAutoEnterEnabled(active);
                    }
                    setPictureInPictureParams(builder.build());
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        });
    }

    public boolean enterPipModeInternal() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (!getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) {
                return false;
            }
            if (isInPictureInPictureMode()) {
                return true;
            }
            try {
                PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
                        .setAspectRatio(new Rational(16, 9));
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    builder.setAutoEnterEnabled(true);
                }
                PictureInPictureParams params = builder.build();
                setPictureInPictureParams(params);
                return enterPictureInPictureMode(params);
            } catch (Exception e) {
                e.printStackTrace();
            }
        }
        return false;
    }

    public class AndroidPipInterface {
        @JavascriptInterface
        public void setDeliveryActive(final boolean active) {
            setDeliveryActiveState(active);
        }

        @JavascriptInterface
        public void enterPiP() {
            runOnUiThread(() -> enterPipModeInternal());
        }

        @JavascriptInterface
        public boolean isPipSupported() {
            return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                    getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
        }
    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        // Funciona em Android 8 ao 16 sempre que há entrega ativa (Home ou troca de app)
        if (isDeliveryActive && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !isInPictureInPictureMode()) {
            enterPipModeInternal();
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        if (bridge != null && bridge.getWebView() != null) {
            final String script = "window.dispatchEvent(new CustomEvent('pip-change', { detail: { isInPip: " + isInPictureInPictureMode + " } }));";
            bridge.getWebView().post(() -> bridge.getWebView().evaluateJavascript(script, null));
        }
    }
}

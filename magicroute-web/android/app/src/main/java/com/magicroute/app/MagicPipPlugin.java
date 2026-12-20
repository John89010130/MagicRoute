package com.magicroute.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "MagicPip")
public class MagicPipPlugin extends Plugin {

    private MainActivity getMainActivity() {
        if (getActivity() instanceof MainActivity) {
            return (MainActivity) getActivity();
        }
        return null;
    }

    @PluginMethod
    public void isSupported(PluginCall call) {
        JSObject ret = new JSObject();
        boolean supported = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
        ret.put("supported", supported);
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        call.resolve(ret);
    }

    @PluginMethod
    public void setDeliveryActive(PluginCall call) {
        boolean active = Boolean.TRUE.equals(call.getBoolean("active", false));
        MainActivity act = getMainActivity();
        if (act != null) {
            act.setDeliveryActiveState(active);
            if (active) {
                requestNotificationPermissionIfNeeded(act);
            }
        }
        JSObject ret = new JSObject();
        ret.put("active", active);
        call.resolve(ret);
    }

    @PluginMethod
    public void enterPiP(PluginCall call) {
        MainActivity act = getMainActivity();
        if (act == null) {
            call.reject("Activity principal indisponível.");
            return;
        }
        act.runOnUiThread(() -> {
            boolean entered = act.enterPipModeInternal();
            JSObject ret = new JSObject();
            ret.put("entered", entered);
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void openNavigationWithPiP(PluginCall call) {
        final String app = call.getString("app", "waze");
        final String lat = call.getString("lat", "");
        final String lng = call.getString("lng", "");
        final String endereco = call.getString("endereco", "");

        final MainActivity act = getMainActivity();
        if (act == null) {
            call.reject("Activity principal indisponível.");
            return;
        }

        final boolean hasCoords = lat != null && !lat.trim().isEmpty() && !lat.trim().equals("0")
                && lng != null && !lng.trim().isEmpty() && !lng.trim().equals("0");

        act.runOnUiThread(() -> {
            // 1. Garante notificação liberada no Android 13+ e ativa estado de entrega
            requestNotificationPermissionIfNeeded(act);
            act.setDeliveryActiveState(true);

            // 2. Entra em modo Picture-in-Picture ANTES de lançar Waze/Maps em nova task
            boolean enteredPip = act.enterPipModeInternal();

            // 3. Aguarda 380ms para o Android fixar a janela PiP no topo e abre Waze/Maps com FLAG_ACTIVITY_NEW_TASK
            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                String launched = launchExternalNav(act, app, hasCoords, lat, lng, endereco);
                JSObject ret = new JSObject();
                ret.put("enteredPip", enteredPip);
                ret.put("launched", launched);
                call.resolve(ret);
            }, 380);
        });
    }

    private void requestNotificationPermissionIfNeeded(MainActivity act) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(act, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(act, new String[]{Manifest.permission.POST_NOTIFICATIONS}, 9001);
            }
        }
    }

    private String launchExternalNav(MainActivity act, String app, boolean hasCoords, String lat, String lng, String endereco) {
        String encodedEnd = Uri.encode(endereco != null ? endereco : "");
        try {
            if ("waze".equalsIgnoreCase(app)) {
                String uriStr = hasCoords
                        ? "waze://?ll=" + lat.trim() + "," + lng.trim() + "&navigate=yes"
                        : "waze://?q=" + encodedEnd + "&navigate=yes";
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(uriStr));
                intent.setPackage("com.waze");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                try {
                    act.startActivity(intent);
                    return "waze-app";
                } catch (Exception e) {
                    // Fallback Waze universal link no navegador externo
                    String webStr = hasCoords
                            ? "https://waze.com/ul?ll=" + lat.trim() + "," + lng.trim() + "&navigate=yes"
                            : "https://waze.com/ul?q=" + encodedEnd + "&navigate=yes";
                    Intent webIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(webStr));
                    webIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivity(webIntent);
                    return "waze-web";
                }
            } else {
                String uriStr = hasCoords
                        ? "google.navigation:q=" + lat.trim() + "," + lng.trim()
                        : "google.navigation:q=" + encodedEnd;
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(uriStr));
                intent.setPackage("com.google.android.apps.maps");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                try {
                    act.startActivity(intent);
                    return "maps-app";
                } catch (Exception e) {
                    String webStr = hasCoords
                            ? "https://www.google.com/maps/dir/?api=1&destination=" + lat.trim() + "," + lng.trim() + "&travelmode=driving"
                            : "https://www.google.com/maps/dir/?api=1&destination=" + encodedEnd + "&travelmode=driving";
                    Intent webIntent = new Intent(Intent.ACTION_VIEW, Uri.parse(webStr));
                    webIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivity(webIntent);
                    return "maps-web";
                }
            }
        } catch (Exception e) {
            e.printStackTrace();
            return "error:" + e.getMessage();
        }
    }
}

package com.magicroute.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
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
                requestPermissionsIfNeeded(act);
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
    public void startNativeGps(PluginCall call) {
        final String idEmpresa = call.getString("idEmpresa", "");
        final String idLote = call.getString("idLote", "");
        final String numeroPedido = call.getString("numeroPedido", "");
        final String nomeCliente = call.getString("nomeCliente", "");
        final String apiUrl = call.getString("apiUrl", "https://api.startapp.net.br");
        final String authToken = call.getString("authToken", "");

        final MainActivity act = getMainActivity();
        if (act == null) {
            call.reject("Activity principal indisponível.");
            return;
        }

        if (idEmpresa == null || idEmpresa.isEmpty() || idLote == null || idLote.isEmpty() || numeroPedido == null || numeroPedido.isEmpty()) {
            call.reject("Parâmetros obrigatórios (idEmpresa, idLote, numeroPedido) ausentes.");
            return;
        }

        act.runOnUiThread(() -> {
            requestPermissionsIfNeeded(act);

            boolean hasLoc = ContextCompat.checkSelfPermission(act, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    || ContextCompat.checkSelfPermission(act, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;

            if (!hasLoc) {
                JSObject ret = new JSObject();
                ret.put("started", false);
                ret.put("reason", "missing_location_permission");
                call.resolve(ret);
                return;
            }

            try {
                Intent svc = new Intent(act, MagicGpsService.class);
                svc.setAction(MagicGpsService.ACTION_START);
                svc.putExtra(MagicGpsService.EXTRA_ID_EMPRESA, idEmpresa);
                svc.putExtra(MagicGpsService.EXTRA_ID_LOTE, idLote);
                svc.putExtra(MagicGpsService.EXTRA_NUMERO_PEDIDO, numeroPedido);
                svc.putExtra(MagicGpsService.EXTRA_NOME_CLIENTE, nomeCliente);
                svc.putExtra(MagicGpsService.EXTRA_API_URL, apiUrl);
                svc.putExtra(MagicGpsService.EXTRA_AUTH_TOKEN, authToken);

                ContextCompat.startForegroundService(act, svc);
                act.setDeliveryActiveState(true);
                requestBatteryOptimizationIfNeeded(act);

                JSObject ret = new JSObject();
                ret.put("started", true);
                call.resolve(ret);
            } catch (Exception e) {
                JSObject ret = new JSObject();
                ret.put("started", false);
                ret.put("reason", e.getMessage());
                call.resolve(ret);
            }
        });
    }

    @PluginMethod
    public void stopNativeGps(PluginCall call) {
        final MainActivity act = getMainActivity();
        if (act != null) {
            act.runOnUiThread(() -> {
                try {
                    Intent svc = new Intent(act, MagicGpsService.class);
                    svc.setAction(MagicGpsService.ACTION_STOP);
                    act.startService(svc);
                } catch (Exception ignored) {
                    try {
                        act.stopService(new Intent(act, MagicGpsService.class));
                    } catch (Exception ignored2) {}
                }
                act.setDeliveryActiveState(false);
            });
        }
        JSObject ret = new JSObject();
        ret.put("stopped", true);
        call.resolve(ret);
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
            requestPermissionsIfNeeded(act);
            act.setDeliveryActiveState(true);

            boolean enteredPip = act.enterPipModeInternal();

            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                String launched = launchExternalNav(act, app, hasCoords, lat, lng, endereco);
                JSObject ret = new JSObject();
                ret.put("enteredPip", enteredPip);
                ret.put("launched", launched);
                call.resolve(ret);
            }, 380);
        });
    }

    private void requestPermissionsIfNeeded(MainActivity act) {
        java.util.ArrayList<String> needed = new java.util.ArrayList<>();
        if (ContextCompat.checkSelfPermission(act, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.ACCESS_FINE_LOCATION);
        }
        if (ContextCompat.checkSelfPermission(act, Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.ACCESS_COARSE_LOCATION);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                ContextCompat.checkSelfPermission(act, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (!needed.isEmpty()) {
            ActivityCompat.requestPermissions(act, needed.toArray(new String[0]), 9001);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
                ContextCompat.checkSelfPermission(act, Manifest.permission.ACCESS_BACKGROUND_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            // Etapa 2 obrigatória no Android 10–16: só pede localização em segundo plano após a permissão principal
            android.content.SharedPreferences prefs = act.getSharedPreferences("magicroute_bg_perm", android.content.Context.MODE_PRIVATE);
            if (!prefs.getBoolean("asked_bg_once", false)) {
                prefs.edit().putBoolean("asked_bg_once", true).apply();
                ActivityCompat.requestPermissions(act, new String[]{Manifest.permission.ACCESS_BACKGROUND_LOCATION}, 9002);
            }
        }
    }

    private void requestBatteryOptimizationIfNeeded(MainActivity act) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                PowerManager pm = (PowerManager) act.getSystemService(android.content.Context.POWER_SERVICE);
                String pkg = act.getPackageName();
                if (pm != null && !pm.isIgnoringBatteryOptimizations(pkg)) {
                    android.content.SharedPreferences prefs = act.getSharedPreferences("magicroute_battery_prompt", android.content.Context.MODE_PRIVATE);
                    if (!prefs.getBoolean("asked_once", false)) {
                        prefs.edit().putBoolean("asked_once", true).apply();
                        Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                        intent.setData(Uri.parse("package:" + pkg));
                        act.startActivity(intent);
                    }
                }
            } catch (Exception ignored) {}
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

package com.magicroute.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Foreground Service nativo Android para rastreamento GPS contínuo em segundo plano.
 * Captura coordenadas via LocationManager (GPS + Fused + Network) e envia diretamente
 * para a API MagicRoute via HttpURLConnection em Java, sem depender do WebView/JS.
 */
public class MagicGpsService extends Service {
    private static final String TAG = "MagicGpsService";
    private static final String CHANNEL_ID = "magicroute_gps_channel";
    private static final int NOTIFICATION_ID = 4102;
    private static final String PREFS_NAME = "magicroute_native_gps_prefs";
    private static final String KEY_QUEUE = "offline_queue_json";
    private static final int MAX_QUEUE_SIZE = 500;

    public static final String ACTION_START = "com.magicroute.app.ACTION_START_GPS";
    public static final String ACTION_STOP = "com.magicroute.app.ACTION_STOP_GPS";

    public static final String EXTRA_ID_EMPRESA = "idEmpresa";
    public static final String EXTRA_ID_LOTE = "idLote";
    public static final String EXTRA_NUMERO_PEDIDO = "numeroPedido";
    public static final String EXTRA_NOME_CLIENTE = "nomeCliente";
    public static final String EXTRA_API_URL = "apiUrl";
    public static final String EXTRA_AUTH_TOKEN = "authToken";

    private LocationManager locationManager;
    private LocationListener locationListener;
    private PowerManager.WakeLock wakeLock;
    private ScheduledExecutorService scheduler;

    private volatile Location lastLocation;
    private volatile long lastSentTimestamp = 0L;
    private volatile double lastSentLat = 0.0;
    private volatile double lastSentLng = 0.0;
    private volatile int totalEnviados = 0;

    private volatile String idEmpresa = "";
    private volatile String idLote = "";
    private volatile String numeroPedido = "";
    private volatile String nomeCliente = "";
    private volatile String apiUrl = "https://api.startapp.net.br";
    private volatile String authToken = "";

    private static final int POST_OK = 1;
    private static final int POST_RETRY = 0;
    private static final int POST_DROP_4XX = -1;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MagicRoute::NativeGpsWakeLock");
            wakeLock.setReferenceCounted(false);
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            clearSessionPrefs();
            stopTrackingAndSelf();
            return START_NOT_STICKY;
        }

        if (intent != null && intent.hasExtra(EXTRA_ID_EMPRESA)) {
            idEmpresa = safeStr(intent.getStringExtra(EXTRA_ID_EMPRESA));
            idLote = safeStr(intent.getStringExtra(EXTRA_ID_LOTE));
            numeroPedido = safeStr(intent.getStringExtra(EXTRA_NUMERO_PEDIDO));
            nomeCliente = safeStr(intent.getStringExtra(EXTRA_NOME_CLIENTE));
            String urlExtra = safeStr(intent.getStringExtra(EXTRA_API_URL));
            if (!urlExtra.isEmpty()) apiUrl = urlExtra.replaceAll("/+$", "");
            String tokenExtra = safeStr(intent.getStringExtra(EXTRA_AUTH_TOKEN));
            if (!tokenExtra.isEmpty()) authToken = tokenExtra;
            saveSessionPrefs();
        } else {
            // Reinício automático pelo Android (START_STICKY): recarrega sessão salva
            loadSessionPrefs();
        }

        if (idEmpresa.isEmpty() || idLote.isEmpty() || numeroPedido.isEmpty()) {
            Log.w(TAG, "Sessão GPS vazia; encerrando serviço.");
            stopSelf();
            return START_NOT_STICKY;
        }

        if (!hasLocationPermission()) {
            Log.e(TAG, "Sem permissão de localização; não é possível iniciar ForegroundService location.");
            stopSelf();
            return START_NOT_STICKY;
        }

        Notification notification = buildNotification("Iniciando captura GPS...");
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception e) {
            Log.e(TAG, "Erro ao promover para ForegroundService: " + e.getMessage(), e);
            stopSelf();
            return START_NOT_STICKY;
        }

        acquireWakeLock();
        startLocationUpdates();
        startPeriodicSender();

        return START_STICKY;
    }

    private boolean hasLocationPermission() {
        return ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                || ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock != null && !wakeLock.isHeld()) {
                // Renovável em blocos de 4h (economia de bateria com proteção contínua)
                wakeLock.acquire(4 * 60 * 60 * 1000L);
            }
        } catch (Exception e) {
            Log.w(TAG, "Erro ao adquirir WakeLock: " + e.getMessage());
        }
    }

    private void startLocationUpdates() {
        stopLocationUpdates();
        if (locationManager == null || !hasLocationPermission()) return;

        locationListener = new LocationListener() {
            @Override
            public void onLocationChanged(Location location) {
                if (location == null) return;
                if (isBetterLocation(location, lastLocation)) {
                    lastLocation = location;
                }
            }

            @Override
            public void onStatusChanged(String provider, int status, Bundle extras) {}

            @Override
            public void onProviderEnabled(String provider) {}

            @Override
            public void onProviderDisabled(String provider) {}
        };

        boolean fusedAtivo = false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && locationManager.isProviderEnabled(LocationManager.FUSED_PROVIDER)) {
                // No Android 12+, FUSED_PROVIDER combina GPS + Wi-Fi + Rede com muito menos consumo de bateria
                locationManager.requestLocationUpdates(LocationManager.FUSED_PROVIDER, 8000L, 5f, locationListener, Looper.getMainLooper());
                Location last = locationManager.getLastKnownLocation(LocationManager.FUSED_PROVIDER);
                if (last != null && isBetterLocation(last, lastLocation)) lastLocation = last;
                fusedAtivo = true;
            }
        } catch (Exception e) {
            Log.w(TAG, "FUSED_PROVIDER indisponível: " + e.getMessage());
        }

        if (!fusedAtivo) {
            try {
                if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                    locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 8000L, 5f, locationListener, Looper.getMainLooper());
                    Location last = locationManager.getLastKnownLocation(LocationManager.GPS_PROVIDER);
                    if (last != null && isBetterLocation(last, lastLocation)) lastLocation = last;
                }
            } catch (Exception e) {
                Log.w(TAG, "GPS_PROVIDER indisponível: " + e.getMessage());
            }

            try {
                if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                    locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 12000L, 10f, locationListener, Looper.getMainLooper());
                    Location last = locationManager.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
                    if (last != null && isBetterLocation(last, lastLocation)) lastLocation = last;
                }
            } catch (Exception e) {
                Log.w(TAG, "NETWORK_PROVIDER indisponível: " + e.getMessage());
            }
        }
    }

    private void stopLocationUpdates() {
        try {
            if (locationManager != null && locationListener != null) {
                locationManager.removeUpdates(locationListener);
            }
        } catch (Exception ignored) {}
        locationListener = null;
    }

    private boolean isBetterLocation(Location candidate, Location current) {
        if (current == null) return true;
        long timeDelta = candidate.getTime() - current.getTime();
        if (timeDelta > 15000) return true;
        if (timeDelta < -15000) return false;
        boolean isNewer = timeDelta > 0;
        int accDelta = (int) (candidate.getAccuracy() - current.getAccuracy());
        if (accDelta < 0) return true;
        if (isNewer && accDelta <= 30) return true;
        return isNewer && candidate.getProvider() != null && candidate.getProvider().equals(LocationManager.GPS_PROVIDER);
    }

    private void startPeriodicSender() {
        if (scheduler != null && !scheduler.isShutdown()) {
            scheduler.shutdownNow();
        }
        scheduler = Executors.newSingleThreadScheduledExecutor();
        // scheduleWithFixedDelay evita acúmulo de disparos se a rede estiver lenta
        scheduler.scheduleWithFixedDelay(this::tickSendLocation, 2, 10, TimeUnit.SECONDS);
    }

    private String formatIsoUtc(long epochMs) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        sdf.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date(epochMs));
    }

    private void tickSendLocation() {
        try {
            acquireWakeLock();

            // 1. Tenta descarregar fila offline primeiro (com horário real de captura)
            flushOfflineQueue();

            // 2. Busca última posição conhecida se listener ainda não atualizou
            Location loc = lastLocation;
            if (loc == null) {
                loc = getBestLastKnown();
            }
            if (loc == null) {
                updateNotification("Aguardando sinal de satélite GPS...");
                return;
            }

            double lat = loc.getLatitude();
            double lng = loc.getLongitude();
            double acc = loc.hasAccuracy() ? loc.getAccuracy() : 0.0;
            if (lat == 0.0 && lng == 0.0) return;

            long now = System.currentTimeMillis();
            boolean mesmaPosicao = Math.abs(lat - lastSentLat) < 0.00005 && Math.abs(lng - lastSentLng) < 0.00005;
            if (mesmaPosicao && (now - lastSentTimestamp) < 15000L) {
                return;
            }

            String capturedIso = formatIsoUtc(now);
            int status = postPointToApi(idEmpresa, idLote, numeroPedido, lat, lng, acc, capturedIso);
            if (status == POST_OK) {
                lastSentLat = lat;
                lastSentLng = lng;
                lastSentTimestamp = now;
                totalEnviados++;
                String hora = new SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(new Date(now));
                updateNotification("Rota #" + idLote + " • Último envio " + hora + " (" + totalEnviados + " pts)");
                Log.d(TAG, "GPS enviado nativamente (" + totalEnviados + "): " + lat + ", " + lng);
            } else if (status == POST_RETRY) {
                enqueueOfflinePoint(idEmpresa, idLote, numeroPedido, lat, lng, acc, capturedIso);
                updateNotification("Sem sinal — ponto salvo na fila offline");
            } else {
                updateNotification("Sessão expirada — abra o app e faça login novamente");
            }
        } catch (Exception e) {
            Log.e(TAG, "Erro no tickSendLocation: " + e.getMessage(), e);
        }
    }

    private Location getBestLastKnown() {
        if (locationManager == null || !hasLocationPermission()) return null;
        Location best = null;
        String[] providers = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                ? new String[]{LocationManager.FUSED_PROVIDER, LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}
                : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER};
        for (String p : providers) {
            try {
                Location l = locationManager.getLastKnownLocation(p);
                if (l != null && isBetterLocation(l, best)) {
                    best = l;
                }
            } catch (Exception ignored) {}
        }
        return best;
    }

    private int postPointToApi(String emp, String lote, String ped, double lat, double lng, double acc, String dataRegistroIso) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(apiUrl + "/api/gps/gps-point?ngrok-skip-browser-warning=true");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(10000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            if (authToken != null && !authToken.isEmpty()) {
                conn.setRequestProperty("Authorization", "Bearer " + authToken);
            }
            conn.setRequestProperty("ngrok-skip-browser-warning", "true");

            JSONObject body = new JSONObject();
            body.put("IDEmpresa", emp);
            body.put("IDLote", lote);
            body.put("NumeroPedido", ped);
            body.put("Latitude", lat);
            body.put("Longitude", lng);
            body.put("Accuracy", Math.round(acc * 10.0) / 10.0);
            if (dataRegistroIso != null && !dataRegistroIso.isEmpty()) {
                body.put("DataRegistro", dataRegistroIso);
            }

            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bytes);
                os.flush();
            }

            int code = conn.getResponseCode();
            if (code >= 200 && code < 300) return POST_OK;
            if (code >= 400 && code < 500) {
                Log.w(TAG, "Ponto GPS rejeitado com HTTP " + code + " — descartando da fila.");
                return POST_DROP_4XX;
            }
            return POST_RETRY;
        } catch (Exception e) {
            Log.w(TAG, "Falha HTTP ao enviar ponto GPS: " + e.getMessage());
            return POST_RETRY;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private synchronized void enqueueOfflinePoint(String emp, String lote, String ped, double lat, double lng, double acc, String dataRegistroIso) {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            JSONArray arr = new JSONArray(prefs.getString(KEY_QUEUE, "[]"));
            JSONObject obj = new JSONObject();
            obj.put("IDEmpresa", emp);
            obj.put("IDLote", lote);
            obj.put("NumeroPedido", ped);
            obj.put("Latitude", lat);
            obj.put("Longitude", lng);
            obj.put("Accuracy", acc);
            obj.put("DataRegistro", dataRegistroIso);
            arr.put(obj);

            if (arr.length() > MAX_QUEUE_SIZE) {
                JSONArray trimmed = new JSONArray();
                for (int i = arr.length() - MAX_QUEUE_SIZE; i < arr.length(); i++) {
                    trimmed.put(arr.get(i));
                }
                arr = trimmed;
            }
            prefs.edit().putString(KEY_QUEUE, arr.toString()).apply();
        } catch (Exception e) {
            Log.e(TAG, "Erro ao salvar fila offline: " + e.getMessage());
        }
    }

    private synchronized void flushOfflineQueue() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            String raw = prefs.getString(KEY_QUEUE, "[]");
            if (raw == null || raw.equals("[]")) return;
            JSONArray arr = new JSONArray(raw);
            if (arr.length() == 0) return;

            JSONArray remaining = new JSONArray();
            boolean failedNetwork = false;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.getJSONObject(i);
                if (!failedNetwork) {
                    int status = postPointToApi(
                            o.optString("IDEmpresa"),
                            o.optString("IDLote"),
                            o.optString("NumeroPedido"),
                            o.optDouble("Latitude"),
                            o.optDouble("Longitude"),
                            o.optDouble("Accuracy", 0.0),
                            o.optString("DataRegistro", "")
                    );
                    if (status == POST_OK) {
                        totalEnviados++;
                    } else if (status == POST_DROP_4XX) {
                        // Descarta ponto 4xx para não travar os demais pontos da fila
                    } else {
                        failedNetwork = true;
                        remaining.put(o);
                    }
                } else {
                    remaining.put(o);
                }
            }
            prefs.edit().putString(KEY_QUEUE, remaining.toString()).apply();
        } catch (Exception e) {
            Log.e(TAG, "Erro ao reenviar fila offline: " + e.getMessage());
        }
    }

    private void saveSessionPrefs() {
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit()
                .putString(EXTRA_ID_EMPRESA, idEmpresa)
                .putString(EXTRA_ID_LOTE, idLote)
                .putString(EXTRA_NUMERO_PEDIDO, numeroPedido)
                .putString(EXTRA_NOME_CLIENTE, nomeCliente)
                .putString(EXTRA_API_URL, apiUrl)
                .putString(EXTRA_AUTH_TOKEN, authToken)
                .apply();
    }

    private void loadSessionPrefs() {
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        idEmpresa = prefs.getString(EXTRA_ID_EMPRESA, "");
        idLote = prefs.getString(EXTRA_ID_LOTE, "");
        numeroPedido = prefs.getString(EXTRA_NUMERO_PEDIDO, "");
        nomeCliente = prefs.getString(EXTRA_NOME_CLIENTE, "");
        apiUrl = prefs.getString(EXTRA_API_URL, "https://api.startapp.net.br");
        authToken = prefs.getString(EXTRA_AUTH_TOKEN, "");
    }

    private void clearSessionPrefs() {
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit()
                .remove(EXTRA_ID_EMPRESA)
                .remove(EXTRA_ID_LOTE)
                .remove(EXTRA_NUMERO_PEDIDO)
                .remove(EXTRA_NOME_CLIENTE)
                .remove(EXTRA_AUTH_TOKEN)
                .apply();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "Rastreamento de Entregas MagicRoute",
                    NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Mantém o envio contínuo de localização durante entregas em andamento.");
            channel.setShowBadge(false);
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(channel);
        }
    }

    private Notification buildNotification(String statusText) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent pendingIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        String title = nomeCliente != null && !nomeCliente.isEmpty()
                ? "MagicRoute • Em rota: " + nomeCliente
                : "MagicRoute • Rastreamento GPS Ativo";

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setContentTitle(title)
                .setContentText(statusText)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
                .setContentIntent(pendingIntent)
                .build();
    }

    private void updateNotification(String statusText) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NOTIFICATION_ID, buildNotification(statusText));
            }
        } catch (Exception ignored) {}
    }

    private void stopTrackingAndSelf() {
        if (scheduler != null && !scheduler.isShutdown()) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        stopLocationUpdates();
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        stopSelf();
    }

    @Override
    public void onDestroy() {
        if (scheduler != null && !scheduler.isShutdown()) {
            scheduler.shutdownNow();
        }
        stopLocationUpdates();
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private String safeStr(String v) {
        return v == null ? "" : v.trim();
    }
}

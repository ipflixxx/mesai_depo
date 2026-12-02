package com.mesai.app;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

@CapacitorPlugin(
    name = "MesaiAutoTrack",
    permissions = {
        @Permission(
            alias = "location",
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            }
        ),
        @Permission(
            alias = "backgroundLocation",
            strings = {
                Manifest.permission.ACCESS_BACKGROUND_LOCATION
            }
        )
    }
)
public class MesaiAutoTrackPlugin extends Plugin {
    private boolean receiverRegistered = false;

    private final BroadcastReceiver eventQueuedReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            dispatchQueuedEvents();
        }
    };

    @Override
    public void load() {
        super.load();
        if (!receiverRegistered && getContext() != null) {
            try {
                IntentFilter filter = new IntentFilter(MesaiAutoTrackEngine.ACTION_EVENT_QUEUED);
                ContextCompat.registerReceiver(
                    getContext().getApplicationContext(),
                    eventQueuedReceiver,
                    filter,
                    ContextCompat.RECEIVER_NOT_EXPORTED
                );
                receiverRegistered = true;
            } catch (Exception ignored) {
                receiverRegistered = false;
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (receiverRegistered && getContext() != null) {
            try {
                getContext().getApplicationContext().unregisterReceiver(eventQueuedReceiver);
            } catch (Exception ignored) {
            }
            receiverRegistered = false;
        }
        super.handleOnDestroy();
    }

    private void dispatchQueuedEvents() {
        if (getContext() == null) return;
        JSONArray arr = MesaiAutoTrackPrefs.consumePendingEvents(getContext());
        for (int i = 0; i < arr.length(); i++) {
            JSONObject obj = arr.optJSONObject(i);
            if (obj == null) continue;
            try {
                notifyListeners("autoTrackEvent", JSObject.fromJSONObject(obj));
            } catch (Exception ignored) {
            }
        }
    }

    private JSObject buildStatusPayload(Context context) {
        JSObject ret = new JSObject();
        ret.put("isNativeAndroid", true);
        ret.put("foregroundLocationGranted", MesaiAutoTrackEngine.hasForegroundLocationPermission(context));
        ret.put("backgroundLocationGranted", MesaiAutoTrackEngine.hasBackgroundLocationPermission(context));
        ret.put("notificationsGranted", MesaiAutoTrackEngine.hasNotificationsPermission(context));
        ret.put("batteryOptimizationIgnored", MesaiAutoTrackEngine.isBatteryOptimizationIgnored(context));
        ret.put("geofenceRegistered", MesaiAutoTrackPrefs.isGeofenceRegistered(context));
        ret.put("isInsideWorkplace", MesaiAutoTrackPrefs.isInsideWorkplace(context));

        String activeDate = MesaiAutoTrackPrefs.getActiveSessionDate(context);
        long activeStart = MesaiAutoTrackPrefs.getActiveSessionStartMillis(context);
        long tentExit = MesaiAutoTrackPrefs.getTentativeExitMillis(context);

        ret.put("activeSessionDate", activeDate.isEmpty() ? JSONObject.NULL : activeDate);
        ret.put("activeSessionStartMillis", activeStart > 0L ? activeStart : JSONObject.NULL);
        ret.put("tentativeExitMillis", tentExit > 0L ? tentExit : JSONObject.NULL);

        String err = MesaiAutoTrackPrefs.getLastError(context);
        ret.put("lastError", err.isEmpty() ? JSONObject.NULL : err);
        return ret;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(buildStatusPayload(getContext()));
    }

    @PluginMethod
    public void saveConfig(PluginCall call) {
        Context ctx = getContext();
        String workplaceName = call.getString("workplaceName", "");
        Double lat = call.getDouble("latitude");
        Double lng = call.getDouble("longitude");
        int radius = call.getInt("radiusMeters", 200);
        boolean autoOvertimeEnabled = Boolean.TRUE.equals(call.getBoolean("autoOvertimeEnabled", false));
        int graceMinutes = call.getInt("graceMinutes", 15);
        boolean notifyOnStart = Boolean.TRUE.equals(call.getBoolean("notifyOnStart", true));
        boolean notifyOnComplete = Boolean.TRUE.equals(call.getBoolean("notifyOnComplete", true));
        boolean autoLeaveEnabled = Boolean.TRUE.equals(call.getBoolean("autoLeaveEnabled", false));
        String workStartTime = call.getString("workStartTime", "09:00");
        String workEndTime = call.getString("workEndTime", "18:00");

        Set<Integer> workdays = new HashSet<>();
        JSArray wdArr = call.getArray("workdays");
        if (wdArr != null) {
            for (int i = 0; i < wdArr.length(); i++) {
                try {
                    workdays.add(wdArr.getInt(i));
                } catch (Exception ignored) {
                }
            }
        }

        Set<String> holidayDates = new HashSet<>();
        JSArray holArr = call.getArray("holidayDates");
        if (holArr != null) {
            for (int i = 0; i < holArr.length(); i++) {
                try {
                    holidayDates.add(holArr.getString(i));
                } catch (Exception ignored) {
                }
            }
        }

        Set<String> recordedDates = new HashSet<>();
        JSArray recArr = call.getArray("recordedDates");
        if (recArr != null) {
            for (int i = 0; i < recArr.length(); i++) {
                try {
                    recordedDates.add(recArr.getString(i));
                } catch (Exception ignored) {
                }
            }
        }

        JSObject notifStrings = call.getObject("notificationStrings");
        if (notifStrings != null) {
            String[] keys = new String[] {
                "channelName",
                "channelDesc",
                "overtimeStartTitle",
                "overtimeStartBody",
                "overtimeCompleteTitle",
                "overtimeCompleteBody",
                "autoLeaveTitle",
                "autoLeaveBody",
                "uncertainLeaveTitle",
                "uncertainLeaveBody"
            };
            for (String k : keys) {
                String v = notifStrings.getString(k);
                if (v != null && !v.trim().isEmpty()) {
                    MesaiAutoTrackPrefs.saveNotificationString(ctx, k, v);
                }
            }
        }

        JSArray schedArr = call.getArray("scheduleWindows");
        String scheduleWindowsJson = schedArr != null ? schedArr.toString() : "[]";

        MesaiAutoTrackPrefs.saveConfig(
            ctx,
            workplaceName,
            lat,
            lng,
            radius,
            autoOvertimeEnabled,
            graceMinutes,
            notifyOnStart,
            notifyOnComplete,
            autoLeaveEnabled,
            workStartTime,
            workEndTime,
            workdays,
            holidayDates,
            recordedDates,
            scheduleWindowsJson
        );

        MesaiAutoTrackEngine.rearmAll(ctx);
        call.resolve(buildStatusPayload(ctx));
    }

    @PluginMethod
    public void syncState(PluginCall call) {
        Context ctx = getContext();
        Set<String> recordedDates = new HashSet<>();
        JSArray recArr = call.getArray("recordedDates");
        if (recArr != null) {
            for (int i = 0; i < recArr.length(); i++) {
                try {
                    recordedDates.add(recArr.getString(i));
                } catch (Exception ignored) {
                }
            }
        }
        Set<String> holidayDates = new HashSet<>();
        JSArray holArr = call.getArray("holidayDates");
        if (holArr != null) {
            for (int i = 0; i < holArr.length(); i++) {
                try {
                    holidayDates.add(holArr.getString(i));
                } catch (Exception ignored) {
                }
            }
        }
        MesaiAutoTrackPrefs.syncDates(ctx, recordedDates, holidayDates);
        call.resolve(buildStatusPayload(ctx));
    }

    @PluginMethod
    public void getCurrentLocation(PluginCall call) {
        Context ctx = getContext();
        if (!MesaiAutoTrackEngine.hasForegroundLocationPermission(ctx)) {
            requestPermissionForAlias("location", call, "onLocationForFetchCallback");
            return;
        }
        performGetCurrentLocation(call);
    }

    @PermissionCallback
    private void onLocationForFetchCallback(PluginCall call) {
        if (!MesaiAutoTrackEngine.hasForegroundLocationPermission(getContext())) {
            call.reject("LOCATION_PERMISSION_DENIED");
            return;
        }
        performGetCurrentLocation(call);
    }

    private void performGetCurrentLocation(PluginCall call) {
        MesaiAutoTrackEngine.fetchSingleLocation(getContext(), true, (loc, err) -> {
            if (loc == null) {
                call.reject(err != null ? err : "LOCATION_UNAVAILABLE");
                return;
            }
            JSObject ret = new JSObject();
            ret.put("latitude", loc.getLatitude());
            ret.put("longitude", loc.getLongitude());
            ret.put("accuracyMeters", loc.hasAccuracy() ? loc.getAccuracy() : 0f);
            ret.put("provider", loc.getProvider() != null ? loc.getProvider() : "fused");
            ret.put("timestamp", loc.getTime() > 0L ? loc.getTime() : System.currentTimeMillis());
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void requestLocationPermissions(PluginCall call) {
        Context ctx = getContext();
        if (!MesaiAutoTrackEngine.hasForegroundLocationPermission(ctx)) {
            requestPermissionForAlias("location", call, "onForegroundPermissionCallback");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
            && Build.VERSION.SDK_INT < Build.VERSION_CODES.R
            && !MesaiAutoTrackEngine.hasBackgroundLocationPermission(ctx)) {
            requestPermissionForAlias("backgroundLocation", call, "onBackgroundPermissionCallback");
            return;
        }
        // On Android 11+ (API 30+), Android requires background ("Allow all the time") permission
        // via App Location Permission Settings screen; also re-arm geofence if already granted.
        MesaiAutoTrackEngine.rearmAll(ctx);
        call.resolve(buildStatusPayload(ctx));
    }

    @PermissionCallback
    private void onForegroundPermissionCallback(PluginCall call) {
        Context ctx = getContext();
        if (MesaiAutoTrackEngine.hasForegroundLocationPermission(ctx)
            && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
            && Build.VERSION.SDK_INT < Build.VERSION_CODES.R
            && getPermissionState("backgroundLocation") != PermissionState.GRANTED) {
            requestPermissionForAlias("backgroundLocation", call, "onBackgroundPermissionCallback");
            return;
        }
        MesaiAutoTrackEngine.rearmAll(ctx);
        call.resolve(buildStatusPayload(ctx));
    }

    @PermissionCallback
    private void onBackgroundPermissionCallback(PluginCall call) {
        MesaiAutoTrackEngine.rearmAll(getContext());
        call.resolve(buildStatusPayload(getContext()));
    }

    @PluginMethod
    public void openBackgroundLocationSettings(PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
        intent.setData(Uri.parse("package:" + ctx.getPackageName()));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(intent);
        } catch (Exception ignored) {
        }
        call.resolve();
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        Context ctx = getContext();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
                call.resolve();
                return;
            }
        } catch (Exception ignored) {
        }
        Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(fallback);
        } catch (Exception ignored) {
        }
        call.resolve();
    }

    @PluginMethod
    public void consumePendingEvents(PluginCall call) {
        JSONArray arr = MesaiAutoTrackPrefs.consumePendingEvents(getContext());
        JSArray out = new JSArray();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject obj = arr.optJSONObject(i);
            if (obj == null) continue;
            try {
                out.put(JSObject.fromJSONObject(obj));
            } catch (Exception ignored) {
            }
        }
        JSObject ret = new JSObject();
        ret.put("events", out);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearActiveOvertimeSession(PluginCall call) {
        MesaiAutoTrackPrefs.clearActiveSession(getContext());
        MesaiAutoTrackEngine.cancelExitVerificationAlarm(getContext());
        call.resolve(buildStatusPayload(getContext()));
    }
}

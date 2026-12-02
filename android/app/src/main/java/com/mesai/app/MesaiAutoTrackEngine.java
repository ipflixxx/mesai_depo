package com.mesai.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationManager;
import android.os.Build;
import android.os.PowerManager;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.google.android.gms.location.FusedLocationProviderClient;
import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingClient;
import com.google.android.gms.location.GeofencingRequest;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.Priority;
import com.google.android.gms.tasks.CancellationTokenSource;

import org.json.JSONObject;

import java.util.Calendar;
import java.util.Collections;
import java.util.Set;
import java.util.TimeZone;

final class MesaiAutoTrackEngine {
    static final String ACTION_SHIFT_END_CHECK = "com.mesai.app.ACTION_AUTOTRACK_SHIFT_END";
    static final String ACTION_EXIT_VERIFY = "com.mesai.app.ACTION_AUTOTRACK_EXIT_VERIFY";
    static final String ACTION_EOD_LEAVE_EVAL = "com.mesai.app.ACTION_AUTOTRACK_EOD_LEAVE";
    static final String ACTION_EVENT_QUEUED = "com.mesai.app.ACTION_AUTOTRACK_EVENT_QUEUED";

    private static final String GEOFENCE_ID = "mesai_workplace_geofence";
    private static final String CHANNEL_ID = "mesai_autotrack_channel";

    private static final int REQ_GEOFENCE = 8101;
    private static final int REQ_SHIFT_END = 8102;
    private static final int REQ_EXIT_VERIFY = 8103;
    private static final int REQ_EOD_LEAVE = 8104;

    private static final int NOTIF_START_ID = 8201;
    private static final int NOTIF_COMPLETE_ID = 8202;
    private static final int NOTIF_LEAVE_ID = 8203;
    private static final int NOTIF_UNCERTAIN_ID = 8204;

    interface LocationCheckCallback {
        void onResult(Location location, String error);
    }

    private MesaiAutoTrackEngine() {
    }

    static boolean hasForegroundLocationPermission(Context context) {
        return ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    }

    static boolean hasBackgroundLocationPermission(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            return hasForegroundLocationPermission(context);
        }
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.ACCESS_BACKGROUND_LOCATION
        ) == PackageManager.PERMISSION_GRANTED;
    }

    static boolean hasNotificationsPermission(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                return false;
            }
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    static boolean isBatteryOptimizationIgnored(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(context.getPackageName());
    }

    static boolean isGpsProviderEnabled(Context context) {
        try {
            LocationManager lm = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) return false;
            return lm.isProviderEnabled(LocationManager.GPS_PROVIDER)
                || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
        } catch (Exception ignored) {
            return false;
        }
    }

    static float distanceToWorkplace(Context context, Location loc) {
        float[] res = new float[1];
        Location.distanceBetween(
            loc.getLatitude(),
            loc.getLongitude(),
            MesaiAutoTrackPrefs.getLatitude(context),
            MesaiAutoTrackPrefs.getLongitude(context),
            res
        );
        return res[0];
    }

    static boolean isAccuracyAcceptable(Location loc, int radiusMeters) {
        if (loc == null) return false;
        if (!loc.hasAccuracy()) return true;
        float maxAcceptable = Math.max(90f, radiusMeters * 0.65f);
        return loc.getAccuracy() <= maxAcceptable;
    }

    static void rearmAll(Context context) {
        syncGeofence(context);
        scheduleShiftEndAlarm(context);
        scheduleEndOfDayLeaveAlarm(context);
    }

    @SuppressLint("MissingPermission")
    static void syncGeofence(Context context) {
        GeofencingClient client = LocationServices.getGeofencingClient(context.getApplicationContext());
        PendingIntent pi = getGeofencePendingIntent(context);

        boolean featureRequested =
            (MesaiAutoTrackPrefs.isAutoOvertimeEnabled(context) || MesaiAutoTrackPrefs.isAutoLeaveEnabled(context))
                && MesaiAutoTrackPrefs.hasWorkplaceCoords(context);

        if (!featureRequested || !hasForegroundLocationPermission(context) || !hasBackgroundLocationPermission(context)) {
            client.removeGeofences(pi);
            MesaiAutoTrackPrefs.setGeofenceRegistered(context, false);
            return;
        }

        double lat = MesaiAutoTrackPrefs.getLatitude(context);
        double lng = MesaiAutoTrackPrefs.getLongitude(context);
        float radius = Math.max(50f, (float) MesaiAutoTrackPrefs.getRadiusMeters(context));

        Geofence geofence = new Geofence.Builder()
            .setRequestId(GEOFENCE_ID)
            .setCircularRegion(lat, lng, radius)
            .setExpirationDuration(Geofence.NEVER_EXPIRE)
            .setLoiteringDelay(60 * 1000) // 60s dwell filter reduces GPS jitter false enters
            .setTransitionTypes(
                Geofence.GEOFENCE_TRANSITION_ENTER
                    | Geofence.GEOFENCE_TRANSITION_EXIT
                    | Geofence.GEOFENCE_TRANSITION_DWELL
            )
            .build();

        GeofencingRequest request = new GeofencingRequest.Builder()
            .setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_ENTER | GeofencingRequest.INITIAL_TRIGGER_DWELL)
            .addGeofence(geofence)
            .build();

        client.removeGeofences(pi).addOnCompleteListener(ignored -> {
            try {
                client.addGeofences(request, pi)
                    .addOnSuccessListener(unused -> {
                        MesaiAutoTrackPrefs.setGeofenceRegistered(context, true);
                        MesaiAutoTrackPrefs.setLastError(context, "");
                    })
                    .addOnFailureListener(err -> {
                        MesaiAutoTrackPrefs.setGeofenceRegistered(context, false);
                        MesaiAutoTrackPrefs.setLastError(context, err.getMessage());
                    });
            } catch (SecurityException se) {
                MesaiAutoTrackPrefs.setGeofenceRegistered(context, false);
                MesaiAutoTrackPrefs.setLastError(context, se.getMessage());
            }
        });
    }

    static PendingIntent getGeofencePendingIntent(Context context) {
        Intent intent = new Intent(context.getApplicationContext(), MesaiGeofenceReceiver.class);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            flags |= PendingIntent.FLAG_MUTABLE;
        }
        return PendingIntent.getBroadcast(
            context.getApplicationContext(),
            REQ_GEOFENCE,
            intent,
            flags
        );
    }

    private static PendingIntent getAlarmPendingIntent(Context context, String action, int requestCode) {
        Intent intent = new Intent(context.getApplicationContext(), MesaiAutoTrackAlarmReceiver.class);
        intent.setAction(action);
        return PendingIntent.getBroadcast(
            context.getApplicationContext(),
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static void scheduleExactSafe(Context context, long triggerMillis, PendingIntent pi) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null || triggerMillis <= 0L) return;
        am.cancel(pi);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (am.canScheduleExactAlarms()) {
                try {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMillis, pi);
                } catch (SecurityException se) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMillis, pi);
                }
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMillis, pi);
            }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerMillis, pi);
        } else {
            am.setExact(AlarmManager.RTC_WAKEUP, triggerMillis, pi);
        }
    }

    static void scheduleShiftEndAlarm(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        PendingIntent pi = getAlarmPendingIntent(context, ACTION_SHIFT_END_CHECK, REQ_SHIFT_END);
        if (am == null) return;
        am.cancel(pi);

        if (!MesaiAutoTrackPrefs.isAutoOvertimeEnabled(context)
            || !MesaiAutoTrackPrefs.hasWorkplaceCoords(context)) {
            return;
        }

        long now = System.currentTimeMillis();
        String today = MesaiAutoTrackPrefs.todayDate();

        for (int offset = -1; offset <= 14; offset++) {
            String anchorDate = MesaiAutoTrackPrefs.addDays(today, offset);
            MesaiAutoTrackPrefs.ScheduleWindow win = MesaiAutoTrackPrefs.getScheduleWindow(context, anchorDate);
            if (!win.isWorkday) continue;
            long endMillis = MesaiAutoTrackPrefs.computeShiftEndMillis(
                anchorDate,
                win.startMin,
                win.endMin,
                win.isOvernight
            );
            if (endMillis <= now + 5000L) continue;
            scheduleExactSafe(context, endMillis, pi);
            return;
        }
    }

    static void scheduleExitVerificationAlarm(Context context, long verifyAtMillis) {
        PendingIntent pi = getAlarmPendingIntent(context, ACTION_EXIT_VERIFY, REQ_EXIT_VERIFY);
        scheduleExactSafe(context, verifyAtMillis, pi);
    }

    static void cancelExitVerificationAlarm(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        PendingIntent pi = getAlarmPendingIntent(context, ACTION_EXIT_VERIFY, REQ_EXIT_VERIFY);
        if (am != null) {
            am.cancel(pi);
        }
    }

    static void scheduleEndOfDayLeaveAlarm(Context context) {
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        PendingIntent pi = getAlarmPendingIntent(context, ACTION_EOD_LEAVE_EVAL, REQ_EOD_LEAVE);
        if (am == null) return;
        am.cancel(pi);

        if (!MesaiAutoTrackPrefs.isAutoLeaveEnabled(context)
            || !MesaiAutoTrackPrefs.hasWorkplaceCoords(context)) {
            return;
        }

        long now = System.currentTimeMillis();
        for (int offset = 0; offset <= 2; offset++) {
            Calendar cal = Calendar.getInstance(TimeZone.getDefault());
            cal.add(Calendar.DAY_OF_YEAR, offset);
            cal.set(Calendar.HOUR_OF_DAY, 23);
            cal.set(Calendar.MINUTE, 15);
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
            if (cal.getTimeInMillis() > now + 5000L) {
                scheduleExactSafe(context, cal.getTimeInMillis(), pi);
                return;
            }
        }
    }

    @SuppressLint("MissingPermission")
    static void fetchSingleLocation(Context context, boolean highAccuracy, LocationCheckCallback cb) {
        if (!hasForegroundLocationPermission(context)) {
            cb.onResult(null, "PERMISSION_DENIED");
            return;
        }

        FusedLocationProviderClient fused = LocationServices.getFusedLocationProviderClient(context.getApplicationContext());
        CancellationTokenSource cts = new CancellationTokenSource();
        int priority = highAccuracy
            ? Priority.PRIORITY_HIGH_ACCURACY
            : Priority.PRIORITY_BALANCED_POWER_ACCURACY;

        try {
            fused.getCurrentLocation(priority, cts.getToken())
                .addOnSuccessListener(loc -> {
                    if (loc != null) {
                        cb.onResult(loc, null);
                    } else {
                        tryLastKnownLocation(context, fused, cb);
                    }
                })
                .addOnFailureListener(err -> tryLastKnownLocation(context, fused, cb));
        } catch (Exception e) {
            tryLastKnownLocation(context, fused, cb);
        }
    }

    @SuppressLint("MissingPermission")
    private static void tryLastKnownLocation(
        Context context,
        FusedLocationProviderClient fused,
        LocationCheckCallback cb
    ) {
        try {
            fused.getLastLocation()
                .addOnSuccessListener(loc -> {
                    if (loc != null) {
                        cb.onResult(loc, null);
                    } else {
                        Location fallback = queryLocationManagerFallback(context);
                        cb.onResult(fallback, fallback == null ? "LOCATION_UNAVAILABLE" : null);
                    }
                })
                .addOnFailureListener(err -> {
                    Location fallback = queryLocationManagerFallback(context);
                    cb.onResult(fallback, fallback == null ? err.getMessage() : null);
                });
        } catch (Exception e) {
            Location fallback = queryLocationManagerFallback(context);
            cb.onResult(fallback, fallback == null ? e.getMessage() : null);
        }
    }

    @SuppressLint("MissingPermission")
    private static Location queryLocationManagerFallback(Context context) {
        if (!hasForegroundLocationPermission(context)) return null;
        try {
            LocationManager lm = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
            if (lm == null) return null;
            Location gps = lm.getLastKnownLocation(LocationManager.GPS_PROVIDER);
            Location net = lm.getLastKnownLocation(LocationManager.NETWORK_PROVIDER);
            if (gps != null && net != null) {
                return gps.getTime() >= net.getTime() ? gps : net;
            }
            return gps != null ? gps : net;
        } catch (Exception ignored) {
            return null;
        }
    }

    static void handleGeofenceEnterOrDwell(Context context, Runnable onDone) {
        MesaiAutoTrackPrefs.setInsideWorkplace(context, true);
        // Cancel any pending exit verification if user stepped back into the workplace zone
        if (MesaiAutoTrackPrefs.getTentativeExitMillis(context) > 0L) {
            MesaiAutoTrackPrefs.setTentativeExitMillis(context, 0L);
            cancelExitVerificationAlarm(context);
        }
        if (onDone != null) onDone.run();
    }

    static void handleGeofenceExit(Context context, Runnable onDone) {
        if (!MesaiAutoTrackPrefs.hasWorkplaceCoords(context)) {
            MesaiAutoTrackPrefs.setInsideWorkplace(context, false);
            if (onDone != null) onDone.run();
            return;
        }

        // Verify with fresh location + accuracy + radius hysteresis buffer to filter GPS drift
        fetchSingleLocation(context, false, (loc, error) -> {
            int radius = MesaiAutoTrackPrefs.getRadiusMeters(context);
            if (loc != null && isAccuracyAcceptable(loc, radius)) {
                float dist = distanceToWorkplace(context, loc);
                float buffer = Math.min(35f, Math.max(10f, loc.getAccuracy() * 0.25f));
                if (dist <= radius + buffer) {
                    // GPS jitter only — user is still inside zone
                    MesaiAutoTrackPrefs.setInsideWorkplace(context, true);
                    if (onDone != null) onDone.run();
                    return;
                }
            }

            MesaiAutoTrackPrefs.setInsideWorkplace(context, false);
            String activeDate = MesaiAutoTrackPrefs.getActiveSessionDate(context);
            long startMillis = MesaiAutoTrackPrefs.getActiveSessionStartMillis(context);
            if (!activeDate.isEmpty() && startMillis > 0L) {
                long existingExit = MesaiAutoTrackPrefs.getTentativeExitMillis(context);
                long exitTimestamp = existingExit > 0L ? existingExit : System.currentTimeMillis();
                if (existingExit <= 0L) {
                    MesaiAutoTrackPrefs.setTentativeExitMillis(context, exitTimestamp);
                    int graceMinutes = MesaiAutoTrackPrefs.getGraceMinutes(context);
                    scheduleExitVerificationAlarm(context, exitTimestamp + graceMinutes * 60_000L);
                }
            }
            if (onDone != null) onDone.run();
        });
    }

    static void handleShiftEndCheck(Context context, Runnable onDone) {
        scheduleShiftEndAlarm(context);

        if (!MesaiAutoTrackPrefs.isAutoOvertimeEnabled(context)
            || !MesaiAutoTrackPrefs.hasWorkplaceCoords(context)) {
            if (onDone != null) onDone.run();
            return;
        }

        String today = MesaiAutoTrackPrefs.todayDate();
        String yesterday = MesaiAutoTrackPrefs.addDays(today, -1);
        Set<String> recorded = MesaiAutoTrackPrefs.getRecordedDates(context);
        if (!MesaiAutoTrackPrefs.getActiveSessionDate(context).isEmpty()) {
            if (onDone != null) onDone.run();
            return;
        }

        long nowCheck = System.currentTimeMillis();
        MesaiAutoTrackPrefs.ScheduleWindow yWin = MesaiAutoTrackPrefs.getScheduleWindow(context, yesterday);
        MesaiAutoTrackPrefs.ScheduleWindow tWin = MesaiAutoTrackPrefs.getScheduleWindow(context, today);

        String resolvedAnchorDate = null;
        long resolvedShiftEndMillis = 0L;

        if (yWin.isWorkday && yWin.isOvernight) {
            long yEndMillis = MesaiAutoTrackPrefs.computeShiftEndMillis(
                yesterday,
                yWin.startMin,
                yWin.endMin,
                true
            );
            long tStartMillis = tWin.isWorkday
                ? MesaiAutoTrackPrefs.computeShiftStartMillis(today, tWin.startMin)
                : Long.MAX_VALUE;
            if (nowCheck >= yEndMillis && nowCheck < tStartMillis) {
                resolvedAnchorDate = yesterday;
                resolvedShiftEndMillis = yEndMillis;
            }
        }

        if (resolvedAnchorDate == null && tWin.isWorkday) {
            long tEndMillis = MesaiAutoTrackPrefs.computeShiftEndMillis(
                today,
                tWin.startMin,
                tWin.endMin,
                tWin.isOvernight
            );
            if (nowCheck >= tEndMillis) {
                resolvedAnchorDate = today;
                resolvedShiftEndMillis = tEndMillis;
            }
        }

        if (resolvedAnchorDate == null || recorded.contains(resolvedAnchorDate)) {
            if (onDone != null) onDone.run();
            return;
        }

        final String anchorDate = resolvedAnchorDate;
        final long shiftEndMillis = resolvedShiftEndMillis;

        fetchSingleLocation(context, false, (loc, error) -> {
            int radius = MesaiAutoTrackPrefs.getRadiusMeters(context);
            boolean inside = MesaiAutoTrackPrefs.isInsideWorkplace(context);
            if (loc != null && isAccuracyAcceptable(loc, radius)) {
                inside = distanceToWorkplace(context, loc) <= radius;
                MesaiAutoTrackPrefs.setInsideWorkplace(context, inside);
            }

            if (inside && !recorded.contains(anchorDate)) {
                long now = Math.max(shiftEndMillis, System.currentTimeMillis());
                MesaiAutoTrackPrefs.startActiveSession(context, anchorDate, now);
                if (MesaiAutoTrackPrefs.shouldNotifyOnStart(context)) {
                    postAutoTrackNotification(
                        context,
                        NOTIF_START_ID,
                        MesaiAutoTrackPrefs.getNotificationString(
                            context, "overtimeStartTitle", "Otomatik mesai başladı"
                        ),
                        MesaiAutoTrackPrefs.getNotificationString(
                            context,
                            "overtimeStartBody",
                            "Normal mesai bitiminde iş yeri bölgesinde olduğunuz için mesai kaydı başlatıldı."
                        )
                    );
                }
            }
            if (onDone != null) onDone.run();
        });
    }

    static void handleExitVerificationAlarm(Context context, Runnable onDone) {
        String activeDate = MesaiAutoTrackPrefs.getActiveSessionDate(context);
        long startMillis = MesaiAutoTrackPrefs.getActiveSessionStartMillis(context);
        long tentativeExitMillis = MesaiAutoTrackPrefs.getTentativeExitMillis(context);
        if (activeDate.isEmpty() || startMillis <= 0L || tentativeExitMillis <= 0L) {
            if (onDone != null) onDone.run();
            return;
        }

        fetchSingleLocation(context, false, (loc, error) -> {
            int radius = MesaiAutoTrackPrefs.getRadiusMeters(context);
            if (loc != null && isAccuracyAcceptable(loc, radius)) {
                float dist = distanceToWorkplace(context, loc);
                if (dist <= radius) {
                    // User returned within grace period -> cancel exit and continue overtime
                    MesaiAutoTrackPrefs.setInsideWorkplace(context, true);
                    MesaiAutoTrackPrefs.setTentativeExitMillis(context, 0L);
                    if (onDone != null) onDone.run();
                    return;
                }
            }

            // Confirmed outside after grace period -> finalize overtime using REAL exit timestamp!
            MesaiAutoTrackPrefs.setInsideWorkplace(context, false);
            MesaiAutoTrackPrefs.clearActiveSession(context);

            long durationMin = Math.max(0L, (tentativeExitMillis - startMillis) / 60000L);
            if (durationMin >= 1L) {
                try {
                    JSONObject event = new JSONObject();
                    event.put("type", "auto_overtime");
                    event.put("id", "auto-ot-" + activeDate + "-" + tentativeExitMillis);
                    event.put("date", activeDate);
                    event.put("startMillis", startMillis);
                    event.put("verifiedExitMillis", tentativeExitMillis);
                    MesaiAutoTrackPrefs.enqueuePendingEvent(context, event);
                    MesaiAutoTrackPrefs.addRecordedDate(context, activeDate);
                    context.sendBroadcast(new Intent(ACTION_EVENT_QUEUED).setPackage(context.getPackageName()));

                    if (MesaiAutoTrackPrefs.shouldNotifyOnComplete(context)) {
                        long hrs = durationMin / 60;
                        long mins = durationMin % 60;
                        String durLabel = hrs > 0 ? (hrs + " sa " + mins + " dk") : (mins + " dk");
                        String title = MesaiAutoTrackPrefs.getNotificationString(
                            context, "overtimeCompleteTitle", "Otomatik mesai tamamlandı"
                        );
                        String bodyTpl = MesaiAutoTrackPrefs.getNotificationString(
                            context,
                            "overtimeCompleteBody",
                            "İş yerinden çıkışınız doğrulandı ({duration})."
                        );
                        postAutoTrackNotification(
                            context,
                            NOTIF_COMPLETE_ID,
                            title,
                            bodyTpl.replace("{duration}", durLabel)
                        );
                    }
                } catch (Exception ignored) {
                }
            }
            if (onDone != null) onDone.run();
        });
    }

    static void handleEndOfDayLeaveEvaluation(Context context, Runnable onDone) {
        scheduleEndOfDayLeaveAlarm(context);

        if (!MesaiAutoTrackPrefs.isAutoLeaveEnabled(context)
            || !MesaiAutoTrackPrefs.hasWorkplaceCoords(context)) {
            if (onDone != null) onDone.run();
            return;
        }

        String today = MesaiAutoTrackPrefs.todayDate();
        MesaiAutoTrackPrefs.ScheduleWindow todayWin = MesaiAutoTrackPrefs.getScheduleWindow(context, today);
        if (!todayWin.isWorkday) {
            if (onDone != null) onDone.run();
            return;
        }

        if (MesaiAutoTrackPrefs.getHolidayDates(context).contains(today)) {
            if (onDone != null) onDone.run();
            return;
        }

        if (MesaiAutoTrackPrefs.getRecordedDates(context).contains(today)) {
            if (onDone != null) onDone.run();
            return;
        }

        if (today.equals(MesaiAutoTrackPrefs.getVerifiedPresenceDate(context))
            || today.equals(MesaiAutoTrackPrefs.getActiveSessionDate(context))) {
            // Verified arrival/presence occurred earlier today (e.g., normal shift + lunch break)
            if (onDone != null) onDone.run();
            return;
        }

        boolean permOk = hasForegroundLocationPermission(context) && hasBackgroundLocationPermission(context);
        boolean gpsOk = isGpsProviderEnabled(context);

        Calendar shiftStartCal = Calendar.getInstance(TimeZone.getDefault());
        int startMin = todayWin.startMin;
        shiftStartCal.set(Calendar.HOUR_OF_DAY, startMin / 60);
        shiftStartCal.set(Calendar.MINUTE, startMin % 60);
        shiftStartCal.set(Calendar.SECOND, 0);
        shiftStartCal.set(Calendar.MILLISECOND, 0);

        if (shiftStartCal.getTimeInMillis() > System.currentTimeMillis()) {
            if (onDone != null) onDone.run();
            return;
        }

        boolean armedBeforeShift = MesaiAutoTrackPrefs.getTrackingArmedSinceMillis(context) > 0L
            && MesaiAutoTrackPrefs.getTrackingArmedSinceMillis(context) <= shiftStartCal.getTimeInMillis();
        boolean rebootedDuringShift = today.equals(MesaiAutoTrackPrefs.getLastRebootDate(context))
            && MesaiAutoTrackPrefs.getLastRebootMillis(context) >= shiftStartCal.getTimeInMillis();

        try {
            if (!permOk || !gpsOk || rebootedDuringShift || !armedBeforeShift) {
                String reason = !permOk
                    ? "permission_missing"
                    : !gpsOk
                    ? "gps_unavailable"
                    : rebootedDuringShift
                    ? "device_rebooted"
                    : "tracking_uncertain";
                JSONObject event = new JSONObject();
                event.put("type", "uncertain_leave");
                event.put("id", "uncertain-" + today);
                event.put("date", today);
                event.put("reason", reason);
                event.put("detectedAt", String.valueOf(System.currentTimeMillis()));
                MesaiAutoTrackPrefs.enqueuePendingEvent(context, event);
                context.sendBroadcast(new Intent(ACTION_EVENT_QUEUED).setPackage(context.getPackageName()));

                postAutoTrackNotification(
                    context,
                    NOTIF_UNCERTAIN_ID,
                    MesaiAutoTrackPrefs.getNotificationString(
                        context, "uncertainLeaveTitle", "Bugün için izin kontrolü"
                    ),
                    MesaiAutoTrackPrefs.getNotificationString(
                        context,
                        "uncertainLeaveBody",
                        "İş yeri varlığınız doğrulanamadı. Bugünü izin olarak eklemek için uygulamayı açın."
                    )
                );
            } else {
                JSONObject event = new JSONObject();
                event.put("type", "auto_leave");
                event.put("id", "auto-leave-" + today);
                event.put("date", today);
                MesaiAutoTrackPrefs.enqueuePendingEvent(context, event);
                MesaiAutoTrackPrefs.addRecordedDate(context, today);
                context.sendBroadcast(new Intent(ACTION_EVENT_QUEUED).setPackage(context.getPackageName()));

                postAutoTrackNotification(
                    context,
                    NOTIF_LEAVE_ID,
                    MesaiAutoTrackPrefs.getNotificationString(
                        context, "autoLeaveTitle", "Otomatik izin kaydedildi"
                    ),
                    MesaiAutoTrackPrefs.getNotificationString(
                        context,
                        "autoLeaveBody",
                        "Çalışma gününde iş yerine giriş algılanmadığı için izin kaydı oluşturuldu."
                    )
                );
            }
        } catch (Exception ignored) {
        }

        if (onDone != null) onDone.run();
    }

    static void ensureChannel(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = context.getSystemService(NotificationManager.class);
            if (nm == null) return;
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                MesaiAutoTrackPrefs.getNotificationString(context, "channelName", "Otomatik Mesai & İzin"),
                NotificationManager.IMPORTANCE_DEFAULT
            );
            ch.setDescription(
                MesaiAutoTrackPrefs.getNotificationString(
                    context,
                    "channelDesc",
                    "İş yeri otomatik mesai ve izin bildirimleri"
                )
            );
            nm.createNotificationChannel(ch);
        }
    }

    @SuppressLint("MissingPermission")
    static void postAutoTrackNotification(Context context, int id, String title, String body) {
        if (!hasNotificationsPermission(context)) return;
        ensureChannel(context);

        Intent openIntent = new Intent(context.getApplicationContext(), MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentPi = PendingIntent.getActivity(
            context.getApplicationContext(),
            id,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        int iconRes = context.getApplicationInfo().icon;
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(iconRes != 0 ? iconRes : android.R.drawable.ic_menu_mylocation)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setAutoCancel(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setContentIntent(contentPi);

        try {
            NotificationManagerCompat.from(context).notify(id, builder.build());
        } catch (SecurityException ignored) {
        }
    }
}

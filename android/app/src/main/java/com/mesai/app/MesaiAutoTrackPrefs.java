package com.mesai.app;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;

final class MesaiAutoTrackPrefs {
    private static final String PREFS_NAME = "mesai_autotrack_prefs";
    private static final String KEY_WORKPLACE_NAME = "workplace_name";
    private static final String KEY_HAS_COORDS = "has_coords";
    private static final String KEY_LATITUDE = "latitude";
    private static final String KEY_LONGITUDE = "longitude";
    private static final String KEY_RADIUS_METERS = "radius_meters";
    private static final String KEY_AUTO_OVERTIME_ENABLED = "auto_overtime_enabled";
    private static final String KEY_GRACE_MINUTES = "grace_minutes";
    private static final String KEY_NOTIFY_START = "notify_on_start";
    private static final String KEY_NOTIFY_COMPLETE = "notify_on_complete";
    private static final String KEY_AUTO_LEAVE_ENABLED = "auto_leave_enabled";
    private static final String KEY_WORK_START_MINUTES = "work_start_minutes";
    private static final String KEY_WORK_END_MINUTES = "work_end_minutes";
    private static final String KEY_WORKDAYS = "workdays_csv";
    private static final String KEY_HOLIDAY_DATES = "holiday_dates";
    private static final String KEY_RECORDED_DATES = "recorded_dates";
    private static final String KEY_GEOFENCE_REGISTERED = "geofence_registered";
    private static final String KEY_IS_INSIDE = "is_inside_workplace";
    private static final String KEY_VERIFIED_PRESENCE_DATE = "verified_presence_date";
    private static final String KEY_ACTIVE_SESSION_DATE = "active_session_date";
    private static final String KEY_ACTIVE_SESSION_START = "active_session_start_millis";
    private static final String KEY_TENTATIVE_EXIT_MILLIS = "tentative_exit_millis";
    private static final String KEY_TRACKING_ARMED_SINCE = "tracking_armed_since_millis";
    private static final String KEY_LAST_REBOOT_MILLIS = "last_reboot_millis";
    private static final String KEY_LAST_REBOOT_DATE = "last_reboot_date";
    private static final String KEY_PENDING_EVENTS = "pending_events_json";
    private static final String KEY_LAST_ERROR = "last_error";
    private static final String KEY_NOTIF_PREFIX = "autotrack_notif_";
    private static final String KEY_SCHEDULE_WINDOWS_JSON = "schedule_windows_json";

    static final class ScheduleWindow {
        final String date;
        final boolean isWorkday;
        final boolean isOverride;
        final int startMin;
        final int endMin;
        final boolean isOvernight;

        ScheduleWindow(
            String date,
            boolean isWorkday,
            boolean isOverride,
            int startMin,
            int endMin,
            boolean isOvernight
        ) {
            this.date = date;
            this.isWorkday = isWorkday;
            this.isOverride = isOverride;
            this.startMin = startMin;
            this.endMin = endMin;
            this.isOvernight = isOvernight;
        }
    }

    private MesaiAutoTrackPrefs() {
    }

    private static SharedPreferences prefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    static String formatDate(Calendar cal) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        sdf.setTimeZone(cal.getTimeZone());
        return sdf.format(cal.getTime());
    }

    static String todayDate() {
        return formatDate(Calendar.getInstance(TimeZone.getDefault()));
    }

    static int getIsoDayOfWeek(Calendar cal) {
        int dow = cal.get(Calendar.DAY_OF_WEEK);
        return dow == Calendar.SUNDAY ? 7 : (dow - 1);
    }

    static int parseTimeToMinutes(String hhmm, int fallbackMinutes) {
        if (hhmm == null || !hhmm.contains(":")) return fallbackMinutes;
        try {
            String[] parts = hhmm.trim().split(":");
            int h = Integer.parseInt(parts[0]);
            int m = Integer.parseInt(parts[1]);
            if (h < 0 || h > 23 || m < 0 || m > 59) return fallbackMinutes;
            return h * 60 + m;
        } catch (Exception ignored) {
            return fallbackMinutes;
        }
    }

    static void saveConfig(
        Context context,
        String workplaceName,
        Double latitude,
        Double longitude,
        int radiusMeters,
        boolean autoOvertimeEnabled,
        int graceMinutes,
        boolean notifyOnStart,
        boolean notifyOnComplete,
        boolean autoLeaveEnabled,
        String workStartTime,
        String workEndTime,
        Set<Integer> workdays,
        Set<String> holidayDates,
        Set<String> recordedDates,
        String scheduleWindowsJson
    ) {
        SharedPreferences sp = prefs(context);
        SharedPreferences.Editor ed = sp.edit();
        ed.putString(KEY_WORKPLACE_NAME, workplaceName != null ? workplaceName : "");

        boolean hasCoords = latitude != null && longitude != null
            && !Double.isNaN(latitude) && !Double.isNaN(longitude);
        ed.putBoolean(KEY_HAS_COORDS, hasCoords);
        if (hasCoords) {
            ed.putString(KEY_LATITUDE, Double.toString(latitude));
            ed.putString(KEY_LONGITUDE, Double.toString(longitude));
        } else {
            ed.remove(KEY_LATITUDE);
            ed.remove(KEY_LONGITUDE);
        }

        ed.putInt(KEY_RADIUS_METERS, Math.max(50, Math.min(2000, radiusMeters)));
        ed.putBoolean(KEY_AUTO_OVERTIME_ENABLED, autoOvertimeEnabled);
        ed.putInt(KEY_GRACE_MINUTES, Math.max(1, Math.min(60, graceMinutes)));
        ed.putBoolean(KEY_NOTIFY_START, notifyOnStart);
        ed.putBoolean(KEY_NOTIFY_COMPLETE, notifyOnComplete);
        ed.putBoolean(KEY_AUTO_LEAVE_ENABLED, autoLeaveEnabled);
        ed.putInt(KEY_WORK_START_MINUTES, parseTimeToMinutes(workStartTime, 9 * 60));
        ed.putInt(KEY_WORK_END_MINUTES, parseTimeToMinutes(workEndTime, 18 * 60));

        StringBuilder sb = new StringBuilder();
        for (Integer d : workdays) {
            if (d != null && d >= 1 && d <= 7) {
                if (sb.length() > 0) sb.append(",");
                sb.append(d);
            }
        }
        ed.putString(KEY_WORKDAYS, sb.length() > 0 ? sb.toString() : "1,2,3,4,5");
        ed.putStringSet(KEY_HOLIDAY_DATES, new HashSet<>(holidayDates));
        ed.putStringSet(KEY_RECORDED_DATES, new HashSet<>(recordedDates));
        ed.putString(KEY_SCHEDULE_WINDOWS_JSON, scheduleWindowsJson != null ? scheduleWindowsJson : "[]");

        if ((autoOvertimeEnabled || autoLeaveEnabled) && hasCoords) {
            if (sp.getLong(KEY_TRACKING_ARMED_SINCE, 0L) <= 0L) {
                ed.putLong(KEY_TRACKING_ARMED_SINCE, System.currentTimeMillis());
            }
        } else {
            ed.putLong(KEY_TRACKING_ARMED_SINCE, 0L);
        }
        ed.apply();
    }

    static void syncDates(Context context, Set<String> recordedDates, Set<String> holidayDates) {
        prefs(context).edit()
            .putStringSet(KEY_RECORDED_DATES, new HashSet<>(recordedDates))
            .putStringSet(KEY_HOLIDAY_DATES, new HashSet<>(holidayDates))
            .apply();
    }

    static boolean hasWorkplaceCoords(Context context) {
        return prefs(context).getBoolean(KEY_HAS_COORDS, false)
            && prefs(context).contains(KEY_LATITUDE)
            && prefs(context).contains(KEY_LONGITUDE);
    }

    static double getLatitude(Context context) {
        try {
            return Double.parseDouble(prefs(context).getString(KEY_LATITUDE, "0"));
        } catch (Exception e) {
            return 0.0;
        }
    }

    static double getLongitude(Context context) {
        try {
            return Double.parseDouble(prefs(context).getString(KEY_LONGITUDE, "0"));
        } catch (Exception e) {
            return 0.0;
        }
    }

    static String getWorkplaceName(Context context) {
        return prefs(context).getString(KEY_WORKPLACE_NAME, "");
    }

    static int getRadiusMeters(Context context) {
        return prefs(context).getInt(KEY_RADIUS_METERS, 200);
    }

    static boolean isAutoOvertimeEnabled(Context context) {
        return prefs(context).getBoolean(KEY_AUTO_OVERTIME_ENABLED, false);
    }

    static int getGraceMinutes(Context context) {
        return prefs(context).getInt(KEY_GRACE_MINUTES, 15);
    }

    static boolean shouldNotifyOnStart(Context context) {
        return prefs(context).getBoolean(KEY_NOTIFY_START, true);
    }

    static boolean shouldNotifyOnComplete(Context context) {
        return prefs(context).getBoolean(KEY_NOTIFY_COMPLETE, true);
    }

    static boolean isAutoLeaveEnabled(Context context) {
        return prefs(context).getBoolean(KEY_AUTO_LEAVE_ENABLED, false);
    }

    static int getWorkStartMinutes(Context context) {
        return prefs(context).getInt(KEY_WORK_START_MINUTES, 9 * 60);
    }

    static int getWorkEndMinutes(Context context) {
        return prefs(context).getInt(KEY_WORK_END_MINUTES, 18 * 60);
    }

    static Set<Integer> getWorkdays(Context context) {
        String raw = prefs(context).getString(KEY_WORKDAYS, "1,2,3,4,5");
        Set<Integer> out = new HashSet<>();
        if (raw != null && !raw.isEmpty()) {
            for (String p : raw.split(",")) {
                try {
                    int val = Integer.parseInt(p.trim());
                    if (val >= 1 && val <= 7) out.add(val);
                } catch (Exception ignored) {
                }
            }
        }
        if (out.isEmpty()) {
            out.add(1);
            out.add(2);
            out.add(3);
            out.add(4);
            out.add(5);
        }
        return out;
    }

    static String addDays(String dateStr, int deltaDays) {
        try {
            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            sdf.setTimeZone(TimeZone.getDefault());
            Calendar cal = Calendar.getInstance(TimeZone.getDefault());
            cal.setTime(sdf.parse(dateStr));
            cal.add(Calendar.DAY_OF_YEAR, deltaDays);
            return formatDate(cal);
        } catch (Exception ignored) {
            return dateStr;
        }
    }

    static long computeShiftStartMillis(String dateStr, int startMin) {
        try {
            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            sdf.setTimeZone(TimeZone.getDefault());
            Calendar cal = Calendar.getInstance(TimeZone.getDefault());
            cal.setTime(sdf.parse(dateStr));
            cal.set(Calendar.HOUR_OF_DAY, Math.max(0, Math.min(23, startMin / 60)));
            cal.set(Calendar.MINUTE, Math.max(0, Math.min(59, startMin % 60)));
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
            return cal.getTimeInMillis();
        } catch (Exception ignored) {
            return 0L;
        }
    }

    static long computeShiftEndMillis(String dateStr, int startMin, int endMin, boolean isOvernight) {
        String endDate = (isOvernight || endMin < startMin) ? addDays(dateStr, 1) : dateStr;
        try {
            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            sdf.setTimeZone(TimeZone.getDefault());
            Calendar cal = Calendar.getInstance(TimeZone.getDefault());
            cal.setTime(sdf.parse(endDate));
            cal.set(Calendar.HOUR_OF_DAY, Math.max(0, Math.min(23, endMin / 60)));
            cal.set(Calendar.MINUTE, Math.max(0, Math.min(59, endMin % 60)));
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
            return cal.getTimeInMillis();
        } catch (Exception ignored) {
            return 0L;
        }
    }

    static ScheduleWindow getScheduleWindow(Context context, String dateStr) {
        String raw = prefs(context).getString(KEY_SCHEDULE_WINDOWS_JSON, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj != null && dateStr.equals(obj.optString("date", ""))) {
                    int sMin = obj.optInt("startMin", getWorkStartMinutes(context));
                    int eMin = obj.optInt("endMin", getWorkEndMinutes(context));
                    boolean overnight = obj.optBoolean("isOvernight", eMin < sMin);
                    return new ScheduleWindow(
                        dateStr,
                        obj.optBoolean("isWorkday", false),
                        obj.optBoolean("isOverride", false),
                        sMin,
                        eMin,
                        overnight
                    );
                }
            }
        } catch (Exception ignored) {
        }

        boolean workday = false;
        try {
            SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            sdf.setTimeZone(TimeZone.getDefault());
            Calendar cal = Calendar.getInstance(TimeZone.getDefault());
            cal.setTime(sdf.parse(dateStr));
            workday = getWorkdays(context).contains(getIsoDayOfWeek(cal));
        } catch (Exception ignored) {
        }
        int sMin = getWorkStartMinutes(context);
        int eMin = getWorkEndMinutes(context);
        return new ScheduleWindow(dateStr, workday, false, sMin, eMin, eMin < sMin);
    }

    static Set<String> getHolidayDates(Context context) {
        Set<String> set = prefs(context).getStringSet(KEY_HOLIDAY_DATES, null);
        return set != null ? new HashSet<>(set) : new HashSet<>();
    }

    static Set<String> getRecordedDates(Context context) {
        Set<String> set = prefs(context).getStringSet(KEY_RECORDED_DATES, null);
        return set != null ? new HashSet<>(set) : new HashSet<>();
    }

    static void addRecordedDate(Context context, String dateStr) {
        Set<String> next = getRecordedDates(context);
        next.add(dateStr);
        prefs(context).edit().putStringSet(KEY_RECORDED_DATES, next).apply();
    }

    static boolean isGeofenceRegistered(Context context) {
        return prefs(context).getBoolean(KEY_GEOFENCE_REGISTERED, false);
    }

    static void setGeofenceRegistered(Context context, boolean registered) {
        prefs(context).edit().putBoolean(KEY_GEOFENCE_REGISTERED, registered).apply();
    }

    static boolean isInsideWorkplace(Context context) {
        return prefs(context).getBoolean(KEY_IS_INSIDE, false);
    }

    static void setInsideWorkplace(Context context, boolean inside) {
        SharedPreferences.Editor ed = prefs(context).edit();
        ed.putBoolean(KEY_IS_INSIDE, inside);
        if (inside) {
            ed.putString(KEY_VERIFIED_PRESENCE_DATE, todayDate());
        }
        ed.apply();
    }

    static String getVerifiedPresenceDate(Context context) {
        return prefs(context).getString(KEY_VERIFIED_PRESENCE_DATE, "");
    }

    static void markVerifiedPresenceToday(Context context, String dateStr) {
        prefs(context).edit().putString(KEY_VERIFIED_PRESENCE_DATE, dateStr).apply();
    }

    static String getActiveSessionDate(Context context) {
        return prefs(context).getString(KEY_ACTIVE_SESSION_DATE, "");
    }

    static long getActiveSessionStartMillis(Context context) {
        return prefs(context).getLong(KEY_ACTIVE_SESSION_START, 0L);
    }

    static long getTentativeExitMillis(Context context) {
        return prefs(context).getLong(KEY_TENTATIVE_EXIT_MILLIS, 0L);
    }

    static void startActiveSession(Context context, String dateStr, long startMillis) {
        prefs(context).edit()
            .putString(KEY_ACTIVE_SESSION_DATE, dateStr)
            .putLong(KEY_ACTIVE_SESSION_START, startMillis)
            .putLong(KEY_TENTATIVE_EXIT_MILLIS, 0L)
            .putString(KEY_VERIFIED_PRESENCE_DATE, dateStr)
            .apply();
    }

    static void setTentativeExitMillis(Context context, long exitMillis) {
        prefs(context).edit().putLong(KEY_TENTATIVE_EXIT_MILLIS, exitMillis).apply();
    }

    static void clearActiveSession(Context context) {
        prefs(context).edit()
            .remove(KEY_ACTIVE_SESSION_DATE)
            .putLong(KEY_ACTIVE_SESSION_START, 0L)
            .putLong(KEY_TENTATIVE_EXIT_MILLIS, 0L)
            .apply();
    }

    static long getTrackingArmedSinceMillis(Context context) {
        return prefs(context).getLong(KEY_TRACKING_ARMED_SINCE, 0L);
    }

    static void recordBoot(Context context) {
        prefs(context).edit()
            .putLong(KEY_LAST_REBOOT_MILLIS, System.currentTimeMillis())
            .putString(KEY_LAST_REBOOT_DATE, todayDate())
            .apply();
    }

    static long getLastRebootMillis(Context context) {
        return prefs(context).getLong(KEY_LAST_REBOOT_MILLIS, 0L);
    }

    static String getLastRebootDate(Context context) {
        return prefs(context).getString(KEY_LAST_REBOOT_DATE, "");
    }

    static void setLastError(Context context, String err) {
        if (err == null || err.isEmpty()) {
            prefs(context).edit().remove(KEY_LAST_ERROR).apply();
        } else {
            prefs(context).edit().putString(KEY_LAST_ERROR, err).apply();
        }
    }

    static String getLastError(Context context) {
        return prefs(context).getString(KEY_LAST_ERROR, "");
    }

    static void saveNotificationString(Context context, String key, String value) {
        if (value == null) return;
        prefs(context).edit().putString(KEY_NOTIF_PREFIX + key, value).apply();
    }

    static String getNotificationString(Context context, String key, String fallback) {
        return prefs(context).getString(KEY_NOTIF_PREFIX + key, fallback);
    }

    static synchronized void enqueuePendingEvent(Context context, JSONObject event) {
        String eventDate = event.optString("date", "");
        String eventType = event.optString("type", "");
        JSONArray current = readPendingEventsArray(context);
        JSONArray next = new JSONArray();
        for (int i = 0; i < current.length(); i++) {
            JSONObject existing = current.optJSONObject(i);
            if (existing == null) continue;
            // Deduplicate per date & event type so at most 1 auto_overtime or auto_leave per day
            if (eventDate.equals(existing.optString("date", ""))
                && eventType.equals(existing.optString("type", ""))) {
                continue;
            }
            next.put(existing);
        }
        next.put(event);
        prefs(context).edit().putString(KEY_PENDING_EVENTS, next.toString()).apply();
    }

    static synchronized JSONArray consumePendingEvents(Context context) {
        JSONArray arr = readPendingEventsArray(context);
        prefs(context).edit().remove(KEY_PENDING_EVENTS).apply();
        return arr;
    }

    private static JSONArray readPendingEventsArray(Context context) {
        String raw = prefs(context).getString(KEY_PENDING_EVENTS, "[]");
        try {
            return new JSONArray(raw);
        } catch (Exception ignored) {
            return new JSONArray();
        }
    }
}

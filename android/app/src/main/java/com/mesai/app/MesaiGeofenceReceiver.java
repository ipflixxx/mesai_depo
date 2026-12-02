package com.mesai.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import com.google.android.gms.location.Geofence;
import com.google.android.gms.location.GeofencingEvent;

import java.util.concurrent.atomic.AtomicBoolean;

public class MesaiGeofenceReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        GeofencingEvent geofencingEvent = GeofencingEvent.fromIntent(intent);
        if (geofencingEvent == null) return;

        if (geofencingEvent.hasError()) {
            MesaiAutoTrackPrefs.setLastError(
                context,
                "GEOFENCE_ERR_" + geofencingEvent.getErrorCode()
            );
            return;
        }

        int transition = geofencingEvent.getGeofenceTransition();
        if (transition == Geofence.GEOFENCE_TRANSITION_ENTER
            || transition == Geofence.GEOFENCE_TRANSITION_DWELL) {
            MesaiAutoTrackEngine.handleGeofenceEnterOrDwell(context, null);
        } else if (transition == Geofence.GEOFENCE_TRANSITION_EXIT) {
            PendingResult pendingResult = goAsync();
            AtomicBoolean finished = new AtomicBoolean(false);
            MesaiAutoTrackEngine.handleGeofenceExit(context, () -> {
                if (finished.compareAndSet(false, true)) {
                    pendingResult.finish();
                }
            });
        }
    }
}

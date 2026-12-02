package com.mesai.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import java.util.concurrent.atomic.AtomicBoolean;

public class MesaiAutoTrackAlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();

        if (MesaiAutoTrackEngine.ACTION_SHIFT_END_CHECK.equals(action)) {
            PendingResult pendingResult = goAsync();
            AtomicBoolean finished = new AtomicBoolean(false);
            MesaiAutoTrackEngine.handleShiftEndCheck(context, () -> {
                if (finished.compareAndSet(false, true)) {
                    pendingResult.finish();
                }
            });
        } else if (MesaiAutoTrackEngine.ACTION_EXIT_VERIFY.equals(action)) {
            PendingResult pendingResult = goAsync();
            AtomicBoolean finished = new AtomicBoolean(false);
            MesaiAutoTrackEngine.handleExitVerificationAlarm(context, () -> {
                if (finished.compareAndSet(false, true)) {
                    pendingResult.finish();
                }
            });
        } else if (MesaiAutoTrackEngine.ACTION_EOD_LEAVE_EVAL.equals(action)) {
            PendingResult pendingResult = goAsync();
            AtomicBoolean finished = new AtomicBoolean(false);
            MesaiAutoTrackEngine.handleEndOfDayLeaveEvaluation(context, () -> {
                if (finished.compareAndSet(false, true)) {
                    pendingResult.finish();
                }
            });
        }
    }
}

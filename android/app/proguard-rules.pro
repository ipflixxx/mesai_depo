# MESAİ R8 / ProGuard optimization rules
# Consumer rules for Capacitor Android, Google Mobile Ads (play-services-ads),
# and Play Core (app-update) are merged automatically from their AAR libraries.

# Preserve stack trace line numbers and reflection metadata for R8 full mode
-keepattributes SourceFile,LineNumberTable,*Annotation*,Signature,InnerClasses,EnclosingMethod
-renamesourcefileattribute SourceFile

# Application entry point & BuildConfig flags (AdMob IDs, channel, version)
-keep public class com.mesai.app.MainActivity { *; }
-keep class com.mesai.app.BuildConfig { *; }

# Native Capacitor plugins & reflected plugin/callback methods
-keep @com.getcapacitor.annotation.CapacitorPlugin public class com.mesai.app.** {
    @com.getcapacitor.PluginMethod public <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
}

# AndroidManifest-registered Service & BroadcastReceivers
-keep public class com.mesai.app.MesaiAlarmService { *; }
-keep public class com.mesai.app.MesaiAlarmReceiver { *; }
-keep public class com.mesai.app.MesaiBootReceiver { *; }

# WebView JavaScript bridge methods
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}


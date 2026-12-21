# UQZERA Release ProGuard / R8 Rules (Capacitor 8 + WebView)

# Keep app entry point
-keep class com.uqzera.messenger.MainActivity { *; }

# Preserve annotations used by Capacitor plugins and WebView JS interfaces
-keepattributes *Annotation*

# Keep WebView JavaScript interface methods
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep Capacitor core bridge and official plugins
-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
}

# Strip verbose and debug Android logs in release builds
-assumenosideeffects class android.util.Log {
    public static int v(...);
    public static int d(...);
}

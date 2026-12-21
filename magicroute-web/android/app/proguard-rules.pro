# MagicRoute ProGuard / R8 rules (Release Hardening)

# Preserva classes e plugins customizados do MagicRoute (Capacitor + PiP + GPS nativo)
-keep class com.magicroute.app.** { *; }
-keepclassmembers class com.magicroute.app.** { *; }

# Preserva Capacitor bridge e anotacoes de plugins
-keep class com.getcapacitor.** { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod <methods>;
}
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod

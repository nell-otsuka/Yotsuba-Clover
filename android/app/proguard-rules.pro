# Keep dev.jdtech.mpv JNI methods intact if minification is ever enabled
-keep class dev.jdtech.mpv.** { *; }
-keepclassmembers class com.yotsubaclover.android.** {
    @android.webkit.JavascriptInterface <methods>;
}

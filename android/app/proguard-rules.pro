# Keep Android WebView JavaScript bridge intact if minification is ever enabled.
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

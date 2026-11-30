# Keep @JavascriptInterface annotated methods so the JS bridge survives R8.
-keepattributes *Annotation*
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep the whole bridge class and its nested types.
-keep class com.mdev.mobile.MdEvBridge { *; }
-keepclassmembers class com.mdev.mobile.MdEvBridge$** { *; }

# org.json is reflected upon by the bridge result builder.
-keep class org.json.JSONObject { *; }
-keep class org.json.JSONArray { *; }

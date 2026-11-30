MdEv Android WebView assets
===========================

This directory holds the H5 kernel bundled into the APK. No H5 source code
belongs here.

REQUIRED BEFORE EVERY BUILD:

  Copy the web build output into this directory:

      mobile/web/dist/*  ->  mobile/android/app/src/main/assets/

  The entry file loaded by MainActivity is:

      file:///android_asset/index.html

So after copying, this directory must contain index.html at its root
(together with the JS/CSS files emitted by the web build).

Keep this README.txt in place; it is harmless to the WebView.

H5 bundle goes here.

Before building with DevEco Studio, copy ALL files from:
    mobile/web/dist/
into this directory, keeping the relative layout, so that this file exists:

    entry/src/main/resources/rawfile/index.html

Example (run from the repository root, adjust paths to your shell):

    cp -R mobile/web/dist/. mobile/harmony/entry/src/main/resources/rawfile/

Only the built H5 artifacts are placed here. Do NOT put H5 source code in
this directory. The native shell loads the page with $rawfile('index.html')
and injects window.MdEvBridgeNative into that local page only.

You may delete this README.txt after copying the bundle.

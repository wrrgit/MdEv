AppScope media placeholder.

DevEco Studio projects normally place the application icon here, e.g.:
  app_icon.png      (referenced by "icon" in AppScope/app.json5)

This delivery intentionally contains no binary assets. To finish the project:
1. Add your own icon file(s) into this directory (and proper density subdirs if needed).
2. Uncomment the "icon" field in AppScope/app.json5.
3. Do the same for entry/src/main/resources/base/media/ and the
   "icon" / "startWindowIcon" / "startWindowBackground" fields in
   entry/src/main/module.json5 if you want a custom launcher icon and
   splash background.

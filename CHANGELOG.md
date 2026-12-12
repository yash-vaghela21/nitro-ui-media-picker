# Changelog

## 0.2.0

- The native module is now `NitroMediaPicker`, with the C++ namespace and Android package `mediapicker`. It was `NitroImagePicker`, the same name as the `nitro-ui-image-picker` package, so an app with both packages failed in `nitro-ui prepare` ([#1](https://github.com/yash-vaghela21/nitro-ui-media-picker/issues/1)).
- Run `bunx nitro-ui-media-picker setup` after updating, then rebuild. It renames the camera provider entry that earlier versions added to `AndroidManifest.xml`. A class under the old name stays, so an app that skips this step still starts and captures.
- `setup` adds an agent skill to `.agents/skills` and `.claude/skills`, and points `AGENTS.md` to it. Pass `--no-agents` to skip it.
- README: the `app.json` `modules` step is gone, since NitroUI finds the package by itself. The `maxDuration` and `includeExif` rows now say that some Android camera apps ignore `maxDuration`, and which EXIF keys each platform returns.

## 0.1.0

First release.

- `pickMedia()`: the system photo picker on iOS and Android, for photos, videos or both, with a selection limit and ordered selection.
- `captureMedia()`: take a photo or record a video with the system camera, front or back, with a video length limit.
- Optional resizing and re-encoding to JPEG, PNG or HEIC, with EXIF orientation applied to the pixels, and optional EXIF, TIFF and GPS metadata.
- `getPendingResult()`: on Android, a pick that finishes after the app was recreated or ended is kept and returned here.
- `clearCache()` and `isCameraAvailable()`.
- `bunx nitro-ui-media-picker setup` adds the required Android manifest entries and iOS usage descriptions.
- Supports iOS 16 and later, and Android 10 (API 29) and later.

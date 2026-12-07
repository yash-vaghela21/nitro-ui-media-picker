# Changelog

## 0.1.0

First release.

- `pickMedia()`: the system photo picker on iOS and Android, for photos, videos or both, with a selection limit and ordered selection.
- `captureMedia()`: take a photo or record a video with the system camera, front or back, with a video length limit.
- Optional resizing and re-encoding to JPEG, PNG or HEIC, with EXIF orientation applied to the pixels, and optional EXIF, TIFF and GPS metadata.
- `getPendingResult()`: on Android, a pick that finishes after the app was recreated or ended is kept and returned here.
- `clearCache()` and `isCameraAvailable()`.
- `bunx nitro-ui-media-picker setup` adds the required Android manifest entries and iOS usage descriptions.
- Supports iOS 16 and later, and Android 10 (API 29) and later.

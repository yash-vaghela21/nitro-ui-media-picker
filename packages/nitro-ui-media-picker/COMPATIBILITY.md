# Compatibility

## Supported versions

| | Minimum | Why |
| --- | --- | --- |
| NitroUI | 0.3.0 | The module API this package is built on |
| iOS | 16.0 | NitroUI's minimum. The picker APIs used here need iOS 15 (`PHPickerConfiguration.selection`) |
| Android | 10 (API 29) | The oldest version this package supports and tests. NitroUI apps can target down to API 26, but the picker is not tested there |

There is no maximum. The package uses only public, non-deprecated system pickers, so new OS versions are expected to work. Each release is tested on the newest OS versions available at the time (see below).

## Which picker Android shows

| Android | Photo picker |
| --- | --- |
| 13 and later (API 33+) | The system photo picker |
| 11 and 12 (API 30, 31, 32) | The system photo picker, when the device has the Google system update that adds it (SDK extension 2). Most devices with Google Play do |
| 10 (API 29), with Google Play services | The photo picker backport that Play services installs, declared by `setup` |
| Without either | The system document picker (`ACTION_OPEN_DOCUMENT`), filtered to images and videos |

`selectionLimit` is capped at what the installed picker accepts (`MediaStore.getPickImagesMaxLimit()`, usually 100). `orderedSelection` is honoured where the installed picker supports it. The document picker and older Play services builds return items in their own order.

The camera is whichever camera app the user has installed. `camera: 'front'` and `maxDuration` are passed with the extras most camera apps read, but a camera app may ignore them.

## Platform differences

| | iOS | Android |
| --- | --- | --- |
| Library permission | None (system picker) | None (system picker) |
| Camera permission | Asked on first capture | Only when the app declares `CAMERA` itself |
| `assetId` | The photo library identifier | Not available |
| `fileName` | The original name | The photo picker hides original names. A generated name is returned |
| `format: 'heic'` | Writes HEIC | Writes JPEG: Android has no HEIC encoder for bitmaps |
| App ended while picking | The picker is part of the app, so it closes with it and nothing is picked | The picker is a separate app. The pick finishes in the background. Collect it with `getPendingResult()` |

## Tested

Automated on-device tests (`apps/example/__tests__`, 22 tests covering processing, options and errors) and manual end-to-end runs of every flow below.

The on-device tests pass on NitroUI 0.3.0 and 0.4.0. The example app uses 0.4.0.

| Device | OS | Picker shown | Result |
| --- | --- | --- | --- |
| iPhone 16 Pro (physical) | iOS 27.2.1 | System photo picker, system camera | Pass |
| iPhone 17 Pro simulator | iOS 27 | System photo picker | Pass |
| Pixel emulator (`sdk_gphone16k_arm64`) | Android 17 (API 37) | System photo picker | Pass |
| Pixel 3a emulator, Google Play | Android 13 (API 33) | System photo picker (no ordered selection in this version) | Pass |
| Pixel 3a emulator, Google Play | Android 11 (API 30) | Document picker (this image has neither the system update nor the Play backport yet) | Pass |
| Pixel 3a emulator, no Google services | Android 11 (API 30) | Document picker | Pass |
| Pixel 3a emulator, Google Play | Android 10 (API 29) | Document picker | Pass |

On the iPhone 16 Pro: camera photo, camera photo resized to 1080 px, camera cancel, 5 s video recording, an ordered pick of 3 photos, and camera permission denied.

The four older Android emulators ran the 21 on-device tests, plus the flows below. These runs used the previous version, which opened the picker from an extra activity; the current version opens it straight from NitroUI's activity and was re-tested on Android 17 only.

- Android 13: a multiple pick, 1080 px resize of a rotated photo (810×1080), a video, a camera photo, cancelling the camera.
- Android 11 with Google Play: a single pick of a rotated photo (3024×4032, original name kept), 1080 px resize, a video, a camera photo, cancelling the camera, two calls at once (`E_BUSY`).
- Android 11 without Google services: a single pick of a rotated photo, 1080 px resize, a camera photo.
- Android 10: 1080 px resize of a rotated photo (810×1080, original name kept). The emulator's own Camera app crashes on start in this image; the capture then resolved as cancelled, with no hang.

End-to-end flows checked on iOS 27 and Android 17: single pick, ordered multi-pick, mixed photos and videos, video, resize to 1080 px, cancel, swipe-dismiss (iOS), two calls at once (`E_BUSY`), camera photo, camera photo resized, camera video with a 5 s limit, camera cancel, camera permission denied and granted.

Android only: rotation while picking, the app sent to the background while picking, "Don't keep activities" (previous version only), the app process killed while the picker or camera is open (result delivered by `getPendingResult()`), and reopening the app from its launcher icon while the picker is open (resolves as cancelled).

Not yet covered:

- iOS versions before 27, which are out of scope for this release.
- The current Android launch path on Android 10 to 13, and "Don't keep activities" with it.

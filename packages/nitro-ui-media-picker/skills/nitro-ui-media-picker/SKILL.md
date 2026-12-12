---
name: nitro-ui-media-picker
description: Pick photos and videos from the library, or take them with the camera, in a NitroUI app on iOS and Android. Use when adding an image or video picker, avatar or profile photo upload, multi-photo selection, camera capture, video recording, image resizing or compression, or reading EXIF from picked photos.
---

# nitro-ui-media-picker

Photo, video and camera picking for NitroUI apps. It opens the system photo picker and the system camera, and returns local file paths.

NitroUI is not React Native. Do not use `react-native-image-picker`, `expo-image-picker` or other React Native packages in a NitroUI app.

## Install

From the app root:

```sh
bun add nitro-ui-media-picker
bunx nitro-ui-media-picker setup
```

Then rebuild the native app (`bun run ios ...` or `bun run android ...`). A JavaScript reload is not enough.

- Nothing goes in `app.json`. NitroUI finds the package in `node_modules` by itself.
- `setup` adds the camera and microphone usage descriptions to the iOS `Info.plist`, and the photo picker backport and the camera file provider to `AndroidManifest.xml`. It keeps existing values, and only renames this package's own provider entry from versions before 0.2.0.
- After updating the package, run `setup` again and rebuild.
- It works alongside other picker packages such as `nitro-ui-image-picker`; each keeps its own native module and manifest entries.
- Tell the user to edit the two iOS usage strings to describe their app.
- `bunx nitro-ui-media-picker setup --check` exits with status 1 when a step is missing. Use it in CI.
- No photo library permission is needed on either platform. Do not add `NSPhotoLibraryUsageDescription`, `READ_MEDIA_IMAGES` or `READ_EXTERNAL_STORAGE` for this package.

## Rules

1. Check `canceled` before reading `assets`. Cancelling resolves with `{ canceled: true, assets: [] }`; it does not throw.
2. Failures throw `ImagePickerError`. Branch on `error.code`, not the message.
3. Call `getPendingResult()` once when the app starts. On Android the system can end the app while the picker or camera is open; the pick is finished in the background and only returned there.
4. Results are files in the app's cache folder (`asset.path`, `asset.uri`). Copy a file elsewhere if it must outlive the cache, and call `clearCache()` when the app is done with them.
5. Only one picker or camera can be open at a time. A second call throws `E_BUSY`.
6. To limit upload size, pass `maxWidth`, `maxHeight`, `format: 'jpeg'` and `quality`. The default `format: 'original'` returns the file untouched.

## Examples

### One photo, resized for upload

```tsx
import { pickMedia, ImagePickerError } from 'nitro-ui-media-picker'

async function pickAvatar(): Promise<string | undefined> {
  try {
    const result = await pickMedia({ maxWidth: 1024, maxHeight: 1024, format: 'jpeg', quality: 0.8 })
    if (result.canceled) return undefined
    return result.assets[0].path
  } catch (error) {
    if (error instanceof ImagePickerError && error.code === 'E_BUSY') return undefined
    throw error
  }
}
```

### Several photos, in the order the user tapped them

```tsx
const result = await pickMedia({ selectionLimit: 10, orderedSelection: true })
if (!result.canceled) {
  for (const asset of result.assets) upload(asset.path, asset.mimeType)
}
```

`selectionLimit: 0` allows as many as the system picker accepts (usually 100 on Android). Some older Android pickers return items in their own order even with `orderedSelection`. Add `mediaKinds: ['image', 'video']` to offer videos too, or `['video']` for videos only.

### Camera photo and video

```tsx
import { captureMedia, isCameraAvailable } from 'nitro-ui-media-picker'

if (isCameraAvailable()) {
  const photo = await captureMedia({ kind: 'image', maxWidth: 2048 })
  const video = await captureMedia({ kind: 'video', maxDuration: 30 })
  if (!video.canceled && (video.assets[0].duration ?? 0) > 30) {
    // Some Android camera apps ignore maxDuration. Check the real length.
  }
}
```

### Collect a pick that finished after Android ended the app

```tsx
import { useEffect } from 'react'
import { getPendingResult } from 'nitro-ui-media-picker'

useEffect(() => {
  getPendingResult().then(result => {
    if (result) showPickedAssets(result.assets)
  })
}, [])
```

On iOS it always resolves with `undefined`.

### Show a picked photo in NitroUI

```tsx
import { Image } from 'nitro-ui-renderer'
import { ImageFactory, ImageLoader } from 'nitro-ui-renderer/hybrids'

const loader = new ImageLoader(() => ImageFactory.loadFromFileAsync(asset.path))
// Create the loader once per asset (for example in useMemo), not on every render.
<Image image={loader} resizeMode="cover" layout={{ width: 64, height: 64 }} />
```

## Result shape

```ts
type PickResult = { canceled: true; assets: [] } | { canceled: false; assets: PickedAsset[] }

interface PickedAsset {
  path: string        // absolute file path in the app's cache folder
  uri: string         // file:// URL of path
  kind: 'image' | 'video'
  mimeType: string
  width: number       // as displayed, with EXIF orientation applied
  height: number
  fileSize: number    // bytes
  fileName: string
  duration?: number   // seconds, videos only
  assetId?: string    // iOS photo library id; not available on Android
  exif?: Record<string, unknown> // only with includeExif: true
}
```

## Options

`pickMedia(options?)`:

| Option | Default | Notes |
| --- | --- | --- |
| `mediaKinds` | `['image']` | `'image'`, `'video'` or both |
| `selectionLimit` | `1` | `0` for as many as the picker accepts |
| `orderedSelection` | `false` | Returns assets in tap order, where the picker supports it |
| `maxWidth`, `maxHeight` | none | Scales images down to fit, never up |
| `quality` | `0.8` | 0 to 1, when re-encoding |
| `format` | `'original'` | `'original'`, `'jpeg'`, `'png'` or `'heic'` |
| `includeExif` | `false` | Returns EXIF and keeps it in re-encoded files |

`captureMedia(options?)`: `kind` (`'image'` or `'video'`), `camera` (`'back'` or `'front'`), `maxDuration` (seconds), plus `maxWidth`, `maxHeight`, `quality`, `format` and `includeExif`.

Other functions: `getPendingResult()`, `isCameraAvailable()`, `clearCache()`.

## Error codes

| Code | Meaning | What to do |
| --- | --- | --- |
| `E_BUSY` | A picker or camera is already open | Ignore the second tap |
| `E_INVALID_OPTIONS` | An option is out of range | Fix the call |
| `E_CAMERA_UNAVAILABLE` | No camera or no camera app | Hide the camera button (`isCameraAvailable()`) |
| `E_PERMISSION_DENIED` | The user refused camera access | Explain, and point to the app's Settings |
| `E_SETUP_REQUIRED` | A native setup step is missing | Run `bunx nitro-ui-media-picker setup` and rebuild |
| `E_NO_VIEW_CONTROLLER`, `E_NO_ACTIVITY` | No visible screen | Call it from a screen that is shown |
| `E_PRESENTATION_FAILED` | iOS did not show the picker | Retry |
| `E_UNSUPPORTED_MEDIA` | A picked item is a kind that was not asked for | Check `mediaKinds` |
| `E_PROCESSING_FAILED` | A file could not be copied, decoded or written | Show an error |

## Platform differences

- Android writes JPEG when `format: 'heic'` is asked for. It has no HEIC encoder.
- On Android the camera is the user's installed camera app. Many ignore `camera: 'front'` (the user can switch) and `maxDuration` (check `asset.duration`).
- On Android, `fileName` is generated because the photo picker hides original names, and `assetId` is not available.
- EXIF: both platforms return `Orientation`, `{Exif}`, `{TIFF}` and `{GPS}` when present. iOS also returns Apple-only groups such as `{MakerApple}`. Do not depend on those on Android.
- iOS asks for camera permission on the first capture. Android needs none unless the app declares `android.permission.CAMERA` itself.

## More

Full documentation: the package `README.md` (next to `package.json` in `node_modules/nitro-ui-media-picker`) and `COMPATIBILITY.md`.

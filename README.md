# nitro-ui-media-picker

[![npm](https://img.shields.io/npm/v/nitro-ui-media-picker)](https://www.npmjs.com/package/nitro-ui-media-picker)
[![CI](https://github.com/yash-vaghela21/nitro-ui-media-picker/actions/workflows/ci.yml/badge.svg)](https://github.com/yash-vaghela21/nitro-ui-media-picker/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/yash-vaghela21/nitro-ui-media-picker/blob/main/LICENSE)

Pick photos and videos from the library, or take them with the camera, in a [NitroUI](https://www.nitro.directory/) app.

- iOS: the system photo picker (`PHPickerViewController`), which needs no photo library permission, and the system camera.
- Android: the system photo picker (Android 11 and later, or the Google Play services backport on older versions), and the installed camera app.
- Picked files are copied into the app's cache folder, so every result is a plain file path that stays readable.
- Optional resizing and re-encoding (JPEG, PNG, HEIC), with EXIF orientation applied to the pixels.
- A pick survives rotation, the app going to the background, and Android ending the app while the picker or camera is open.

See [COMPATIBILITY.md](https://github.com/yash-vaghela21/nitro-ui-media-picker/blob/main/packages/nitro-ui-media-picker/COMPATIBILITY.md) for the supported and tested OS versions.

## Install

```sh
bun add nitro-ui-media-picker
```

Let the package edit your native projects:

```sh
bunx nitro-ui-media-picker setup
```

`setup` makes these changes, and changes nothing that is already there:

| File | Change | Why |
| --- | --- | --- |
| `android/app/src/main/AndroidManifest.xml` | Declares the Play services photo picker backport | Installs the photo picker on Android versions that have none |
| `android/app/src/main/AndroidManifest.xml` | Declares `CaptureFileProvider` | Lets the camera app write the capture into the app's cache folder |
| `ios/<App>/Info.plist` | Adds `NSCameraUsageDescription` and `NSMicrophoneUsageDescription` | iOS ends an app that opens the camera without them |
| `.agents/skills/nitro-ui-media-picker/SKILL.md`, `.claude/skills/nitro-ui-media-picker/SKILL.md` | Adds the package's agent skill, and replaces a copy from another version | Coding agents (Codex, Antigravity, Cursor, Gemini CLI, Copilot, Claude Code) learn how to use the package |
| `AGENTS.md`, if the app has one | Adds one line pointing to the skill | Agents that read AGENTS.md find the skill |

Edit the two iOS strings to describe what your app does with the camera. Rebuild the app after running `setup`. Pass `--no-agents` to leave the agent files alone. Run `bunx nitro-ui-media-picker setup --check` in CI to fail the build when a step is missing.

## Usage

```tsx
import { captureMedia, getPendingResult, pickMedia, ImagePickerError } from 'nitro-ui-media-picker'

const result = await pickMedia({ selectionLimit: 10, orderedSelection: true, maxWidth: 2048, format: 'jpeg' })
if (!result.canceled) {
  for (const asset of result.assets) console.log(asset.uri, asset.width, asset.height)
}

const photo = await captureMedia({ kind: 'image' })
const video = await captureMedia({ kind: 'video', maxDuration: 30 })
```

### Picks that outlive the app's JavaScript

Android can end an app while the photo picker or camera is open. The pick is then finished in the background and kept until you ask for it. Call `getPendingResult()` once when your app starts:

```tsx
useEffect(() => {
  getPendingResult().then(result => {
    if (result) showPickedAssets(result.assets)
  })
}, [])
```

If the picker from before the restart is still on screen, `getPendingResult()` resolves once the user finishes with it. On iOS it always resolves with `undefined`.

## API

### `pickMedia(options?): Promise<PickResult>`

Opens the system photo picker.

| Option | Type | Default | |
| --- | --- | --- | --- |
| `mediaKinds` | `('image' \| 'video')[]` | `['image']` | What the picker offers |
| `selectionLimit` | `number` | `1` | `0` allows as many as the platform picker accepts |
| `orderedSelection` | `boolean` | `false` | Return items in the order the user tapped them |
| `maxWidth`, `maxHeight` | `number` | none | Scale images down to fit, keeping the aspect ratio. Never scales up |
| `quality` | `number` | `0.8` | 0 to 1, when an image is re-encoded |
| `format` | `'original' \| 'jpeg' \| 'png' \| 'heic'` | `'original'` | `original` keeps the file untouched unless it must be resized. On Android, `heic` writes JPEG |
| `includeExif` | `boolean` | `false` | Return EXIF, TIFF and GPS metadata, and keep it in re-encoded files. Without it, re-encoded files carry no location. Both platforms return `Orientation`, `{Exif}`, `{TIFF}` and `{GPS}` when present; iOS also returns Apple-only groups such as `{MakerApple}` |

### `captureMedia(options?): Promise<PickResult>`

Opens the camera to take one photo or record one video.

| Option | Type | Default | |
| --- | --- | --- | --- |
| `kind` | `'image' \| 'video'` | `'image'` | |
| `camera` | `'back' \| 'front'` | `'back'` | Android camera apps may ignore it |
| `maxDuration` | `number` | none | Longest video, in seconds. Some Android camera apps ignore it, so check `asset.duration` when the length matters |
| `maxWidth`, `maxHeight`, `quality`, `format`, `includeExif` | | | As for `pickMedia` |

On Android the camera app needs no permission, unless your app declares `android.permission.CAMERA` itself. Then Android requires it to be granted first, and `captureMedia` asks for it.

### Results

```ts
type PickResult = { canceled: true; assets: [] } | { canceled: false; assets: PickedAsset[] }

interface PickedAsset {
  path: string        // absolute path in the app's cache folder
  uri: string         // file:// URL of path
  kind: 'image' | 'video'
  mimeType: string
  width: number       // as displayed, with EXIF orientation applied
  height: number
  fileSize: number    // bytes
  fileName: string
  duration?: number   // seconds, for videos
  assetId?: string    // photo library identifier, iOS only
  exif?: Record<string, unknown>
}
```

Files stay until you delete them or call `clearCache()`. The system may also clear the cache folder when storage runs low, so copy files you want to keep.

### Other functions

- `getPendingResult(): Promise<PickResult | undefined>`: see above.
- `isCameraAvailable(): boolean`
- `clearCache(): Promise<void>`: deletes every file this package wrote.

### Errors

Failures reject with an `ImagePickerError` whose `code` is one of:

| Code | When |
| --- | --- |
| `E_BUSY` | A picker or camera from this package is already open |
| `E_INVALID_OPTIONS` | An option is out of range. Checked before anything opens |
| `E_CAMERA_UNAVAILABLE` | The device has no camera, or no camera app |
| `E_PERMISSION_DENIED` | The user refused camera access |
| `E_SETUP_REQUIRED` | A `setup` step is missing from the native projects |
| `E_NO_VIEW_CONTROLLER`, `E_NO_ACTIVITY` | There is no visible screen to open the picker from |
| `E_PRESENTATION_FAILED` | iOS did not show the picker |
| `E_UNSUPPORTED_MEDIA` | A picked item is of a kind that was not asked for |
| `E_PROCESSING_FAILED` | A picked file could not be copied, decoded or written |

Cancelling is not an error: it resolves with `{ canceled: true }`.

## Performance

- With `format: 'original'` and no size limit, the file is copied as is, with no decode or re-encode. On Android the kernel copies it file to file.
- An image that is re-encoded is decoded straight from the picker, at the target size, and written once. The original is never copied first.
- EXIF rotation and scaling happen while decoding (`ImageDecoder` on Android 9 and later, ImageIO on iOS), so no full-size rotated or scaled copy is kept in memory. On Android, at most 96 MB of bitmaps are decoded at once, so picking many large photos cannot exhaust memory.
- Up to three items are processed at a time, off the main thread.

Measured against `expo-image-picker` and `react-native-image-picker`: see [apps/benchmark/RESULTS.md](https://github.com/yash-vaghela21/nitro-ui-media-picker/blob/main/apps/benchmark/RESULTS.md).

## Contributing

The repository is a Bun workspace: the package is in `packages/nitro-ui-media-picker`, a NitroUI example app with the on-device tests is in `apps/example`, and the benchmark is in `apps/benchmark`. See [CONTRIBUTING.md](https://github.com/yash-vaghela21/nitro-ui-media-picker/blob/main/CONTRIBUTING.md) to build, test and change the package.

## License

MIT, see [LICENSE](https://github.com/yash-vaghela21/nitro-ui-media-picker/blob/main/LICENSE).

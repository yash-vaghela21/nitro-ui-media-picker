# Benchmark results

Android 17 (API 37) emulator, `sdk_gphone16k_arm64`, on an Apple silicon Mac. Release builds. 6 photos per pick, 4032×3024 JPEG, 16.4 MB in total, one stored rotated. Method: [README.md](./README.md). Raw data: [android-17-emulator-runs.csv](./android-17-emulator-runs.csv), [android-17-emulator-memory.txt](./android-17-emulator-memory.txt).

Three runs per library and scenario, interleaved, each from a freshly started app. The host machine was under heavy unrelated load (load average about 12 on 12 cores), so single runs vary by up to 4×. Read the medians as indicative, and compare peak memory more than time. A physical phone will give tighter numbers.

## Time from tapping Done to the result in JavaScript

Median, with the three runs in brackets. Lower is better.

| Scenario | nitro-ui-media-picker | expo-image-picker 58.0.10 | react-native-image-picker 8.3.0 |
| --- | --- | --- | --- |
| original | **2.0 s** (2.0, 2.1, 1.6) | 3.1 s (3.1, 5.9, 2.8) | 2.4 s (3.4, 2.4, 2.1) |
| JPEG q0.7, full size | 4.9 s (1.5, 6.0, 4.9) | 5.3 s (7.3, 5.3, 5.1) | 5.1 s (1.4, 5.1, 6.3) |
| max 1080 px, JPEG q0.7 | 4.2 s (6.8, 4.2, 0.6) | not offered | 4.3 s (5.3, 4.3, 3.7) |

About 0.5 to 0.7 s of each time is Android delivering the picker's result to the app, the same for every library.

## Memory

Peak resident memory of the app process during the pick, above its idle level (about 178 MB for both apps).

| Scenario | nitro-ui-media-picker | expo-image-picker | react-native-image-picker |
| --- | --- | --- | --- |
| original | +5 MB | +10 MB | +4 MB |
| JPEG q0.7, full size | +165 MB | +130 MB | +143 MB |
| max 1080 px, JPEG q0.7 | **+20 MB** | not offered | +153 MB |

After the pick, nitro-ui-media-picker returns to its idle memory. react-native-image-picker kept 50 to 105 MB more resident after a resize, and expo-image-picker up to 54 MB after a re-encode.

## Opening the picker

Button press until the system photo picker is on screen. Measured on a quieter host (load average 2 to 8), the libraries interleaved; the first open after an app start is slower for all three and is left out.

| nitro-ui-media-picker | expo-image-picker | react-native-image-picker |
| --- | --- | --- |
| 0.44 to 0.56 s | 0.28 to 0.62 s | 0.15 to 0.79 s |

Most of this is the system picker starting. The library's own part, from the press until Android starts the picker, is 17 to 18 ms for nitro-ui-media-picker and 14 to 162 ms for the other two.

nitro-ui-media-picker launches the picker straight from NitroUI's activity, as the other two do. NitroUI's activity discards its saved state when Android recreates it, which would lose an open picker's result, so the package saves the result registry's state itself and restores it into the recreated activity. A pick therefore survives rotation and Android ending the app.

An earlier version opened the picker from a small activity of its own; Android started the picker only after that activity drew its first frame, which cost 0.7 to 1 s. That activity is gone.

## Correctness

| | nitro-ui-media-picker | expo-image-picker | react-native-image-picker |
| --- | --- | --- | --- |
| Rotated photo reported as 3024×4032 | Yes | Yes | Yes |
| `quality: 0.7` output size (6 photos) | 9.5 MB | 9.5 MB on disk, but `fileSize` reports the original 16.4 MB | 9.5 MB |
| Resize to fit 1080 px | 1.0 MB | Not offered | 1.2 MB |
| Selection order kept | Yes | Yes | Yes |

## What changed in nitro-ui-media-picker because of this benchmark

- Picked files are copied with a kernel file-to-file transfer instead of through a Java buffer. In a profiled run, copying 6 photos took 2.1 s instead of 4.3 s.
- Images that are re-encoded anyway are decoded straight from the picker, so the original is never written to disk and read back. In back-to-back runs the full-size re-encode went from 5.1 s to 1.5 s; across all runs the emulator's noise hides most of that.
- The picker opens straight from NitroUI's activity, with its result kept across recreation, instead of from an extra activity: opening went from 1.1 to 1.6 s to 0.44 to 0.56 s.
- On Android 9 and later, images are decoded with `ImageDecoder`, which applies EXIF rotation and scales while decoding, so no rotated or scaled copy is kept. A memory budget lets at most 96 MB of bitmaps be decoded at once. Peak memory for a full-size re-encode fell from +257 MB to +165 MB, and for a 1080 px resize it is +20 MB.

## Not measured yet

- iOS. The same comparison needs the React Native app built for iOS, and the iOS camera needs a real iPhone.
- Older Android and iOS versions, and a physical Android phone.

# Picker benchmark

Compares `nitro-ui-media-picker` with `expo-image-picker` and `react-native-image-picker` on the same device, picking the same photos.

## Apps

- `../example`: the NitroUI example app. The `nitro original`, `nitro q0.7` and `nitro 1080 q0.7` buttons run the benchmark.
- `rn/`: an Expo 58 / React Native 0.88.1 app (New Architecture, Hermes) with `expo-image-picker` 58.0.10 and `react-native-image-picker` 8.3.0.

Both are release builds. Every run picks the same 6 photos: 4032×3024 JPEGs of about 2.7 MB each, one stored rotated (EXIF orientation 6).

## Scenarios

| Scenario | nitro-ui-media-picker | expo-image-picker | react-native-image-picker |
| --- | --- | --- | --- |
| original | `{ selectionLimit: 6 }` | `{ quality: 1 }` | `{}` |
| q0.7 | `{ format: 'jpeg', quality: 0.7 }` | `{ quality: 0.7 }` | `{ quality: 0.7 }` |
| 1080 q0.7 | `{ format: 'jpeg', quality: 0.7, maxWidth: 1080, maxHeight: 1080 }` | not offered | `{ quality: 0.7, maxWidth: 1080, maxHeight: 1080 }` |

## What is measured

Each app logs `PICKBENCH start` when the button is pressed and `PICKBENCH done` when the promise resolves, with `console.log`, which both frameworks write to logcat. `parse-android-log.py` combines those lines with the system's own activity events, all on the device clock:

- **open_ms**: button press until the photo picker activity resumed.
- **result_ms**: the picker closed (the user tapped Done) until the result reached JavaScript. This is the library's own work: copying, decoding, re-encoding and reading metadata.
- **Peak memory**: `VmHWM` of the app process after a scenario's runs, against `VmRSS` at idle (`mem.sh`).

The time the user spends choosing photos is not measured.

## Running it (Android)

```sh
adb logcat -c && adb logcat -b events -c
# run the scenario in the app, then:
adb logcat -d -v epoch -b main,events > run.log
python3 parse-android-log.py run.log <name>
```

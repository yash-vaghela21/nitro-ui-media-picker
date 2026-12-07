# Contributing

## Repository layout

A Bun workspace, laid out like Margelo's Nitro repositories.

| Folder | What it is |
| --- | --- |
| `packages/nitro-ui-media-picker/` | The npm package: TypeScript API, Nitro spec, Swift and Kotlin code, the `setup` command, unit tests in `src/__tests__` |
| `apps/example/` | A NitroUI app that uses the package, with the on-device tests in `apps/example/__tests__` |
| `apps/benchmark/` | The comparison with `expo-image-picker` and `react-native-image-picker`: method, results, raw data and the React Native comparison app |
| `.github/workflows/` | CI: package checks, lint, the example typecheck, and the on-device tests on an iOS simulator and an Android emulator |

The root `README.md`, `LICENSE` and `CHANGELOG.md` are copies of the package's, so GitHub and npm show the same page; `bun run check:package` fails when they differ.

## Requirements

- [Bun](https://bun.sh) 1.4 or later (the version is pinned in the root `package.json`).
- Node.js, as in `.nvmrc`.
- iOS: Xcode 27 and an iOS simulator.
- Android: Android Studio with an Android SDK, JDK 17, and an emulator running Android 10 (API 29) or later.

## Setup

```sh
bun install   # the whole workspace: the package, the example app and their tooling
```

## The package

Everything runs from the repository root:

```sh
bun run specs       # regenerate the Nitro bindings after changing src/ImagePicker.nitro.ts
bun run typecheck
bun run test        # unit tests: option validation, error parsing, the setup command
bun run lint        # ESLint, fixing what it can
bun run format      # Prettier
bun run check:package   # what npm will publish: files, license, version, changelog
```

Commit the regenerated `nitrogen/generated` files with the spec change; CI fails when they are out of date.

## The example app and on-device tests

```sh
bun run example:ios --device <simulator UDID>
bun run example:android --device <emulator serial>
bun run test:ios --device <simulator UDID>
bun run test:android --device <emulator serial>
```

The on-device tests in `apps/example/__tests__/*.harness.ts` run with `nitro-ui-harness`. They cover image processing and the API's validation and errors. The photo picker and camera are system screens that tests cannot drive, so check picker and camera changes by hand on both platforms, including rotating the device and the app being ended while the picker is open on Android.

The example depends on the package with `workspace:*`, so it builds straight from `packages/nitro-ui-media-picker`: edits to the TypeScript, Swift or Kotlin code reach the next build without reinstalling.

## Pull requests

- Keep code comments about the code itself, and only where a reader needs them.
- Add an entry to `CHANGELOG.md` for changes users will notice.
- Update `COMPATIBILITY.md` when you test on a new OS version or device.

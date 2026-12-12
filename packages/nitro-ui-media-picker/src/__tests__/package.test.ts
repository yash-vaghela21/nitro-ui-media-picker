import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import manifest from '../../package.json'
import nitro from '../../nitro.json'

const root = join(import.meta.dir, '..', '..')

describe('package manifest', () => {
  test('registers the Android activity initializer with NitroUI', () => {
    expect(manifest.nitroUI.android.activityInitializer).toBe(
      'com.margelo.nitro.mediapicker.ImagePickerActivityInitializer'
    )
  })

  test('pins nitro-core and nitrogen to the same Nitro build', () => {
    expect(manifest.dependencies['nitro-core']).toBe(
      manifest.devDependencies.nitrogen
    )
  })

  test('names the native module after the package, so it cannot clash with another picker', () => {
    expect(nitro.apple.moduleName).toBe('NitroMediaPicker')
    expect(nitro.android.cxxLibName).toBe('NitroMediaPicker')
    expect(nitro.cxxNamespace).toEqual(['mediapicker'])
    expect(nitro.android.namespace).toEqual(['mediapicker'])
    expect(readFileSync(join(root, 'Package.swift'), 'utf8')).toContain(
      'let name = "NitroMediaPicker"'
    )
    expect(
      existsSync(
        join(root, 'android/src/main/java/com/margelo/nitro/mediapicker')
      )
    ).toBe(true)
    expect(
      manifest.nitroUI.android.activityInitializer.startsWith(
        'com.margelo.nitro.mediapicker.'
      )
    ).toBe(true)
    // Manifests written by setup before the rename still name this class; Android crashes on launch without it.
    expect(
      existsSync(
        join(
          root,
          'android/src/main/java/com/margelo/nitro/imagepicker/CaptureFileProvider.kt'
        )
      )
    ).toBe(true)
  })
})

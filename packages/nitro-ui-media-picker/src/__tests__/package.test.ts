import { describe, expect, test } from 'bun:test'
import manifest from '../../package.json'

describe('package manifest', () => {
  test('registers the Android activity initializer with NitroUI', () => {
    expect(manifest.nitroUI.android.activityInitializer).toBe(
      'com.margelo.nitro.imagepicker.ImagePickerActivityInitializer'
    )
  })

  test('pins nitro-core and nitrogen to the same Nitro build', () => {
    expect(manifest.dependencies['nitro-core']).toBe(
      manifest.devDependencies.nitrogen
    )
  })
})

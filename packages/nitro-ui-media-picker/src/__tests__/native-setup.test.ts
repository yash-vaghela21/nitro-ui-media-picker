import { describe, expect, test } from 'bun:test'
// @ts-expect-error The setup script is plain JavaScript without type declarations.
import {
  addAndroidEntries,
  addIosUsageDescriptions,
} from '../../bin/native-setup.js'

const STARTER = `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application android:label="@string/app_name">
    <activity android:name=".MainActivity" android:exported="true" />
  </application>
</manifest>`

describe('addAndroidEntries', () => {
  test('declares the photo picker backport and the capture provider inside <application>', () => {
    const { manifest, changes } = addAndroidEntries(STARTER)
    expect(changes.length).toBe(3)
    expect(manifest).toContain('xmlns:tools="http://schemas.android.com/tools"')
    const application = manifest.slice(
      manifest.indexOf('<application'),
      manifest.indexOf('</application>')
    )
    expect(application).toContain('android:exported="false"')
    expect(application).toContain(
      'com.google.android.gms.metadata.MODULE_DEPENDENCIES'
    )
    expect(application).toContain('.MainActivity')
    expect(application).toContain(
      'android:authorities="${applicationId}.nitro-ui-media-picker.capture"'
    )
    expect(application).toContain('android:grantUriPermissions="true"')
  })

  test('changes nothing the second time', () => {
    const once = addAndroidEntries(STARTER).manifest
    const twice = addAndroidEntries(once)
    expect(twice.changes).toEqual([])
    expect(twice.manifest).toBe(once)
  })

  test('keeps an existing tools namespace', () => {
    const withTools = STARTER.replace(
      '<manifest',
      '<manifest xmlns:tools="http://schemas.android.com/tools"'
    )
    const { manifest } = addAndroidEntries(withTools)
    expect(manifest.match(/xmlns:tools=/g)?.length).toBe(1)
  })

  test('renames the capture provider that setup declared before 0.2.0', () => {
    const old = addAndroidEntries(STARTER).manifest.replace(
      'com.margelo.nitro.mediapicker.CaptureFileProvider',
      'com.margelo.nitro.imagepicker.CaptureFileProvider'
    )
    const { manifest, changes } = addAndroidEntries(old)
    expect(changes).toEqual([
      'renamed the camera capture provider to its new class',
    ])
    expect(manifest).not.toContain(
      'com.margelo.nitro.imagepicker.CaptureFileProvider'
    )
    expect(
      manifest.split('com.margelo.nitro.mediapicker.CaptureFileProvider').length
    ).toBe(2)
    expect(addAndroidEntries(manifest).changes).toEqual([])
  })

  test("leaves another package's provider alone", () => {
    const other = `    <provider
      android:name="com.margelo.nitro.nitroui.imagepicker.ImagePickerFileProvider"
      android:authorities="\${applicationId}.imagepicker.fileprovider"
      android:exported="false"
      android:grantUriPermissions="true" />
    <provider
      android:name="com.margelo.nitro.imagepicker.CaptureFileProvider"
      android:authorities="\${applicationId}.someone-else.capture" />
`
    const withOther = STARTER.replace(
      '  </application>',
      `${other}  </application>`
    )
    const { manifest } = addAndroidEntries(withOther)
    expect(manifest).toContain(other)
    expect(manifest).toContain(
      'com.margelo.nitro.mediapicker.CaptureFileProvider'
    )
  })

  test('refuses a manifest without an <application> element', () => {
    expect(() => addAndroidEntries('<manifest></manifest>')).toThrow(
      '<application>'
    )
  })
})

const PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
\t<key>CFBundleName</key>
\t<string>Example</string>
</dict>
</plist>
`

describe('addIosUsageDescriptions', () => {
  test('adds the camera and microphone descriptions inside the top-level dict', () => {
    const { plist, changes } = addIosUsageDescriptions(PLIST)
    expect(changes).toEqual([
      'added NSCameraUsageDescription',
      'added NSMicrophoneUsageDescription',
    ])
    expect(plist.indexOf('NSCameraUsageDescription')).toBeLessThan(
      plist.lastIndexOf('</dict>')
    )
    expect(plist).toContain('<key>CFBundleName</key>')
  })

  test('keeps a description the app already has', () => {
    const own = PLIST.replace(
      '</dict>',
      '\t<key>NSCameraUsageDescription</key>\n\t<string>Scan receipts</string>\n</dict>'
    )
    const { plist, changes } = addIosUsageDescriptions(own)
    expect(changes).toEqual(['added NSMicrophoneUsageDescription'])
    expect(plist).toContain('Scan receipts')
    expect(plist.match(/NSCameraUsageDescription/g)?.length).toBe(1)
  })

  test('changes nothing the second time', () => {
    const once = addIosUsageDescriptions(PLIST).plist
    expect(addIosUsageDescriptions(once).changes).toEqual([])
  })
})

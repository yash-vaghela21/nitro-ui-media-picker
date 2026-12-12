// Edits for the app's native projects. NitroUI compiles a module's Kotlin sources but does not merge
// its AndroidManifest.xml, so the entries the picker needs are declared in the app's manifest.
const BACKPORT_SERVICE = 'com.google.android.gms.metadata.ModuleDependencies'
const CAPTURE_PROVIDER = 'com.margelo.nitro.mediapicker.CaptureFileProvider'
// The provider's class before 0.2.0, when the native module shared its name with nitro-ui-image-picker.
const OLD_CAPTURE_PROVIDER = 'com.margelo.nitro.imagepicker.CaptureFileProvider'
const CAPTURE_AUTHORITY = 'nitro-ui-media-picker.capture'

// Asks Google Play services to install the photo picker on Android 4.4 to 10, where the system has none.
const BACKPORT_XML = `    <!-- Added by nitro-ui-media-picker: installs the photo picker on Android versions without one. -->
    <service
      android:name="${BACKPORT_SERVICE}"
      android:enabled="false"
      android:exported="false"
      tools:ignore="MissingClass">
      <intent-filter>
        <action android:name="com.google.android.gms.metadata.MODULE_DEPENDENCIES" />
      </intent-filter>
      <meta-data android:name="photopicker_activity:0:required" android:value="" />
    </service>`

const PROVIDER_XML = `    <!-- Added by nitro-ui-media-picker: receives photos and videos from the camera app. -->
    <provider
      android:name="${CAPTURE_PROVIDER}"
      android:authorities="\${applicationId}.${CAPTURE_AUTHORITY}"
      android:exported="false"
      android:grantUriPermissions="true" />`

export function addAndroidEntries(manifest) {
  const changes = []
  let next = manifest
  if (!/<application[\s>]/.test(next) || !next.includes('</application>')) {
    throw new Error('AndroidManifest.xml has no <application> element')
  }
  if (!next.includes('xmlns:tools=')) {
    next = next.replace(
      /<manifest\b/,
      '<manifest xmlns:tools="http://schemas.android.com/tools"'
    )
    changes.push('added the tools namespace')
  }
  // Rename only the provider that carries this package's authority, never another package's.
  next = next.replace(/<provider\b[^>]*>/g, (element) => {
    if (
      !element.includes(OLD_CAPTURE_PROVIDER) ||
      !element.includes(CAPTURE_AUTHORITY)
    )
      return element
    changes.push('renamed the camera capture provider to its new class')
    return element.replace(OLD_CAPTURE_PROVIDER, CAPTURE_PROVIDER)
  })
  const additions = []
  if (!next.includes(BACKPORT_SERVICE)) {
    additions.push(BACKPORT_XML)
    changes.push('declared the Google Play services photo picker backport')
  }
  if (!next.includes(CAPTURE_PROVIDER)) {
    additions.push(PROVIDER_XML)
    changes.push('declared the camera capture provider')
  }
  if (additions.length > 0) {
    // Insert at the start of the closing tag's line, so the added entries keep their own indentation.
    const closing = next.lastIndexOf('</application>')
    const lineStart = next.lastIndexOf('\n', closing) + 1
    next = `${next.slice(0, lineStart)}${additions.join('\n')}\n${next.slice(lineStart)}`
  }
  return { manifest: next, changes }
}

const USAGE_DESCRIPTIONS = {
  NSCameraUsageDescription: 'Takes photos and videos you choose to add.',
  NSMicrophoneUsageDescription: 'Records sound with the videos you take.',
}

// iOS ends an app that opens the camera without these. Existing values are kept.
export function addIosUsageDescriptions(plist) {
  const changes = []
  const closing = plist.lastIndexOf('</dict>')
  if (closing === -1) throw new Error('Info.plist has no top-level <dict>')
  const additions = []
  for (const [key, text] of Object.entries(USAGE_DESCRIPTIONS)) {
    if (plist.includes(`<key>${key}</key>`)) continue
    additions.push(`\t<key>${key}</key>\n\t<string>${text}</string>`)
    changes.push(`added ${key}`)
  }
  if (additions.length === 0) return { plist, changes }
  const lineStart = plist.lastIndexOf('\n', closing) + 1
  return {
    plist: `${plist.slice(0, lineStart)}${additions.join('\n')}\n${plist.slice(lineStart)}`,
    changes,
  }
}

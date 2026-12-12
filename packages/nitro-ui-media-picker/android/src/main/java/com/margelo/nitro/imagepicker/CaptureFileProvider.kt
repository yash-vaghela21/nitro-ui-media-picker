package com.margelo.nitro.imagepicker

/**
 * The provider's class name before 0.2.0. Android creates every declared provider when the app starts,
 * so an app that updated without re-running `setup` would crash on launch without this class.
 * `setup` renames the manifest entry to com.margelo.nitro.mediapicker.CaptureFileProvider.
 */
class CaptureFileProvider : com.margelo.nitro.mediapicker.CaptureFileProvider()

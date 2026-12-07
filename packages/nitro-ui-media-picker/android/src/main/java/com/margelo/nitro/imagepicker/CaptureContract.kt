package com.margelo.nitro.imagepicker

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import androidx.activity.result.contract.ActivityResultContract

class CaptureContract(private val video: Boolean, private val front: Boolean, private val maxDuration: Double) :
  ActivityResultContract<Uri, Boolean>() {
  override fun createIntent(context: Context, input: Uri): Intent {
    val intent = Intent(if (video) MediaStore.ACTION_VIDEO_CAPTURE else MediaStore.ACTION_IMAGE_CAPTURE)
      .putExtra(MediaStore.EXTRA_OUTPUT, input)
      .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
    // Grants the camera app access to the URI; EXTRA_OUTPUT alone is not enough on every Android version.
    intent.clipData = ClipData.newRawUri("output", input)
    if (video) {
      intent.putExtra(MediaStore.EXTRA_VIDEO_QUALITY, 1)
      if (maxDuration > 0) intent.putExtra(MediaStore.EXTRA_DURATION_LIMIT, maxDuration.toInt().coerceAtLeast(1))
    }
    if (front) {
      // No standard extra exists; these are the ones common camera apps read.
      intent.putExtra("android.intent.extras.CAMERA_FACING", 1)
      intent.putExtra("android.intent.extras.LENS_FACING_FRONT", 1)
      intent.putExtra("android.intent.extra.USE_FRONT_CAMERA", true)
    }
    return intent
  }

  override fun parseResult(resultCode: Int, intent: Intent?): Boolean = resultCode == Activity.RESULT_OK
}

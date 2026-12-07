package com.margelo.nitro.imagepicker

import android.app.Activity
import android.content.Context
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import com.margelo.nitroui.runtime.NitroActivity
import com.margelo.nitroui.runtime.NitroActivityInitializer
import java.lang.ref.WeakReference

object ImagePickerActivityInitializer : NitroActivityInitializer {
  @Volatile
  var applicationContext: Context? = null
    private set

  @Volatile
  private var activity: WeakReference<NitroActivity>? = null

  val currentActivity: Activity?
    get() = activity?.get()

  override fun onCreate(activity: NitroActivity) {
    if (applicationContext == null) applicationContext = activity.applicationContext
    PickerHost.install(activity.application)
    this.activity = WeakReference(activity)
    activity.lifecycle.addObserver(object : DefaultLifecycleObserver {
      override fun onDestroy(owner: LifecycleOwner) {
        // A configuration change keeps NitroUI's JavaScript runtime. Any other destruction ends it,
        // and a pick still open then has nobody to resolve, so it is saved for getPendingResult().
        if (!activity.isChangingConfigurations) PickerCoordinator.runtimeEnded()
        val tracked = this@ImagePickerActivityInitializer.activity
        if (tracked?.get() === activity) this@ImagePickerActivityInitializer.activity = null
      }
    })
  }
}

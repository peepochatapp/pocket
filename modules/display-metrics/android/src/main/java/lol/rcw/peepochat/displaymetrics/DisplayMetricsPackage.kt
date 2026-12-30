package lol.rcw.peepochat.displaymetrics

import android.app.Activity
import android.content.Context
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

class DisplayMetricsPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> {
    (activityContext as? Activity)?.let(DisplayMetricsSync::setCurrent)
    return listOf(DisplayMetricsLifecycleListener())
  }
}

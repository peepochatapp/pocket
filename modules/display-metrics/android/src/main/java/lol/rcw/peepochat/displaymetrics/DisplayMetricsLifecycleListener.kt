package lol.rcw.peepochat.displaymetrics

import android.app.Activity
import android.view.ViewGroup
import expo.modules.core.interfaces.ReactActivityLifecycleListener

internal class DisplayMetricsLifecycleListener : ReactActivityLifecycleListener {
  private var syncView: DisplayMetricsSyncView? = null

  override fun onContentChanged(activity: Activity) {
    DisplayMetricsSync.apply(activity)
    syncView?.let { (it.parent as? ViewGroup)?.removeView(it) }
    syncView = DisplayMetricsSyncView(activity).also {
      (activity.window.decorView as ViewGroup).addView(it, ViewGroup.LayoutParams(0, 0))
    }
  }

  override fun onResume(activity: Activity) {
    DisplayMetricsSync.apply(activity)
  }

  override fun onDestroy(activity: Activity) {
    syncView = null
  }
}

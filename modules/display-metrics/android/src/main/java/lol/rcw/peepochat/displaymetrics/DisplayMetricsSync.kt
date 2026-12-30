package lol.rcw.peepochat.displaymetrics

import android.app.Activity
import android.util.DisplayMetrics
import com.facebook.react.uimanager.DisplayMetricsHolder
import java.lang.ref.WeakReference

// React Native takes density from the default display but scaledDensity from the
// app's configuration. On an external display (Samsung DeX) those disagree, so
// text is drawn at one density and measured at another. The activity's own
// resources are what Fabric lays views out with, so text has to use them too.
internal object DisplayMetricsSync {
  @Volatile private var current = WeakReference<Activity>(null)

  fun setCurrent(activity: Activity) {
    current = WeakReference(activity)
  }

  fun applyCurrent() {
    current.get()?.let(::apply)
  }

  fun apply(activity: Activity) {
    val window = activity.resources.displayMetrics
    val metrics = DisplayMetrics()
    metrics.setTo(window)
    @Suppress("DEPRECATION")
    activity.windowManager.defaultDisplay.getRealMetrics(metrics)
    metrics.density = window.density
    metrics.densityDpi = window.densityDpi
    @Suppress("DEPRECATION")
    metrics.scaledDensity = window.scaledDensity
    DisplayMetricsHolder.setScreenDisplayMetrics(metrics)
  }
}

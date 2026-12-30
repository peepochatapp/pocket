package lol.rcw.peepochat.displaymetrics

import android.annotation.SuppressLint
import android.app.Activity
import android.content.res.Configuration
import android.view.View
import android.view.ViewTreeObserver

// React Native resets its metrics on every configuration change and rotation.
// Views hear about configuration changes after the activity does, and global
// layout listeners run in the order they were attached, so as the last child of
// the decor view this always runs after React Native and before the next layout.
@SuppressLint("ViewConstructor")
internal class DisplayMetricsSyncView(private val activity: Activity) :
  View(activity), ViewTreeObserver.OnGlobalLayoutListener {
  init {
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    viewTreeObserver.addOnGlobalLayoutListener(this)
  }

  override fun onDetachedFromWindow() {
    viewTreeObserver.removeOnGlobalLayoutListener(this)
    super.onDetachedFromWindow()
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    DisplayMetricsSync.apply(activity)
  }

  override fun onGlobalLayout() {
    DisplayMetricsSync.apply(activity)
  }
}

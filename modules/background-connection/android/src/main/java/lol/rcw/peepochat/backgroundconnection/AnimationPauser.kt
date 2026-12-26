package lol.rcw.peepochat.backgroundconnection

import android.app.Activity
import android.app.Application
import android.graphics.drawable.Animatable
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.inspector.WindowInspector
import android.widget.ImageView
import com.facebook.react.ReactActivity
import java.lang.ref.WeakReference
import java.util.Collections
import java.util.IdentityHashMap
import java.util.WeakHashMap

/**
 * expo-image's animated WebP decoder keeps running while the app is hidden, and the
 * foreground service keeps the process alive, so stop it when the activity stops.
 */
internal class AnimationPauser : Application.ActivityLifecycleCallbacks {
  private class Paused(val view: WeakReference<ImageView>, val drawable: WeakReference<Drawable>)

  private val paused = WeakHashMap<Activity, List<Paused>>()

  override fun onActivityStopped(activity: Activity) {
    if (activity !is ReactActivity) return
    val roots = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      WindowInspector.getGlobalWindowViews()
    } else {
      listOfNotNull(activity.window?.peekDecorView())
    }
    val running = mutableListOf<Paused>()
    for (root in roots) collectRunning(root, running)
    for (entry in running) {
      (entry.drawable.get() as? Animatable)?.stop()
    }
    paused[activity] = running
  }

  override fun onActivityStarted(activity: Activity) {
    val entries = paused.remove(activity) ?: return
    val started = Collections.newSetFromMap(IdentityHashMap<Drawable, Boolean>())
    for (entry in entries) {
      val drawable = entry.drawable.get() ?: continue
      if (entry.view.get()?.drawable !== drawable || !started.add(drawable)) continue
      (drawable as? Animatable)?.start()
    }
  }

  override fun onActivityDestroyed(activity: Activity) {
    paused.remove(activity)
  }

  private fun collectRunning(view: View, into: MutableList<Paused>) {
    if (view is ImageView) {
      val drawable = view.drawable
      if (drawable is Animatable && drawable.isRunning) {
        into.add(Paused(WeakReference(view), WeakReference(drawable)))
      }
    }
    if (view is ViewGroup) {
      for (index in 0 until view.childCount) collectRunning(view.getChildAt(index), into)
    }
  }

  override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
  override fun onActivityResumed(activity: Activity) = Unit
  override fun onActivityPaused(activity: Activity) = Unit
  override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
}

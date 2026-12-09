package lol.rcw.peepochat.streamwindow

import android.app.Activity
import android.content.pm.ActivityInfo
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.app.OnPictureInPictureModeChangedProvider
import androidx.core.app.PictureInPictureModeChangedInfo
import androidx.core.util.Consumer
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.lang.ref.WeakReference

class PictureInPictureOptions : Record {
  @Field var enabled: Boolean = false
  @Field var autoEnter: Boolean = false
  @Field var aspectWidth: Int = 16
  @Field var aspectHeight: Int = 9
}

class StreamWindowModule : Module() {
  private val mainHandler = Handler(Looper.getMainLooper())
  private var attached: WeakReference<Activity>? = null
  private var pendingExit: Pair<Lifecycle, LifecycleEventObserver>? = null
  private var fullscreen = false
  private var fullscreenApplied = false
  private var savedOrientation: Int? = null

  private val pipListener = Consumer<PictureInPictureModeChangedInfo> { info ->
    onPictureInPictureChanged(info.isInPictureInPictureMode)
  }

  private val visibilityObserver = LifecycleEventObserver { _, event ->
    when (event) {
      Lifecycle.Event.ON_START -> sendEvent(EVENT_VISIBILITY, mapOf("visible" to true))
      Lifecycle.Event.ON_STOP -> sendEvent(EVENT_VISIBILITY, mapOf("visible" to false))
      Lifecycle.Event.ON_RESUME -> currentActivity()?.let { if (fullscreen) applyFullscreen(it) }
      else -> Unit
    }
  }

  override fun definition() = ModuleDefinition {
    Name("StreamWindow")

    Events(EVENT_PICTURE_IN_PICTURE, EVENT_VISIBILITY)

    OnCreate {
      mainHandler.post { currentActivity()?.let(::attach) }
    }

    OnActivityEntersForeground {
      mainHandler.post { currentActivity()?.let(::attach) }
    }

    OnDestroy {
      mainHandler.post {
        StreamWindowState.enabled = false
        StreamWindowState.autoEnter = false
        val activity = attached?.get()
        if (activity != null) {
          StreamWindowState.apply(activity)
          if (fullscreen) {
            fullscreen = false
            applyFullscreen(activity)
          }
        }
        detach()
      }
    }

    Function("isPictureInPictureSupported") {
      currentActivity()?.let(StreamWindowState::isSupported) ?: false
    }

    Function("isInPictureInPicture") {
      currentActivity()?.isInPictureInPictureMode ?: false
    }

    AsyncFunction("configurePictureInPicture") { options: PictureInPictureOptions ->
      StreamWindowState.enabled = options.enabled
      StreamWindowState.autoEnter = options.autoEnter
      StreamWindowState.setAspect(options.aspectWidth, options.aspectHeight)
      currentActivity()?.let {
        attach(it)
        StreamWindowState.apply(it)
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("enterPictureInPicture") {
      val activity = currentActivity() ?: return@AsyncFunction false
      attach(activity)
      StreamWindowState.enter(activity)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("setFullscreen") { enabled: Boolean ->
      fullscreen = enabled
      currentActivity()?.let(::applyFullscreen)
    }.runOnQueue(Queues.MAIN)
  }

  private fun currentActivity(): Activity? = appContext.currentActivity

  private fun attach(activity: Activity) {
    if (attached?.get() === activity) return
    detach()
    (activity as? OnPictureInPictureModeChangedProvider)?.addOnPictureInPictureModeChangedListener(pipListener)
    (activity as? LifecycleOwner)?.lifecycle?.addObserver(visibilityObserver)
    attached = WeakReference(activity)
    StreamWindowState.apply(activity)
  }

  private fun detach() {
    clearPendingExit()
    val activity = attached?.get() ?: return
    (activity as? OnPictureInPictureModeChangedProvider)?.removeOnPictureInPictureModeChangedListener(pipListener)
    (activity as? LifecycleOwner)?.lifecycle?.removeObserver(visibilityObserver)
    attached = null
  }

  // Leaving picture-in-picture either expands Pocket (it resumes) or closes the
  // window (it stops). The order of these callbacks varies between Android versions.
  private fun onPictureInPictureChanged(active: Boolean) {
    clearPendingExit()
    if (active) {
      sendPictureInPicture(active = true, dismissed = false)
      return
    }
    val lifecycle = (attached?.get() as? LifecycleOwner)?.lifecycle
    if (lifecycle == null) {
      sendPictureInPicture(active = false, dismissed = false)
      return
    }
    if (!lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) {
      sendPictureInPicture(active = false, dismissed = true)
      return
    }
    val observer = LifecycleEventObserver { _, event ->
      when (event) {
        Lifecycle.Event.ON_RESUME -> {
          clearPendingExit()
          sendPictureInPicture(active = false, dismissed = false)
        }
        Lifecycle.Event.ON_STOP, Lifecycle.Event.ON_DESTROY -> {
          clearPendingExit()
          sendPictureInPicture(active = false, dismissed = true)
        }
        else -> Unit
      }
    }
    pendingExit = lifecycle to observer
    lifecycle.addObserver(observer)
    if (pendingExit?.second === observer) mainHandler.postDelayed(exitFallback, EXIT_FALLBACK_MS)
  }

  private val exitFallback = Runnable {
    if (pendingExit == null) return@Runnable
    clearPendingExit()
    sendPictureInPicture(active = false, dismissed = false)
  }

  private fun clearPendingExit() {
    mainHandler.removeCallbacks(exitFallback)
    val (lifecycle, observer) = pendingExit ?: return
    pendingExit = null
    lifecycle.removeObserver(observer)
  }

  private fun sendPictureInPicture(active: Boolean, dismissed: Boolean) {
    sendEvent(EVENT_PICTURE_IN_PICTURE, mapOf("active" to active, "dismissed" to dismissed))
  }

  private fun applyFullscreen(activity: Activity) {
    if (!fullscreen && !fullscreenApplied) return
    try {
      val window = activity.window
      val controller = WindowCompat.getInsetsController(window, window.decorView)
      if (fullscreen) {
        if (savedOrientation == null) savedOrientation = activity.requestedOrientation
        activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
      } else {
        savedOrientation?.let { activity.requestedOrientation = it }
        savedOrientation = null
        controller.show(WindowInsetsCompat.Type.systemBars())
      }
      fullscreenApplied = fullscreen
    } catch (e: Exception) {
      Log.w(TAG, "Couldn't change fullscreen", e)
    }
  }

  companion object {
    private const val TAG = "PocketStreamWindow"
    private const val EXIT_FALLBACK_MS = 1_000L
    const val EVENT_PICTURE_IN_PICTURE = "onPictureInPictureChange"
    const val EVENT_VISIBILITY = "onVisibilityChange"
  }
}

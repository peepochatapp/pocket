package lol.rcw.peepochat.streamwindow

import android.app.Activity
import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import android.util.Rational

object StreamWindowState {
  private const val TAG = "PocketStreamWindow"
  private const val MIN_ASPECT = 1 / 2.39
  private const val MAX_ASPECT = 2.39

  @Volatile var enabled = false
  @Volatile var autoEnter = false
  @Volatile private var aspect = Rational(16, 9)

  fun setAspect(width: Int, height: Int) {
    if (width <= 0 || height <= 0) return
    val ratio = width.toDouble() / height
    if (ratio < MIN_ASPECT || ratio > MAX_ASPECT) return
    aspect = Rational(width, height)
  }

  fun isSupported(activity: Activity): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
      activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)

  fun apply(activity: Activity) {
    if (!isSupported(activity)) return
    try {
      activity.setPictureInPictureParams(params())
    } catch (e: Exception) {
      Log.w(TAG, "Couldn't update picture-in-picture params", e)
    }
  }

  fun enter(activity: Activity): Boolean {
    if (!enabled || !isSupported(activity)) return false
    if (activity.isInPictureInPictureMode) return true
    return try {
      activity.enterPictureInPictureMode(params())
    } catch (e: Exception) {
      Log.w(TAG, "Couldn't enter picture-in-picture", e)
      false
    }
  }

  fun enterOnLeave(activity: Activity) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return
    if (enabled && autoEnter) enter(activity)
  }

  private fun params(): PictureInPictureParams {
    val builder = PictureInPictureParams.Builder().setAspectRatio(aspect)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      builder.setAutoEnterEnabled(enabled && autoEnter)
      builder.setSeamlessResizeEnabled(false)
    }
    return builder.build()
  }
}

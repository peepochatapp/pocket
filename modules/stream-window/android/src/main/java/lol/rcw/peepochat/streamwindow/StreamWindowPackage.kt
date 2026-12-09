package lol.rcw.peepochat.streamwindow

import android.app.Activity
import android.content.Context
import expo.modules.core.BasePackage
import expo.modules.core.interfaces.ReactActivityLifecycleListener

class StreamWindowPackage : BasePackage() {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> =
    listOf(StreamWindowLifecycleListener())
}

private class StreamWindowLifecycleListener : ReactActivityLifecycleListener {
  override fun onUserLeaveHint(activity: Activity) {
    StreamWindowState.enterOnLeave(activity)
  }
}

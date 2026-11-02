package lol.rcw.peepochat.backgroundconnection

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.lang.ref.WeakReference

class StartOptions : Record {
  @Field var title: String = "Peepochat Pocket"
  @Field var text: String = "Staying connected to chat"
  @Field var stopLabel: String = "Stop"
  @Field var tickIntervalMs: Double = BackgroundConnectionService.DEFAULT_TICK_INTERVAL_MS.toDouble()
}

class ChatNotificationOptions : Record {
  /** "ping" or "live". */
  @Field var kind: String = "ping"
  /** Unique per notification; the same key replaces the earlier one. */
  @Field var key: String = ""
  @Field var channelLogin: String = ""
  @Field var title: String = ""
  @Field var body: String = ""
  /** Opened in Pocket when the notification is tapped. */
  @Field var url: String = ""
}

class BackgroundConnectionModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("React context is gone")

  override fun definition() = ModuleDefinition {
    Name("BackgroundConnection")

    Events(
      BackgroundConnectionService.EVENT_TICK,
      BackgroundConnectionService.EVENT_STOP_PRESSED,
      BackgroundConnectionService.EVENT_TASK_REMOVED,
      BackgroundConnectionService.EVENT_STOPPED,
    )

    OnCreate { instance = WeakReference(this@BackgroundConnectionModule) }

    OnDestroy {
      if (instance?.get() === this@BackgroundConnectionModule) instance = null
    }

    /** Starts (or updates) the service. Only works while the app is on screen. */
    Function("start") { options: StartOptions ->
      val intent = Intent(context, BackgroundConnectionService::class.java)
        .setAction(BackgroundConnectionService.ACTION_START)
        .putExtra(BackgroundConnectionService.EXTRA_TITLE, options.title)
        .putExtra(BackgroundConnectionService.EXTRA_TEXT, options.text)
        .putExtra(BackgroundConnectionService.EXTRA_STOP_LABEL, options.stopLabel)
        .putExtra(BackgroundConnectionService.EXTRA_TICK_INTERVAL_MS, options.tickIntervalMs.toLong())
      try {
        ContextCompat.startForegroundService(context, intent)
        true
      } catch (e: Exception) {
        Log.w("PocketBackground", "Couldn't start service", e)
        false
      }
    }

    Function("stop") {
      context.stopService(Intent(context, BackgroundConnectionService::class.java))
    }

    Function("isRunning") { BackgroundConnectionService.running }

    Function("areNotificationsEnabled") {
      NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    Function("showChatNotification") { options: ChatNotificationOptions ->
      ChatNotifications.show(
        context,
        options.kind,
        options.key,
        options.channelLogin,
        options.title,
        options.body,
        options.url,
      )
    }

    Function("cancelChannelNotifications") { channelLogin: String ->
      ChatNotifications.cancelChannel(context, channelLogin)
    }

    Function("cancelAllChatNotifications") {
      ChatNotifications.cancelAll(context)
    }

    Function("openNotificationSettings") {
      val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }
  }

  companion object {
    @Volatile
    private var instance: WeakReference<BackgroundConnectionModule>? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    /** Sends an event to JS if the React instance is still around. */
    fun emit(name: String, body: Map<String, Any?>) {
      val module = instance?.get() ?: return
      mainHandler.post {
        try {
          module.sendEvent(name, body)
        } catch (e: Exception) {
          Log.w("PocketBackground", "Couldn't deliver $name", e)
        }
      }
    }
  }
}

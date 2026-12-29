package lol.rcw.peepochat.backgroundconnection

import android.app.Application
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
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
import java.io.File
import java.lang.ref.WeakReference

class StartOptions : Record {
  @Field var title: String = "Peepochat Pocket"
  @Field var text: String = "Staying connected to chat"
  @Field var stopLabel: String = "Stop"
  @Field var tickIntervalMs: Double = BackgroundConnectionService.DEFAULT_TICK_INTERVAL_MS.toDouble()
}

class ChatNotificationOptions : Record {
  @Field var kind: String = "ping"
  @Field var key: String = ""
  @Field var channelLogin: String = ""
  @Field var title: String = ""
  @Field var body: String = ""
  @Field var url: String = ""
  @Field var avatarUrl: String? = null
}

class BackgroundConnectionModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("React context is gone")

  private var dataSaverReceiver: BroadcastReceiver? = null
  private val animationPauser = AnimationPauser()

  override fun definition() = ModuleDefinition {
    Name("BackgroundConnection")

    Events(
      BackgroundConnectionService.EVENT_TICK,
      BackgroundConnectionService.EVENT_STOP_PRESSED,
      BackgroundConnectionService.EVENT_TASK_REMOVED,
      BackgroundConnectionService.EVENT_STOPPED,
      EVENT_DATA_SAVER_CHANGED,
    )

    OnCreate {
      instance = WeakReference(this@BackgroundConnectionModule)
      registerDataSaverReceiver()
      application?.registerActivityLifecycleCallbacks(animationPauser)
    }

    OnDestroy {
      unregisterDataSaverReceiver()
      application?.unregisterActivityLifecycleCallbacks(animationPauser)
      if (instance?.get() === this@BackgroundConnectionModule) instance = null
    }

    Function("start") { options: StartOptions ->
      val intent = Intent(context, BackgroundConnectionService::class.java)
        .setAction(BackgroundConnectionService.ACTION_START)
        .putExtra(BackgroundConnectionService.EXTRA_TITLE, options.title)
        .putExtra(BackgroundConnectionService.EXTRA_TEXT, options.text)
        .putExtra(BackgroundConnectionService.EXTRA_STOP_LABEL, options.stopLabel)
        .putExtra(BackgroundConnectionService.EXTRA_TICK_INTERVAL_MS, options.tickIntervalMs.toLong())
      BackgroundConnectionService.willStart()
      try {
        ContextCompat.startForegroundService(context, intent)
        true
      } catch (e: Exception) {
        Log.w("PocketBackground", "Couldn't start service", e)
        BackgroundConnectionService.startFailed()
        false
      }
    }

    Function("stop") {
      if (!BackgroundConnectionService.deferStop()) {
        context.stopService(Intent(context, BackgroundConnectionService::class.java))
      }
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
        options.avatarUrl,
      )
    }

    Function("cancelChannelNotifications") { channelLogin: String ->
      ChatNotifications.cancelChannel(context, channelLogin)
    }

    Function("cancelAllChatNotifications") {
      ChatNotifications.cancelAll(context)
    }

    Function("isDataSaverEnabled") { isDataSaverEnabled() }

    Function("getMaxCpuFrequencyKhz") { maxCpuFrequencyKhz() }

    Function("openNotificationSettings") {
      val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }
  }

  private val application: Application?
    get() = appContext.reactContext?.applicationContext as? Application

  private fun isDataSaverEnabled(): Boolean {
    val manager = appContext.reactContext?.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
      ?: return false
    return manager.restrictBackgroundStatus == ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED
  }

  private fun maxCpuFrequencyKhz(): Int? =
    try {
      File("/sys/devices/system/cpu")
        .listFiles()
        ?.filter { CPU_DIRECTORY.matches(it.name) }
        ?.mapNotNull { readFrequencyKhz(File(it, "cpufreq/cpuinfo_max_freq")) }
        ?.maxOrNull()
    } catch (e: Exception) {
      Log.w("PocketBackground", "Couldn't read CPU frequencies", e)
      null
    }

  private fun readFrequencyKhz(file: File): Int? =
    try {
      file.readText().trim().toIntOrNull()?.takeIf { it > 0 }
    } catch (_: Exception) {
      null
    }

  // Android only sends this broadcast to receivers registered at runtime.
  private fun registerDataSaverReceiver() {
    val application = appContext.reactContext?.applicationContext ?: return
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        emit(EVENT_DATA_SAVER_CHANGED, mapOf("enabled" to isDataSaverEnabled()))
      }
    }
    try {
      ContextCompat.registerReceiver(
        application,
        receiver,
        IntentFilter(ConnectivityManager.ACTION_RESTRICT_BACKGROUND_CHANGED),
        ContextCompat.RECEIVER_NOT_EXPORTED,
      )
      dataSaverReceiver = receiver
    } catch (e: Exception) {
      Log.w("PocketBackground", "Couldn't watch Data Saver", e)
    }
  }

  private fun unregisterDataSaverReceiver() {
    val receiver = dataSaverReceiver ?: return
    dataSaverReceiver = null
    try {
      appContext.reactContext?.applicationContext?.unregisterReceiver(receiver)
    } catch (_: Exception) {
    }
  }

  companion object {
    const val EVENT_DATA_SAVER_CHANGED = "onDataSaverChanged"

    private val CPU_DIRECTORY = Regex("cpu\\d+")

    @Volatile
    private var instance: WeakReference<BackgroundConnectionModule>? = null
    private val mainHandler = Handler(Looper.getMainLooper())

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

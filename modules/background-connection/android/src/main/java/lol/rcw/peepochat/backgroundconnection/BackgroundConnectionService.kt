package lol.rcw.peepochat.backgroundconnection

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Process
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

/**
 * A foreground service whose only job is to keep the process alive while
 * Pocket is in the background. The Twitch sockets live in JS and are not owned
 * by this service, just like DankChat's connections aren't owned by its service.
 *
 * While running it posts a tick to JS every [tickIntervalMs]. React Native
 * doesn't run JS timers in the background, so the ticks drive the chat
 * store's heartbeat, live polling and saving instead.
 */
class BackgroundConnectionService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private var tickIntervalMs = DEFAULT_TICK_INTERVAL_MS
  private var title = "Peepochat Pocket"
  private var text = "Staying connected to chat"
  private var stopLabel = "Stop"

  private val tick = object : Runnable {
    override fun run() {
      BackgroundConnectionModule.emit(EVENT_TICK, mapOf("at" to System.currentTimeMillis().toDouble()))
      handler.postDelayed(this, tickIntervalMs)
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      Log.i(TAG, "Stop pressed")
      BackgroundConnectionModule.emit(EVENT_STOP_PRESSED, emptyMap())
      shutdown()
      return START_NOT_STICKY
    }

    intent?.let {
      title = it.getStringExtra(EXTRA_TITLE) ?: title
      text = it.getStringExtra(EXTRA_TEXT) ?: text
      stopLabel = it.getStringExtra(EXTRA_STOP_LABEL) ?: stopLabel
      tickIntervalMs = it.getLongExtra(EXTRA_TICK_INTERVAL_MS, tickIntervalMs).coerceAtLeast(MIN_TICK_INTERVAL_MS)
    }

    val promoted = promote()
    val stopRequested = takeStart()
    if (!promoted || stopRequested) {
      shutdown()
      return START_NOT_STICKY
    }
    running = true
    handler.removeCallbacks(tick)
    handler.postDelayed(tick, tickIntervalMs)
    // Not sticky: if Android kills the process, Pocket starts fresh next time
    // it's opened rather than reviving a JS-less service.
    return START_NOT_STICKY
  }

  /** Swiped away in recents: quit fully, like DankChat does. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    Log.i(TAG, "Task removed, quitting")
    BackgroundConnectionModule.emit(EVENT_TASK_REMOVED, emptyMap())
    shutdown()
    // Give JS a moment to save chat before the process goes away.
    handler.postDelayed({ Process.killProcess(Process.myPid()) }, KILL_DELAY_MS)
    super.onTaskRemoved(rootIntent)
  }

  /** Android 15+ calls this when a typed service runs out of time. remoteMessaging has no limit today. */
  override fun onTimeout(startId: Int, fgsType: Int) {
    Log.w(TAG, "Foreground service timed out (type $fgsType)")
    BackgroundConnectionModule.emit(EVENT_STOPPED, mapOf("reason" to "timeout"))
    shutdown()
  }

  override fun onDestroy() {
    running = false
    handler.removeCallbacks(tick)
    super.onDestroy()
  }

  private fun shutdown() {
    running = false
    handler.removeCallbacks(tick)
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun promote(): Boolean {
    return try {
      val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING
      } else {
        0
      }
      ServiceCompat.startForeground(this, NOTIFICATION_ID, buildNotification(), type)
      true
    } catch (e: Exception) {
      // Android 12+ refuses when the app isn't in the foreground.
      Log.w(TAG, "Couldn't start foreground service", e)
      false
    }
  }

  private fun buildNotification(): Notification {
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(CHANNEL_ID) == null) {
      val channel = NotificationChannel(CHANNEL_ID, "Background connection", NotificationManager.IMPORTANCE_LOW).apply {
        description = "Shown while Pocket stays connected to chat in the background."
        enableVibration(false)
        enableLights(false)
        setShowBadge(false)
        setSound(null, null)
      }
      manager.createNotificationChannel(channel)
    }

    val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    val openIntent = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, REQUEST_OPEN, it, flags)
    }
    val stopIntent = PendingIntent.getService(
      this,
      REQUEST_STOP,
      Intent(this, BackgroundConnectionService::class.java).setAction(ACTION_STOP),
      flags,
    )

    // No delete intent: dismissing the notification must not stop anything.
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.drawable.peepochat_background_notification)
      .setColor(BRAND_GREEN)
      .setContentTitle(title)
      .setContentText(text)
      .setContentIntent(openIntent)
      .addAction(0, stopLabel, stopIntent)
      .setOngoing(true)
      .setSilent(true)
      .setShowWhen(false)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .build()
  }

  companion object {
    private const val TAG = "PocketBackground"
    private const val CHANNEL_ID = "peepochat_background_connection"
    private const val NOTIFICATION_ID = 41_001
    private const val REQUEST_OPEN = 41_002
    private const val REQUEST_STOP = 41_003
    private const val KILL_DELAY_MS = 600L
    /** The green from Peepochat's icon. */
    private const val BRAND_GREEN = 0xFF6FF6B1.toInt()
    private const val MIN_TICK_INTERVAL_MS = 1_000L
    const val DEFAULT_TICK_INTERVAL_MS = 15_000L

    const val ACTION_START = "lol.rcw.peepochat.backgroundconnection.START"
    const val ACTION_STOP = "lol.rcw.peepochat.backgroundconnection.STOP"
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"
    const val EXTRA_STOP_LABEL = "stopLabel"
    const val EXTRA_TICK_INTERVAL_MS = "tickIntervalMs"

    const val EVENT_TICK = "onTick"
    const val EVENT_STOP_PRESSED = "onStopPressed"
    const val EVENT_TASK_REMOVED = "onTaskRemoved"
    const val EVENT_STOPPED = "onServiceStopped"

    @Volatile
    var running = false
      private set

    // Android crashes the app if a service started with startForegroundService
    // is stopped before it calls startForeground. A stop that arrives while a
    // start is still on its way waits for onStartCommand instead.
    private val startLock = Any()
    private var pendingStarts = 0
    private var stopAfterStart = false

    /** Call right before startForegroundService. */
    fun willStart() {
      synchronized(startLock) {
        pendingStarts += 1
        stopAfterStart = false
      }
    }

    fun startFailed() {
      synchronized(startLock) {
        if (pendingStarts > 0) pendingStarts -= 1
      }
    }

    /** True when a start is pending, so the service stops itself once it arrives. */
    fun deferStop(): Boolean = synchronized(startLock) {
      val pending = pendingStarts > 0
      if (pending) stopAfterStart = true
      pending
    }

    /** Marks one start handled. True when a stop was asked for while starts were pending. */
    private fun takeStart(): Boolean = synchronized(startLock) {
      if (pendingStarts > 0) pendingStarts -= 1
      val stop = stopAfterStart && pendingStarts == 0
      if (stop) stopAfterStart = false
      stop
    }
  }
}

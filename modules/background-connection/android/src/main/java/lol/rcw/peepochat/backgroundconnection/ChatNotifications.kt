package lol.rcw.peepochat.backgroundconnection

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat

/**
 * Ping and go-live notifications. Each one is tagged with its channel so
 * opening that channel in Pocket can clear them all at once. Tapping one
 * opens [url] (a peepochat:// link) in Pocket.
 */
object ChatNotifications {
  private const val TAG = "PocketNotifications"
  private const val PINGS_CHANNEL_ID = "peepochat_pings"
  private const val LIVE_CHANNEL_ID = "peepochat_live"
  private const val TAG_PREFIX = "pocket:"
  /** The green from Peepochat's icon. */
  private const val BRAND_GREEN = 0xFF6FF6B1.toInt()

  fun ensureChannels(context: Context) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(PINGS_CHANNEL_ID) == null) {
      manager.createNotificationChannel(
        NotificationChannel(PINGS_CHANNEL_ID, "Pings", NotificationManager.IMPORTANCE_HIGH).apply {
          description = "When someone mentions you or one of your pings matches."
        },
      )
    }
    if (manager.getNotificationChannel(LIVE_CHANNEL_ID) == null) {
      manager.createNotificationChannel(
        NotificationChannel(LIVE_CHANNEL_ID, "Live notifications", NotificationManager.IMPORTANCE_HIGH).apply {
          description = "When a channel in your list goes live."
        },
      )
    }
  }

  /** Returns false when notifications are off or the permission is missing. */
  fun show(context: Context, kind: String, key: String, channelLogin: String, title: String, body: String, url: String): Boolean {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return false
    ensureChannels(context)

    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
      .setPackage(context.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val contentIntent = PendingIntent.getActivity(
      context,
      key.hashCode(),
      intent,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    val channelId = if (kind == "live") LIVE_CHANNEL_ID else PINGS_CHANNEL_ID
    val notification = NotificationCompat.Builder(context, channelId)
      .setSmallIcon(R.drawable.peepochat_background_notification)
      .setColor(BRAND_GREEN)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setContentIntent(contentIntent)
      .setAutoCancel(true)
      .setCategory(if (kind == "live") NotificationCompat.CATEGORY_SOCIAL else NotificationCompat.CATEGORY_MESSAGE)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setShowWhen(true)
      .build()

    return try {
      manager.notify(TAG_PREFIX + channelLogin, key.hashCode(), notification)
      true
    } catch (e: SecurityException) {
      Log.w(TAG, "No permission to post notifications", e)
      false
    }
  }

  /** Clears every notification for a channel. */
  fun cancelChannel(context: Context, channelLogin: String) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val tag = TAG_PREFIX + channelLogin
    for (active in manager.activeNotifications) {
      if (active.tag == tag) manager.cancel(active.tag, active.id)
    }
  }

  /** Clears every ping and live notification, leaving the background one. */
  fun cancelAll(context: Context) {
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    for (active in manager.activeNotifications) {
      if (active.tag?.startsWith(TAG_PREFIX) == true) manager.cancel(active.tag, active.id)
    }
  }
}

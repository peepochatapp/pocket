package lol.rcw.peepochat.backgroundconnection

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import android.net.Uri
import android.util.Log
import android.util.LruCache
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong

object ChatNotifications {
  private const val TAG = "PocketNotifications"
  private const val PINGS_CHANNEL_ID = "peepochat_pings"
  private const val LIVE_CHANNEL_ID = "peepochat_live"
  private const val TAG_PREFIX = "pocket:"
  private const val BRAND_GREEN = 0xFF6FF6B1.toInt()
  private const val AVATAR_TIMEOUT_MS = 4_000
  private const val AVATAR_MAX_BYTES = 2 * 1024 * 1024
  private const val AVATAR_CACHE_BYTES = 4 * 1024 * 1024

  private val avatarExecutor = Executors.newFixedThreadPool(2)
  private val avatarCache = object : LruCache<String, Bitmap>(AVATAR_CACHE_BYTES) {
    override fun sizeOf(key: String, value: Bitmap) = value.byteCount
  }
  private val cancelGeneration = AtomicLong()
  private val channelCancelGenerations = ConcurrentHashMap<String, Long>()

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

  fun show(
    context: Context,
    kind: String,
    key: String,
    channelLogin: String,
    title: String,
    body: String,
    url: String,
    avatarUrl: String?,
  ): Boolean {
    val manager = NotificationManagerCompat.from(context)
    if (!manager.areNotificationsEnabled()) return false
    ensureChannels(context)

    val appContext = context.applicationContext
    val tag = TAG_PREFIX + channelLogin
    val source = avatarUrl?.takeIf { it.startsWith("https://") }
    val cached = source?.let { avatarCache.get(it) }
    if (source == null || cached != null) {
      return post(appContext, kind, key, tag, title, body, url, cached)
    }

    val generation = cancelGeneration.get()
    val channelGeneration = channelCancelGenerations[tag] ?: 0L
    return try {
      avatarExecutor.execute {
        val avatar = loadAvatar(appContext, source)
        val cancelled = cancelGeneration.get() != generation ||
          (channelCancelGenerations[tag] ?: 0L) != channelGeneration
        if (!cancelled) post(appContext, kind, key, tag, title, body, url, avatar)
      }
      true
    } catch (e: Exception) {
      Log.w(TAG, "Couldn't queue avatar download", e)
      post(appContext, kind, key, tag, title, body, url, null)
    }
  }

  private fun post(
    context: Context,
    kind: String,
    key: String,
    tag: String,
    title: String,
    body: String,
    url: String,
    avatar: Bitmap?,
  ): Boolean {
    val manager = NotificationManagerCompat.from(context)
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
    val notification: Notification = NotificationCompat.Builder(context, channelId)
      .setSmallIcon(R.drawable.peepochat_background_notification)
      .setColor(BRAND_GREEN)
      .setContentTitle(title)
      .setContentText(body)
      .setStyle(NotificationCompat.BigTextStyle().bigText(body))
      .setLargeIcon(avatar)
      .setContentIntent(contentIntent)
      .setAutoCancel(true)
      .setCategory(if (kind == "live") NotificationCompat.CATEGORY_SOCIAL else NotificationCompat.CATEGORY_MESSAGE)
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setShowWhen(true)
      .build()

    return try {
      manager.notify(tag, key.hashCode(), notification)
      true
    } catch (e: SecurityException) {
      Log.w(TAG, "No permission to post notifications", e)
      false
    }
  }

  private fun loadAvatar(context: Context, source: String): Bitmap? {
    avatarCache.get(source)?.let { return it }
    val size = context.resources.getDimensionPixelSize(android.R.dimen.notification_large_icon_width)
      .coerceIn(64, 512)
    val bytes = download(source) ?: return null
    val avatar = try {
      decodeCircle(bytes, size)
    } catch (e: Exception) {
      Log.w(TAG, "Couldn't decode avatar", e)
      null
    } ?: return null
    avatarCache.put(source, avatar)
    return avatar
  }

  private fun download(source: String): ByteArray? {
    var connection: HttpURLConnection? = null
    return try {
      connection = (URL(source).openConnection() as HttpURLConnection).apply {
        connectTimeout = AVATAR_TIMEOUT_MS
        readTimeout = AVATAR_TIMEOUT_MS
        instanceFollowRedirects = true
      }
      if (connection.responseCode !in 200..299) return null
      if (connection.contentLengthLong > AVATAR_MAX_BYTES) return null
      connection.inputStream.use { input ->
        val buffer = ByteArrayOutputStream()
        val chunk = ByteArray(16 * 1024)
        while (true) {
          val read = input.read(chunk)
          if (read < 0) break
          buffer.write(chunk, 0, read)
          if (buffer.size() > AVATAR_MAX_BYTES) return null
        }
        buffer.toByteArray()
      }
    } catch (e: Exception) {
      Log.w(TAG, "Couldn't download avatar", e)
      null
    } finally {
      connection?.disconnect()
    }
  }

  private fun decodeCircle(bytes: ByteArray, size: Int): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    var sample = 1
    while (bounds.outWidth / (sample * 2) >= size && bounds.outHeight / (sample * 2) >= size) sample *= 2
    val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
      ?: return null

    val scale = size.toFloat() / minOf(decoded.width, decoded.height)
    val matrix = Matrix().apply {
      setScale(scale, scale)
      postTranslate((size - decoded.width * scale) / 2f, (size - decoded.height * scale) / 2f)
    }
    val shader = BitmapShader(decoded, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply { setLocalMatrix(matrix) }
    val output = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { this.shader = shader }
    val radius = size / 2f
    Canvas(output).drawCircle(radius, radius, radius, paint)
    decoded.recycle()
    return output
  }

  fun cancelChannel(context: Context, channelLogin: String) {
    val tag = TAG_PREFIX + channelLogin
    channelCancelGenerations.merge(tag, 1L, Long::plus)
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    for (active in manager.activeNotifications) {
      if (active.tag == tag) manager.cancel(active.tag, active.id)
    }
  }

  fun cancelAll(context: Context) {
    cancelGeneration.incrementAndGet()
    val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    for (active in manager.activeNotifications) {
      if (active.tag?.startsWith(TAG_PREFIX) == true) manager.cancel(active.tag, active.id)
    }
  }
}

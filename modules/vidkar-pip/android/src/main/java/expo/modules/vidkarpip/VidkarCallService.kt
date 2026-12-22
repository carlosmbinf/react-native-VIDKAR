package expo.modules.vidkarpip

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat

/**
 * Servicio en primer plano de una llamada de Todus. Solo existe mientras dura la llamada:
 * evita que Android silencie el microfono (y detenga la camara) cuando el usuario sale de la
 * app, y muestra la notificacion obligatoria "Llamada en curso" que devuelve a la app al tocarla.
 */
class VidkarCallService : Service() {
  // Tipo con el que esta en primer plano (null = todavia no).
  private var foregroundType: Int? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopForegroundCompat()
      foregroundType = null
      // Con startId: si ya hay otro arranque en cola (llamada nueva), no se detiene.
      stopSelf(startId)
      return START_NOT_STICKY
    }

    val title = intent?.getStringExtra(EXTRA_TITLE) ?: "Llamada de Todus"
    val text = intent?.getStringExtra(EXTRA_TEXT) ?: "Llamada en curso"
    val video = intent?.getBooleanExtra(EXTRA_VIDEO, false) ?: false

    try {
      ensureChannel()
      val notification = buildNotification(title, text)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        // Cada tipo exige su permiso de ejecucion concedido; si no, startForeground lanza SecurityException.
        var type = 0
        if (granted(android.Manifest.permission.RECORD_AUDIO)) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        if (video && granted(android.Manifest.permission.CAMERA)) type = type or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
        if (type == 0) {
          stopSelf()
          return START_NOT_STICKY
        }
        if (foregroundType == type) {
          // Solo cambia el texto: repetir startForeground desde segundo plano puede lanzar en
          // Android 14+ y mataria el servicio en mitad de la llamada.
          notify(notification)
        } else {
          startForeground(NOTIFICATION_ID, notification, type)
          foregroundType = type
        }
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (_: Exception) {
      // Android 12+ no permite iniciarlo desde segundo plano: la llamada sigue sin servicio.
      stopSelf()
      return START_NOT_STICKY
    }
    return START_NOT_STICKY
  }

  private fun notify(notification: Notification) {
    (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(NOTIFICATION_ID, notification)
  }

  private fun granted(permission: String) =
    ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

  private fun ensureChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return
    val channel = NotificationChannel(CHANNEL_ID, "Llamadas en curso", NotificationManager.IMPORTANCE_LOW).apply {
      description = "Indica que una llamada de Todus sigue activa"
      setShowBadge(false)
    }
    manager.createNotificationChannel(channel)
  }

  private fun buildNotification(title: String, text: String): Notification {
    val launch = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
    }
    val tap = launch?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    val builder =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL_ID)
      else @Suppress("DEPRECATION") Notification.Builder(this)
    builder
      .setSmallIcon(android.R.drawable.stat_sys_phone_call)
      .setContentTitle(title)
      .setContentText(text)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(Notification.CATEGORY_CALL)
      .setContentIntent(tap)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
    }
    return builder.build()
  }

  @Suppress("DEPRECATION")
  private fun stopForegroundCompat() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) stopForeground(STOP_FOREGROUND_REMOVE) else stopForeground(true)
  }

  companion object {
    const val ACTION_STOP = "expo.modules.vidkarpip.STOP_CALL"
    const val EXTRA_TITLE = "title"
    const val EXTRA_TEXT = "text"
    const val EXTRA_VIDEO = "video"
    private const val CHANNEL_ID = "vidkar_call"
    private const val NOTIFICATION_ID = 7421
  }
}

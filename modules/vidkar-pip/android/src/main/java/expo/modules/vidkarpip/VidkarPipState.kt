package expo.modules.vidkarpip

import android.app.Activity
import android.app.Application
import android.app.PictureInPictureParams
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.util.Rational
import com.facebook.react.ReactActivity
import com.facebook.react.ReactApplication
import com.facebook.react.common.LifecycleState

object VidkarPipState {
  @Volatile
  private var playerActive: Boolean = false

  @Volatile
  private var inPictureInPicture: Boolean = false

  @Volatile
  private var aspectWidth: Int = 16

  @Volatile
  private var aspectHeight: Int = 9

  fun setPlayerActive(active: Boolean) {
    playerActive = active
  }

  fun isPlayerActive(): Boolean = playerActive

  // La usa el modulo para avisar a JS: (en PiP, la app ya no se ve).
  @Volatile
  var onPictureInPictureChange: ((Boolean, Boolean) -> Unit)? = null

  fun setInPictureInPicture(active: Boolean) {
    val changed = inPictureInPicture != active
    inPictureInPicture = active
    if (changed) onPictureInPictureChange?.invoke(active, false)
    if (active) current?.let { keepReactRunning(it) }
  }

  fun isInPictureInPicture(): Boolean = inPictureInPicture

  // Android exige una proporcion entre 1:2.39 y 2.39:1; fuera de rango se vuelve a 16:9.
  fun setAspect(width: Int, height: Int) {
    val ratio = if (height > 0) width.toDouble() / height else 0.0
    if (width > 0 && height > 0 && ratio in 0.42..2.39) {
      aspectWidth = width
      aspectHeight = height
    } else {
      aspectWidth = 16
      aspectHeight = 9
    }
  }

  fun aspectWidth(): Int = aspectWidth

  fun aspectHeight(): Int = aspectHeight

  // ---- ciclo de vida -----------------------------------------------------------------
  //
  // En PiP la actividad esta "en pausa" aunque su ventana se vea: React Native detiene entonces
  // el dibujo y los temporizadores, y la ventana se quedaba congelada (con la pantalla anterior,
  // sin contador y sin cerrarse al colgar). Mientras dura el PiP se mantiene React en marcha.

  private var current: Activity? = null
  private var registered = false

  private val callbacks = object : Application.ActivityLifecycleCallbacks {
    override fun onActivityStarted(activity: Activity) {
      if (activity !is ReactActivity) return
      current = activity
      if (isInPip(activity)) keepReactRunning(activity) // pantalla encendida de nuevo
    }

    override fun onActivityResumed(activity: Activity) {
      if (activity !is ReactActivity) return
      current = activity
      applyParams(activity)
    }

    override fun onActivityPaused(activity: Activity) {
      if (activity is ReactActivity && isInPip(activity)) keepReactRunning(activity)
    }

    override fun onActivityStopped(activity: Activity) {
      if (activity !is ReactActivity) return
      // Ventana PiP cerrada o pantalla apagada: ahora si es segundo plano.
      val host = reactHost(activity)
      if (host != null && host.lifecycleState == LifecycleState.RESUMED) host.onHostPause(activity)
      onPictureInPictureChange?.invoke(isInPip(activity), true)
    }

    override fun onActivityDestroyed(activity: Activity) {
      if (current === activity) current = null
    }

    override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {}

    override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
  }

  @Synchronized
  fun register(application: Application) {
    if (registered) return
    registered = true
    application.registerActivityLifecycleCallbacks(callbacks)
  }

  fun activity(): Activity? = current

  private fun isInPip(activity: Activity) =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && activity.isInPictureInPictureMode

  private fun reactHost(activity: Activity) = (activity.application as? ReactApplication)?.reactHost

  private fun keepReactRunning(activity: Activity) {
    // En el siguiente turno: la pausa de la actividad puede llegar justo despues.
    activity.window.decorView.post {
      if (isInPip(activity) && !activity.isFinishing) reactHost(activity)?.onHostResume(activity)
    }
  }

  /** Android 12+: el propio sistema abre el PiP al salir de la app (gesto o boton de inicio). */
  fun applyParams(activity: Activity) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    try {
      activity.setPictureInPictureParams(
        PictureInPictureParams.Builder()
          .setAspectRatio(Rational(aspectWidth, aspectHeight))
          .setAutoEnterEnabled(playerActive)
          .build()
      )
    } catch (e: Exception) {
      Log.w("VidkarPip", "parametros de PiP no aplicados", e)
    }
  }
}

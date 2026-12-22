package expo.modules.vidkarpip

import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.util.Log
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class VidkarPipModule : Module() {
  private fun status() = mapOf(
    "supported" to true,
    "playerActive" to VidkarPipState.isPlayerActive(),
    "inPictureInPicture" to VidkarPipState.isInPictureInPicture()
  )

  private val listener: (Boolean, Boolean) -> Unit = { active, hidden ->
    sendEvent("onPipChange", mapOf("active" to active, "hidden" to hidden))
  }

  // React Native detiene los temporizadores de JS cuando la app no se ve: la llamada se quedaba
  // sin contestar al otro telefono hasta volver. Una tarea "headless" abierta los mantiene.
  private var callTask: Int? = null

  private fun keepJsRunning(keep: Boolean) {
    val context = appContext.reactContext as? ReactContext ?: return
    UiThreadUtil.runOnUiThread {
      try {
        val tasks = HeadlessJsTaskContext.getInstance(context)
        val running = callTask?.takeIf { tasks.isTaskRunning(it) }
        if (keep && running == null) {
          callTask = tasks.startTask(HeadlessJsTaskConfig("VidkarCall", Arguments.createMap(), 0, true))
        } else if (!keep) {
          running?.let { tasks.finishTask(it) }
          callTask = null
        }
      } catch (e: Exception) {
        Log.w("VidkarPip", "tarea de llamada no disponible", e)
      }
    }
  }

  private fun activity() = VidkarPipState.activity() ?: appContext.currentActivity

  override fun definition() = ModuleDefinition {
    Name("VidkarPip")

    Events("onPipChange")

    OnCreate {
      (appContext.reactContext?.applicationContext as? Application)?.let { VidkarPipState.register(it) }
      VidkarPipState.onPictureInPictureChange = listener
    }

    OnDestroy {
      if (VidkarPipState.onPictureInPictureChange === listener) VidkarPipState.onPictureInPictureChange = null
    }

    // `width`/`height`: proporcion de la ventana PiP (videollamada vertical 9:16, reproductor 16:9).
    AsyncFunction("setPlayerActive") { active: Boolean, width: Int?, height: Int? ->
      VidkarPipState.setPlayerActive(active)
      if (active && width != null && height != null) VidkarPipState.setAspect(width, height)
      else if (!active) VidkarPipState.setAspect(16, 9)
      activity()?.let { it.runOnUiThread { VidkarPipState.applyParams(it) } }
      status()
    }

    // Al terminar la llamada la ventana flotante se cierra; la app queda en segundo plano.
    AsyncFunction("closePip") {
      val current = activity()
      if (current == null || !VidkarPipState.isInPictureInPicture()) return@AsyncFunction false
      current.runOnUiThread { if (VidkarPipState.isInPictureInPicture()) current.moveTaskToBack(false) }
      true
    }

    AsyncFunction("getStatus") { status() }

    // Servicio en primer plano de una llamada (microfono/camara activos fuera de la app).
    AsyncFunction("startCallService") { title: String, text: String, video: Boolean ->
      val context: Context = appContext.reactContext ?: return@AsyncFunction false
      // Sin microfono el servicio no puede pasar a primer plano y Android cerraria la app.
      if (ContextCompat.checkSelfPermission(context, android.Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
        return@AsyncFunction false
      }
      val intent = Intent(context, VidkarCallService::class.java)
        .putExtra(VidkarCallService.EXTRA_TITLE, title)
        .putExtra(VidkarCallService.EXTRA_TEXT, text)
        .putExtra(VidkarCallService.EXTRA_VIDEO, video)
      try {
        ContextCompat.startForegroundService(context, intent)
        keepJsRunning(true)
        true
      } catch (_: Exception) {
        false
      }
    }

    AsyncFunction("stopCallService") {
      keepJsRunning(false)
      val context: Context = appContext.reactContext ?: return@AsyncFunction false
      val intent = Intent(context, VidkarCallService::class.java)
      try {
        // Como orden en cola, no `stopService`: si la llamada acaba antes de que el servicio
        // llame a startForeground, pararlo en seco cierra la app.
        context.startService(intent.setAction(VidkarCallService.ACTION_STOP))
        true
      } catch (_: Exception) {
        try {
          context.stopService(intent)
        } catch (_: Exception) {
          false
        }
      }
    }
  }
}

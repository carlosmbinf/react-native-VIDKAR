package expo.modules.vidkarpip

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class VidkarPipModule : Module() {
  private fun status() = mapOf(
    "supported" to true,
    "playerActive" to VidkarPipState.isPlayerActive(),
    "inPictureInPicture" to VidkarPipState.isInPictureInPicture()
  )

  override fun definition() = ModuleDefinition {
    Name("VidkarPip")

    Events("onPipChange")

    OnCreate {
      VidkarPipState.onPictureInPictureChange = { active ->
        sendEvent("onPipChange", mapOf("active" to active))
      }
    }

    OnDestroy {
      VidkarPipState.onPictureInPictureChange = null
    }

    // `width`/`height`: proporcion de la ventana PiP (videollamada vertical 9:16, reproductor 16:9).
    AsyncFunction("setPlayerActive") { active: Boolean, width: Int?, height: Int? ->
      VidkarPipState.setPlayerActive(active)
      if (active && width != null && height != null) VidkarPipState.setAspect(width, height)
      else if (!active) VidkarPipState.setAspect(16, 9)
      status()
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
        true
      } catch (_: Exception) {
        false
      }
    }

    AsyncFunction("stopCallService") {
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

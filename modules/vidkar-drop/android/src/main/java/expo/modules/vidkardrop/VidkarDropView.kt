package expo.modules.vidkardrop

import android.content.ClipData
import android.content.ContentResolver
import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.view.DragEvent
import android.webkit.MimeTypeMap
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File
import java.util.UUID
import kotlin.concurrent.thread

class VidkarDropView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onDragStateChange by EventDispatcher<Map<String, Any?>>()
  private val onFilesDropped by EventDispatcher<Map<String, Any?>>()
  private val onDropError by EventDispatcher<Map<String, Any?>>()

  var dropEnabled: Boolean = true

  init {
    setOnDragListener { _, event -> handle(event) }
  }

  // A los hijos los mide y coloca React Native (Yoga). ExpoView es un LinearLayout: si hace su
  // propio layout los pone en fila y el chat queda fuera de pantalla (solo se veia el fondo).
  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(MeasureSpec.getSize(widthMeasureSpec), MeasureSpec.getSize(heightMeasureSpec))
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) = Unit

  private fun handle(event: DragEvent): Boolean {
    when (event.action) {
      // Solo se acepta si hay archivos (no texto suelto) y la zona esta activa.
      DragEvent.ACTION_DRAG_STARTED -> return dropEnabled && event.clipDescription != null
      DragEvent.ACTION_DRAG_ENTERED -> {
        onDragStateChange(mapOf("active" to true))
        return true
      }
      DragEvent.ACTION_DRAG_EXITED, DragEvent.ACTION_DRAG_ENDED -> {
        onDragStateChange(mapOf("active" to false))
        return true
      }
      DragEvent.ACTION_DRAG_LOCATION -> return true
      DragEvent.ACTION_DROP -> {
        onDragStateChange(mapOf("active" to false))
        return receive(event)
      }
    }
    return false
  }

  private fun receive(event: DragEvent): Boolean {
    val clip: ClipData = event.clipData ?: return false
    val uris = (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }
      // Solo content://: un file:// soltado por otra app podria apuntar a datos privados propios.
      .filter { it.scheme == ContentResolver.SCHEME_CONTENT }
      .take(10)
    if (uris.isEmpty()) {
      onDropError(mapOf("message" to "No hay archivos para enviar"))
      return false
    }
    // Permiso de lectura de los URI de la otra app mientras se copian.
    val permissions = appContext.currentActivity?.requestDragAndDropPermissions(event)
    val appCtx = context.applicationContext
    thread(name = "vidkar-drop") {
      val files = ArrayList<Map<String, Any?>>()
      val root = File(appCtx.cacheDir, "vidkar-drops/${UUID.randomUUID()}").apply { mkdirs() }
      uris.forEachIndexed { index, uri ->
        runCatching { copy(appCtx, uri, root, index) }.getOrNull()?.let { files.add(it) }
      }
      runCatching { permissions?.release() }
      post {
        if (files.isEmpty()) {
          onDropError(mapOf("message" to "No se pudo leer el archivo soltado"))
        } else {
          onFilesDropped(mapOf("files" to files))
        }
      }
    }
    return true
  }

  private fun copy(ctx: Context, uri: Uri, root: File, index: Int): Map<String, Any?> {
    val resolver = ctx.contentResolver
    var name: String? = null
    resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
      if (c.moveToFirst()) name = c.getString(0)
    }
    val mime = resolver.getType(uri)
    var safe = (name ?: uri.lastPathSegment ?: "archivo_${index + 1}")
      .replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_")
      .take(100)
    if (!safe.contains('.')) {
      val ext = mime?.let { MimeTypeMap.getSingleton().getExtensionFromMimeType(it) }
      if (ext != null) safe = "$safe.$ext"
    }
    val target = File(root, "$index-$safe")
    resolver.openInputStream(uri)?.use { input ->
      target.outputStream().use { output -> input.copyTo(output) }
    } ?: throw IllegalStateException("sin flujo de lectura")
    return mapOf(
      "uri" to Uri.fromFile(target).toString(),
      "name" to safe,
      "mimeType" to (mime ?: "application/octet-stream"),
      "size" to target.length(),
    )
  }
}

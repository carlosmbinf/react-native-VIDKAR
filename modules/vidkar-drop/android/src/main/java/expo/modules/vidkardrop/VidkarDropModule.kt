package expo.modules.vidkardrop

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Zona para soltar archivos de otras apps (Galeria, Archivos...) dentro de VIDKAR.
class VidkarDropModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VidkarDrop")

    View(VidkarDropView::class) {
      Events("onDragStateChange", "onFilesDropped", "onDropError")

      Prop("enabled") { view: VidkarDropView, enabled: Boolean? ->
        view.dropEnabled = enabled ?: true
      }
    }
  }
}

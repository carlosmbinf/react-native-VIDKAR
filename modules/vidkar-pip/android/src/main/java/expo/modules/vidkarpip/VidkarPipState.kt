package expo.modules.vidkarpip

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

  fun setInPictureInPicture(active: Boolean) {
    inPictureInPicture = active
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
}

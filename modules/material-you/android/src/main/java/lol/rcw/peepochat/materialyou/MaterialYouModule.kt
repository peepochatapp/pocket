package lol.rcw.peepochat.materialyou

import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class MaterialYouModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MaterialYou")

    /**
     * The system's dynamic tonal palettes (Android 12+), keyed by palette then shade,
     * as #RRGGBB. Shades run 0 (white) to 1000 (black). Null on older versions.
     */
    Function("getPalette") {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return@Function null
      val context = appContext.reactContext ?: return@Function null
      PALETTES.mapValues { (_, ids) ->
        SHADES.zip(ids).associate { (shade, id) ->
          shade.toString() to String.format("#%06X", context.getColor(id) and 0xFFFFFF)
        }
      }
    }
  }

  private companion object {
    val SHADES = listOf(0, 10, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000)

    val PALETTES = mapOf(
      "accent1" to listOf(
        android.R.color.system_accent1_0, android.R.color.system_accent1_10,
        android.R.color.system_accent1_50, android.R.color.system_accent1_100,
        android.R.color.system_accent1_200, android.R.color.system_accent1_300,
        android.R.color.system_accent1_400, android.R.color.system_accent1_500,
        android.R.color.system_accent1_600, android.R.color.system_accent1_700,
        android.R.color.system_accent1_800, android.R.color.system_accent1_900,
        android.R.color.system_accent1_1000,
      ),
      "neutral1" to listOf(
        android.R.color.system_neutral1_0, android.R.color.system_neutral1_10,
        android.R.color.system_neutral1_50, android.R.color.system_neutral1_100,
        android.R.color.system_neutral1_200, android.R.color.system_neutral1_300,
        android.R.color.system_neutral1_400, android.R.color.system_neutral1_500,
        android.R.color.system_neutral1_600, android.R.color.system_neutral1_700,
        android.R.color.system_neutral1_800, android.R.color.system_neutral1_900,
        android.R.color.system_neutral1_1000,
      ),
      "neutral2" to listOf(
        android.R.color.system_neutral2_0, android.R.color.system_neutral2_10,
        android.R.color.system_neutral2_50, android.R.color.system_neutral2_100,
        android.R.color.system_neutral2_200, android.R.color.system_neutral2_300,
        android.R.color.system_neutral2_400, android.R.color.system_neutral2_500,
        android.R.color.system_neutral2_600, android.R.color.system_neutral2_700,
        android.R.color.system_neutral2_800, android.R.color.system_neutral2_900,
        android.R.color.system_neutral2_1000,
      ),
    )
  }
}

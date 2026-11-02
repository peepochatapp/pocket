package lol.rcw.peepochat.systemfonts

import android.graphics.Typeface
import android.util.Log
import android.util.Xml
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.xmlpull.v1.XmlPullParser
import java.io.File

class SystemFontsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("SystemFonts")

    /** Font families the system registers by name, sorted. React Native can use them as `fontFamily`. */
    Function("getFontFamilies") { SystemFontFamilies.names }
  }
}

internal object SystemFontFamilies {
  // fonts.xml is the main config. Android 15 moved some families to font_fallback.xml,
  // and OEMs add their own named families (e.g. google-sans) in fonts_customization.xml.
  private val CONFIG_FILES = listOf(
    "/system/etc/fonts.xml",
    "/system/etc/font_fallback.xml",
    "/product/etc/fonts_customization.xml",
  )

  val names: List<String> by lazy { load() }

  private fun load(): List<String> {
    val found = linkedSetOf<String>()
    for (path in CONFIG_FILES) {
      val file = File(path)
      if (!file.canRead()) continue
      try {
        file.inputStream().use { input ->
          val parser = Xml.newPullParser()
          parser.setInput(input, null)
          while (parser.next() != XmlPullParser.END_DOCUMENT) {
            if (parser.eventType != XmlPullParser.START_TAG || parser.name != "family") continue
            // Unnamed families are per-language fallbacks, not something you can pick.
            parser.getAttributeValue(null, "name")?.trim()?.takeIf { it.isNotEmpty() }?.let(found::add)
          }
        }
      } catch (e: Exception) {
        Log.w("PocketFonts", "Couldn't read $path", e)
      }
    }

    // Unknown names resolve to the default typeface, so this drops anything the
    // system didn't register, along with the default family itself.
    val default = Typeface.create(null as String?, Typeface.NORMAL)
    return found
      .filter { Typeface.create(it, Typeface.NORMAL).let { face -> face != default && face != Typeface.DEFAULT } }
      .sortedBy { it.lowercase() }
  }
}

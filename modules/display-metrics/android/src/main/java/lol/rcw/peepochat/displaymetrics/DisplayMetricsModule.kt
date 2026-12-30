package lol.rcw.peepochat.displaymetrics

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class DisplayMetricsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DisplayMetrics")

    Function("sync") { DisplayMetricsSync.applyCurrent() }
  }
}

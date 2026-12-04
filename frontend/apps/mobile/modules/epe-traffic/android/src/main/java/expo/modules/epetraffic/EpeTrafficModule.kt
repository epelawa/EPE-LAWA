package expo.modules.epetraffic

import android.net.TrafficStats
import android.os.Process
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Exposes this app's own network counters (no permission needed: an app may
 * always read its own UID's TrafficStats). Returns -1 when unsupported.
 */
class EpeTrafficModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("EpeTraffic")

    Function("totalBytes") {
      val uid = Process.myUid()
      val received = TrafficStats.getUidRxBytes(uid)
      val sent = TrafficStats.getUidTxBytes(uid)
      if (received < 0L || sent < 0L) -1.0 else (received + sent).toDouble()
    }
  }
}

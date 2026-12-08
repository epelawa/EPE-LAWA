package expo.modules.epetraffic

import android.content.pm.PackageManager
import android.content.pm.Signature
import android.net.TrafficStats
import android.os.Build
import android.os.Process
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.MessageDigest

/**
 * Exposes this app's own network counters (no permission needed: an app may
 * always read its own UID's TrafficStats). Returns -1 when unsupported.
 *
 * Also reports the SHA-1 fingerprint of the certificate this installed copy
 * was signed with (an app may always read its own signature). Google sign-in
 * only works when exactly this fingerprint is registered for the package, so
 * the app can show it instead of anyone guessing which key signed the build.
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

    Function("signingSha1") {
      signingSha1() ?: ""
    }
  }

  @Suppress("DEPRECATION")
  private fun signingSha1(): String? {
    val context = appContext.reactContext ?: return null
    return try {
      val manager = context.packageManager
      val name = context.packageName
      val signatures: Array<Signature>? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        manager.getPackageInfo(name, PackageManager.GET_SIGNING_CERTIFICATES).signingInfo?.apkContentsSigners
      } else {
        manager.getPackageInfo(name, PackageManager.GET_SIGNATURES).signatures
      }
      val first = signatures?.firstOrNull() ?: return null
      MessageDigest.getInstance("SHA-1").digest(first.toByteArray()).joinToString(":") { "%02X".format(it.toInt() and 0xff) }
    } catch (error: Exception) {
      null
    }
  }
}

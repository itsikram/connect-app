package com.connect.app.nearby

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import java.net.Inet4Address
import java.net.NetworkInterface

/** One local IPv4 address another phone on the same Wi-Fi or hotspot can reach. */
data class LocalAddress(val ip: String, val prefix: Int, val iface: String, val hotspot: Boolean, val broadcast: String?)

data class NetworkState(
  /** wifi, hotspot, ethernet, cellular or none */
  val type: String,
  val ssid: String?,
  val addresses: List<LocalAddress>,
  val wifiEnabled: Boolean,
  val hotspotOn: Boolean,
  val internet: Boolean,
)

object NetworkInfo {
  // Mobile data, VPN and other links no nearby phone can reach.
  private val SKIP = Regex("^(rmnet|r_rmnet|v4-|ccmni|ccemni|pdp|ppp|tun|ipsec|dummy|clat|lo|ifb|sit|gre|ip6|wwan|seth|usb_rmnet|qmi)")
  // Interfaces Android uses for a hotspot (Wi-Fi, USB or Bluetooth tethering).
  private val HOTSPOT = Regex("^(ap\\d|swlan|softap|wlan1|wigig|rndis|bt-pan|usb\\d|ncm)")

  fun addresses(): List<LocalAddress> {
    val out = mutableListOf<LocalAddress>()
    try {
      val interfaces = NetworkInterface.getNetworkInterfaces() ?: return out
      for (nif in interfaces) {
        try {
          if (!nif.isUp || nif.isLoopback) continue
          val name = nif.name ?: continue
          if (SKIP.containsMatchIn(name)) continue
          for (address in nif.interfaceAddresses) {
            val inet = address.address as? Inet4Address ?: continue
            if (!inet.isSiteLocalAddress) continue
            val ip = inet.hostAddress ?: continue
            val prefix = address.networkPrefixLength.toInt().takeIf { it in 8..30 } ?: 24
            out.add(LocalAddress(ip, prefix, name, HOTSPOT.containsMatchIn(name), address.broadcast?.hostAddress))
          }
        } catch (_: Exception) {}
      }
    } catch (_: Exception) {}
    // Wi-Fi first, then hotspot, then the rest.
    return out.sortedBy { if (it.iface.startsWith("wlan0")) 0 else if (it.hotspot) 1 else 2 }
  }

  fun state(context: Context): NetworkState {
    val addresses = addresses()
    val cm = context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
    val caps = try { cm?.getNetworkCapabilities(cm.activeNetwork) } catch (_: Exception) { null }
    val onWifi = caps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
    val onEthernet = caps?.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) == true
    val onCellular = caps?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true
    val internet = caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
    val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
    val wifiEnabled = try { wifi?.isWifiEnabled == true } catch (_: Exception) { false }
    val hotspotOn = addresses.any { it.hotspot }
    val wlan = addresses.any { !it.hotspot && it.iface.startsWith("wlan") }
    val type = when {
      onWifi || wlan -> "wifi"
      hotspotOn -> "hotspot"
      onEthernet || addresses.any { it.iface.startsWith("eth") } -> "ethernet"
      onCellular -> "cellular"
      else -> "none"
    }
    return NetworkState(type, if (type == "wifi") ssid(wifi) else null, addresses, wifiEnabled, hotspotOn, internet)
  }

  /** The Wi-Fi's name, when Android lets the app see it (location permission). */
  @Suppress("DEPRECATION")
  private fun ssid(wifi: WifiManager?): String? = try {
    val raw = wifi?.connectionInfo?.ssid
    raw?.trim('"')?.takeIf { it.isNotBlank() && it != "<unknown ssid>" && it != "0x" }
  } catch (_: Exception) {
    null
  }
}

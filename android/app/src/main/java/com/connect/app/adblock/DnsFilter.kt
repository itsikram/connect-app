package com.connect.app.adblock

internal enum class Verdict { ALLOW, PHONE_AD, OTHER_AD }

/** Decides which names get no answer. Replaced whole when anything changes. */
internal class DnsFilter(
  private val phoneAds: List<DomainSet>,
  private val otherAds: List<DomainSet>,
  allowed: Collection<String>,
) {
  private val allowed = DomainSet.of(allowed)

  val size: Int get() = (phoneAds + otherAds).sumOf { it.size }

  fun check(name: String): Verdict {
    val verdict = when {
      phoneAds.any { it.matches(name) } -> Verdict.PHONE_AD
      otherAds.any { it.matches(name) } -> Verdict.OTHER_AD
      else -> return Verdict.ALLOW
    }
    return if (allowed.matches(name) || isPhoneService(name)) Verdict.ALLOW else verdict
  }

  companion object {
    /**
     * The public lists are about tracking, and also hold the makers' servers
     * for system updates, push messages, the clock, Find device, cloud photos
     * and weather. People want the ads gone, not those, so they keep working.
     */
    fun isPhoneService(name: String): Boolean {
      if (MAKER_DOMAINS.none { name.endsWith(it) && (name.length == it.length || name[name.length - it.length - 1] == '.') }) {
        return false
      }
      val words = name.split('.', '-')
      return words.any { it in SERVICE_WORDS } && words.none { it in AD_WORDS }
    }

    private val MAKER_DOMAINS = listOf(
      "xiaomi.com", "xiaomi.net", "miui.com", "mi.com",
      "samsung.com", "samsungdm.com", "samsungcloud.com", "samsungosp.com", "samsungiotcloud.com",
      "allawnos.com", "coloros.com", "heytapmobi.com", "heytapmobile.com", "heytapdl.com",
      "vivo.com", "vivo.com.cn", "vivoglobal.com",
      "hicloud.com", "dbankcloud.com", "dbankcloud.cn", "dbankcloud.eu", "dbankcloud.asia", "dbankcloud.ru",
      "dbankedge.cn", "hihonorcloud.com", "hihonor.com", "huawei.com",
      "shalltry.com", "transsion.com", "transsion-os.com",
    )

    private val SERVICE_WORDS = setOf(
      // System and app updates
      "ota", "cota", "icota", "sau", "ifsau", "sysupgrade", "exappupgrade", "upgrade", "update",
      // Push messages, and how Huawei and Honor phones find their servers
      "push", "xmpush", "grs",
      "timesync", "weather", "micloud", "ocloud", "findapi",
    )

    private val AD_WORDS = setOf("ad", "ads", "adx", "adv", "adlog", "adreq", "adsdk", "union", "ssp")
  }
}

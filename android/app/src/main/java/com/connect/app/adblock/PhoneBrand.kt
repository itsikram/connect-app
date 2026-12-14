package com.connect.app.adblock

/**
 * Who made the phone, which decides whose own ads are blocked.
 *
 * [domains] are names seen serving ads or ad statistics in the maker's own
 * apps. They work before the first download of [remoteList], and are all there
 * is for makers nobody keeps a public list for.
 */
internal enum class PhoneBrand(
  val id: String,
  private val names: List<String>,
  /** Public list for this maker (see [BlockLists]), if there is one. */
  val remoteList: String?,
  val domains: List<String>,
) {
  XIAOMI(
    "xiaomi", listOf("xiaomi", "redmi", "poco", "blackshark"), "native.xiaomi",
    listOf(
      "ad.mi.com", "ads.mi.com", "a.union.mi.com", "adx.tv.mi.com",
      "ad.miui.com", "adv.sec.miui.com", "adv.sec.intl.miui.com",
      "ad.xiaomi.com", "ad.intl.xiaomi.com", "ad.india.xiaomi.com", "ad.eu.xiaomi.com", "ad.rus.xiaomi.com",
      "api.ads.xiaomi.com", "a.union.xiaomi.com", "ssp.xiaomi.com", "mistat.xiaomi.com",
      "sdkconfig.xiaomi.com", "sdkconfig.intl.xiaomi.com", "sdkconfig.india.xiaomi.com",
      "sdkconfig.eu.xiaomi.com", "sdkconfig.rus.xiaomi.com",
    ),
  ),
  SAMSUNG(
    "samsung", listOf("samsung"), "native.samsung",
    listOf(
      "samsungads.com", "samsungacr.com", "samsungtvads.com", "samsungrm.com",
      "sspapi-prd.samsungrs.com", "nmetrics.samsungmobile.com", "smetrics.samsung.com",
    ),
  ),
  REALME("realme", listOf("realme"), OPPO_LIST, OPPO_DOMAINS),
  ONEPLUS("oneplus", listOf("oneplus"), OPPO_LIST, OPPO_DOMAINS),
  OPPO("oppo", listOf("oppo"), OPPO_LIST, OPPO_DOMAINS),
  VIVO(
    "vivo", listOf("vivo", "iqoo"), "native.vivo",
    listOf(
      "adlog.vivo.com", "ads-api.vivo.com", "adlog.vivo.com.cn", "adsdk.vivo.com.cn",
      "alliance-adreq-asia.vivoglobal.com", "alliance-adreq-in.vivoglobal.com",
      "asia-ad-mkt-vivofs.vivoglobal.com", "in-ad-mkt-vivofs.vivoglobal.com",
      "asia-adlog.vivoglobal.com", "in-adlog.vivoglobal.com",
      "asia-adsjssdk.vivoglobal.com", "in-adsjssdk.vivoglobal.com",
      "ex-adreq-asia.vivoglobal.com", "ex-adreq-in.vivoglobal.com", "in-adreq.vivoglobal.com",
    ),
  ),
  HONOR("honor", listOf("honor", "hihonor"), HUAWEI_LIST, HUAWEI_DOMAINS),
  HUAWEI("huawei", listOf("huawei"), HUAWEI_LIST, HUAWEI_DOMAINS),
  TRANSSION(
    "transsion", listOf("infinix", "tecno", "itel", "transsion"), null,
    listOf(
      "adaggreg-ali.shalltry.com", "newsaggreg.shalltry.com", "feeds.shalltry.com",
      "aireport.shalltry.com", "af.shalltry.com", "ahagamecenter.com", "eagllwin.com",
    ),
  ),

  /** Any other maker: the lock-screen ads many of them share. */
  OTHER("other", emptyList(), null, emptyList());

  companion object {
    /** From Build.BRAND and Build.MANUFACTURER; the brand says more (POCO, realme). */
    fun detect(brand: String?, manufacturer: String?): PhoneBrand {
      for (name in listOf(brand, manufacturer)) {
        val words = name.orEmpty().lowercase().split(' ', '-', '_')
        entries.firstOrNull { entry -> entry.names.any { it in words } }?.let { return it }
      }
      return OTHER
    }

    /** "Xiaomi", "POCO", "Infinix"...: the brand as people know it. */
    fun label(brand: String?, manufacturer: String?): String {
      val name = listOf(brand, manufacturer)
        .firstOrNull { !it.isNullOrBlank() && !it.equals("unknown", true) && !it.equals("generic", true) }
        ?.trim() ?: return "this phone"
      return LABELS.firstOrNull { it.equals(name, ignoreCase = true) }
        ?: name.replaceFirstChar { it.uppercaseChar() }
    }

    private val LABELS = listOf(
      "Xiaomi", "Redmi", "POCO", "Samsung", "realme", "OnePlus", "OPPO", "vivo", "iQOO",
      "HONOR", "HUAWEI", "Infinix", "TECNO", "itel", "Nokia", "HMD",
    )
  }
}

/** Glance: the ad-filled lock screen on Xiaomi, realme, vivo, Motorola and others. */
internal val LOCK_SCREEN_AD_DOMAINS = listOf("glanceapis.com")

/** The big ad networks' servers: all there is until the full list is downloaded. */
internal val AD_NETWORK_DOMAINS = listOf(
  "googleads.g.doubleclick.net", "googleads4.g.doubleclick.net", "securepubads.g.doubleclick.net",
  "pubads.g.doubleclick.net", "static.doubleclick.net", "googlesyndication.com",
  "an.facebook.com", "applovin.com", "applvn.com", "unityads.unity3d.com", "adcolony.com",
  "live.chartboost.com", "da.chartboost.com", "vungle.com", "ads.inmobi.com", "config.inmobi.com",
  "supersonicads.com", "startappservice.com", "pangle.io", "rayjump.com", "smaato.net", "mopub.com",
  "pubmatic.com", "adnxs.com", "criteo.com", "taboola.com", "outbrain.com",
  "mgid.com", "moatads.com", "popads.net", "propellerads.com", "adsterra.com",
)

private const val OPPO_LIST = "native.oppo-realme"
private val OPPO_DOMAINS = listOf(
  "ads.heytapmobi.com", "ads.heytapmobile.com", "push-ads-cn.heytapmobi.com", "adsfs-sdkconfig.heytapimage.com",
  "ad-growth-in.heytapmobile.com", "ad-growth-sg.heytapmobile.com", "ad-growth-ru.heytapmobile.com",
  "adx-ads-fr.heytapmobile.com", "adx-ads-ru.heytapmobile.com",
  "adx-op-fr.heytapmobile.com", "adx-op-in.heytapmobile.com", "adx-op-sg.heytapmobile.com",
  "adx-u-fr.heytapmobile.com", "adx-u-in.heytapmobile.com", "adx-u-sg.heytapmobile.com",
  "adx-union-sg.heytapmobile.com", "adx-union-us.heytapmobile.com",
  "ads-bdapi-my.heytapmobile.com", "ads-bdapi-ph.heytapmobile.com",
  "ads-bdapi-th.heytapmobile.com", "ads-bdapi-vn.heytapmobile.com", "ads-cps-in.heytapmobile.com",
)

private const val HUAWEI_LIST = "native.huawei"
private val HUAWEI_DOMAINS = listOf(
  "ads.cloud.huawei.com", "ads-drru.cloud.huawei.ru",
  "adx-dra.op.hicloud.com", "adx-dre.op.hicloud.com", "adx-drru.op.hicloud.com",
  "adx-dra.op.dbankcloud.com", "adx-drcn.op.dbankcloud.cn", "adx-dre.op.dbankcloud.com", "adx-drru.op.dbankcloud.com",
  "events-dra.op.hicloud.com", "events-dre.op.hicloud.com",
  "ads-dra.platform.hihonorcloud.com", "ads-drcn.platform.hihonorcloud.com",
  "ads-dre.platform.hihonorcloud.com", "ads-drru.platform.hihonorcloud.com",
)

package com.connect.app.adblock

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.VpnService
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.system.StructPollfd
import android.util.Log
import com.connect.app.R
import java.io.FileDescriptor
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.net.InetAddress
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/**
 * Blocks ads in the whole phone, the maker's own apps included.
 *
 * Android only lets an app see other apps' traffic through a VPN. This one
 * stays on the phone and takes nothing but DNS lookups: names of ad servers
 * get no address, every other name is asked at the network's own DNS server,
 * and the traffic itself never passes through here.
 *
 * Connect itself is left out, so calls and messages are not touched.
 */
class AdBlockVpnService : VpnService() {
  private val main = Handler(Looper.getMainLooper())
  private var tunnel: Tunnel? = null

  @Volatile private var filter: DnsFilter? = null
  @Volatile private var dnsServers: List<InetAddress> = emptyList()
  private var networkCallback: ConnectivityManager.NetworkCallback? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP || !AdBlock.isEnabled(this)) {
      // A service started for the foreground has to show itself even to leave.
      if (intent?.action != ACTION_STOP) enterForeground()
      turnOff()
      return START_NOT_STICKY
    }
    enterForeground()
    if (tunnel == null) {
      AdBlock.setStatus(AdBlock.Status.STARTING)
      AdBlock.keepWatch(this, true)
      watchNetwork()
      tunnel = Tunnel().also { Thread(it, "ad-block").start() }
    }
    return START_STICKY
  }

  /** Another VPN took over, or the user disconnected this one in Settings. */
  override fun onRevoke() {
    main.post { turnOff("replaced") }
  }

  override fun onDestroy() {
    instance = null
    stopTunnel()
    super.onDestroy()
  }

  override fun onCreate() {
    super.onCreate()
    instance = this
  }

  private fun turnOff(problem: String? = null) {
    AdBlock.setEnabled(this, false)
    AdBlock.keepWatch(this, false)
    stopTunnel(problem)
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun stopTunnel(problem: String? = null) {
    tunnel?.stop()
    tunnel = null
    networkCallback?.let {
      try {
        getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(it)
      } catch (e: IllegalArgumentException) {
        // Was not registered.
      }
    }
    networkCallback = null
    AdBlock.saveCounts(this)
    if (AdBlock.status != AdBlock.Status.OFF) AdBlock.setStatus(AdBlock.Status.OFF, problem)
  }

  /** Picks up new lists and choices without interrupting anything. */
  private fun reloadFilter() {
    if (tunnel == null) return
    Thread({
      filter = AdBlock.buildFilter(this)
      AdBlock.changed()
    }, "ad-block-filter").start()
  }

  /**
   * Keeps [dnsServers] those of the Wi-Fi or mobile network in use.
   *
   * Since Android 9 "the default network" of a VPN's own app is that VPN, also
   * when the app is left out of it. Lookups would go round in circles, so the
   * best network that is not a VPN is asked for by name.
   */
  private fun watchNetwork() {
    val connectivity = getSystemService(ConnectivityManager::class.java)
    val callback = object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) {
        // Newer versions report the properties by themselves.
        if (Build.VERSION.SDK_INT < 26) connectivity.getLinkProperties(network)?.let { onLinkPropertiesChanged(network, it) }
      }

      override fun onLinkPropertiesChanged(network: Network, properties: LinkProperties) {
        dnsServers = properties.dnsServers.filter { it.hostAddress != DNS_ADDRESS }
        val privateDns = if (Build.VERSION.SDK_INT >= 28) properties.privateDnsServerName else null
        if (privateDns != AdBlock.privateDns) {
          AdBlock.privateDns = privateDns
          AdBlock.changed()
        }
        AdBlock.updateLists(this@AdBlockVpnService, force = false) { updated, _ ->
          if (updated) reloadFilter()
        }
      }
    }
    try {
      // A request leaves VPNs out unless told otherwise.
      val realNetwork = NetworkRequest.Builder()
        .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        .build()
      when {
        Build.VERSION.SDK_INT >= 31 -> connectivity.registerBestMatchingNetworkCallback(realNetwork, callback, main)
        Build.VERSION.SDK_INT >= 28 -> connectivity.requestNetwork(realNetwork, callback, main)
        else -> connectivity.registerDefaultNetworkCallback(callback)
      }
      networkCallback = callback
    } catch (e: RuntimeException) {
      Log.w(AdBlock.TAG, "Could not follow the network", e)
    }
  }

  private fun establish(): ParcelFileDescriptor? {
    val builder = Builder()
      .setSession("Connect ad blocker")
      .addAddress(PHONE_ADDRESS, 32)
      .addDnsServer(DNS_ADDRESS)
      // Only lookups come here; everything else takes its normal way.
      .addRoute(DNS_ADDRESS, 32)
      .allowFamily(OsConstants.AF_INET)
      .allowFamily(OsConstants.AF_INET6)
      .allowBypass()
      .setMtu(MTU)
      .setBlocking(true)
      .addDisallowedApplication(packageName)
    openAppIntent()?.let { builder.setConfigureIntent(it) }
    // Otherwise apps take Wi-Fi for mobile data and stop updating and syncing.
    if (Build.VERSION.SDK_INT >= 29) builder.setMetered(false)
    return builder.establish()
  }

  /** Reads lookups from the phone and answers them, until stopped. */
  private inner class Tunnel : Runnable {
    private val upstream = DnsUpstream()
    private val workers = ThreadPoolExecutor(
      WORKERS, WORKERS, 20, TimeUnit.SECONDS, LinkedBlockingQueue(256),
      { Thread(it, "ad-block-dns") },
      // Too many at once: the app asks again by itself.
      ThreadPoolExecutor.DiscardPolicy(),
    ).apply { allowCoreThreadTimeOut(true) }

    // Closing one end wakes the thread waiting on the other. Closing the
    // tunnel alone would leave it waiting, and the VPN up.
    private val wake: Array<FileDescriptor> = Os.pipe()
    private var stopped = false

    @Synchronized
    fun stop() {
      if (stopped) return
      stopped = true
      closeQuietly(wake[1])
    }

    override fun run() {
      var problem: String? = null
      try {
        filter = AdBlock.buildFilter(this@AdBlockVpnService)
        val tun = establish()
        if (tun == null) {
          problem = "permission"
        } else {
          tun.use {
            main.post { if (tunnel === this) AdBlock.setStatus(AdBlock.Status.ON) }
            answerLookups(it.fileDescriptor)
          }
        }
      } catch (e: Exception) {
        Log.e(AdBlock.TAG, "Ad blocking stopped", e)
        problem = "failed"
      } finally {
        workers.shutdownNow()
        closeQuietly(wake[0])
        stop()
      }
      // Ended by itself rather than by stop().
      main.post { if (tunnel === this) turnOff(problem ?: "failed") }
    }

    private fun answerLookups(tun: FileDescriptor) {
      val input = FileInputStream(tun)
      val output = FileOutputStream(tun)
      val buffer = ByteArray(MTU)
      val waiting = arrayOf(pollFor(tun), pollFor(wake[0]))
      while (true) {
        try {
          Os.poll(waiting, -1)
        } catch (e: ErrnoException) {
          if (e.errno == OsConstants.EINTR) continue
          throw e
        }
        if (waiting[1].revents.toInt() != 0) return
        if (waiting[0].revents.toInt() and OsConstants.POLLIN == 0) throw IOException("The VPN was closed")
        val length = input.read(buffer)
        if (length > 0) answer(buffer, length, output)
      }
    }

    private fun answer(buffer: ByteArray, length: Int, output: FileOutputStream) {
      val query = DnsQuery.parse(buffer, length)
      if (query == null) {
        tcpRefusal(buffer, length)?.let { send(it, output) }
        return
      }
      val verdict = query.name?.let { filter?.check(it) } ?: Verdict.ALLOW
      if (verdict != Verdict.ALLOW) {
        send(query.blockedReply(), output)
        AdBlock.countBlocked(this@AdBlockVpnService, query.name!!, verdict == Verdict.PHONE_AD)
        return
      }
      workers.execute {
        val answer = upstream.resolve(query.message, dnsServers.ifEmpty { PUBLIC_DNS })
        send(if (answer != null) query.reply(answer) else query.failedReply(), output)
      }
    }

    private fun send(packet: ByteArray, output: FileOutputStream) {
      try {
        synchronized(output) { output.write(packet) }
      } catch (e: IOException) {
        // The tunnel closed, or the app stopped waiting.
      }
    }

    private fun pollFor(descriptor: FileDescriptor) = StructPollfd().apply {
      fd = descriptor
      events = OsConstants.POLLIN.toShort()
    }

    private fun closeQuietly(descriptor: FileDescriptor) {
      try {
        Os.close(descriptor)
      } catch (e: ErrnoException) {
        // Already closed.
      }
    }
  }

  // --- Notification ----------------------------------------------------------

  private fun enterForeground() {
    try {
      if (Build.VERSION.SDK_INT >= 34) {
        startForeground(NOTIFICATION_ID, buildNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED)
      } else {
        startForeground(NOTIFICATION_ID, buildNotification())
      }
    } catch (e: Exception) {
      // Android keeps the app of a running VPN alive anyway.
      Log.w(AdBlock.TAG, "No notification for the ad blocker", e)
    }
  }

  private fun buildNotification(): Notification {
    val builder = if (Build.VERSION.SDK_INT >= 26) {
      getSystemService(NotificationManager::class.java).createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Ad blocker", NotificationManager.IMPORTANCE_LOW).apply {
          description = "Shown while ads are being blocked"
          setShowBadge(false)
        },
      )
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this).setPriority(Notification.PRIORITY_LOW)
    }
    val stop = PendingIntent.getService(
      this, 1, Intent(this, AdBlockVpnService::class.java).setAction(ACTION_STOP),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    return builder
      .setSmallIcon(R.drawable.ic_notification)
      .setContentTitle("Ad blocker is on")
      .setContentText("Ads are being blocked on this phone")
      .setContentIntent(openAppIntent())
      .setOngoing(true)
      .setShowWhen(false)
      .addAction(Notification.Action.Builder(null, "Turn off", stop).build())
      .build()
  }

  private fun openAppIntent(): PendingIntent? {
    val launch = packageManager.getLaunchIntentForPackage(packageName) ?: return null
    return PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_IMMUTABLE)
  }

  companion object {
    private const val ACTION_STOP = "com.connect.app.adblock.STOP"
    private const val CHANNEL_ID = "ad_blocker"
    private const val NOTIFICATION_ID = 7361

    // Addresses reserved for examples, so no real network uses them.
    private const val PHONE_ADDRESS = "192.0.2.1"
    private const val DNS_ADDRESS = "192.0.2.2"

    /** Room for the longest answer in one packet. */
    private const val MTU = DnsUpstream.MAX_MESSAGE + 28
    private const val WORKERS = 24

    /** For the rare network that names no DNS server. */
    private val PUBLIC_DNS: List<InetAddress> by lazy {
      listOf("1.1.1.1", "8.8.8.8").map { InetAddress.getByName(it) }
    }

    private var instance: AdBlockVpnService? = null

    /** The VPN permission must already be there (VpnService.prepare). */
    fun start(context: Context) {
      val intent = Intent(context, AdBlockVpnService::class.java)
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
    }

    fun stop(context: Context) {
      AdBlock.setEnabled(context, false)
      instance?.let { service -> service.main.post { service.turnOff() } }
    }

    fun reload() {
      instance?.let { service -> service.main.post { service.reloadFilter() } }
    }
  }
}

package com.connect.app.ludo

import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.nfc.tech.IsoDep
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Log
import org.json.JSONObject

/**
 * Tap two phones to join a nearby Ludo game.
 *
 * Phones cannot talk NFC to each other as equals any more (Beam is gone), so
 * one answers as a card and the other reads it:
 *  - the HOST answers as a card (LudoHceService) with its room: addresses,
 *    port and game id;
 *  - a phone that wants to JOIN turns on reader mode, reads that card and
 *    says who it is in return.
 * An iPhone can only read. So that an iPhone HOST can hand its room to an
 * Android phone, the joining Android phone also answers as a card ("I am
 * looking for a game") in short breaks between reading, and every reader
 * writes its own card back. Whichever of the two is the host, the other one
 * ends up with the room.
 *
 * APDUs (application id F0434F4E4E4C55444F, "CONNLUDO"), one frame each:
 *   00 A4 04 00 09 <aid> 00 -> <this phone's card> 90 00  (69 85: not in a nearby game)
 *   80 CA 00 00 00          -> <this phone's card> 90 00  (for readers whose system did the select: iPhone)
 *   80 10 00 00 <n> <card>  -> 90 00                      (the reader's own card)
 * A card is JSON text of at most 240 bytes (src/lib/ludo/lan/tap.ts).
 */
object LudoNfc {
  private const val TAG = "ConnectLudoNfc"
  val AID = hex("F0434F4E4E4C55444F")
  const val MAX_CARD = 240
  val OK = byteArrayOf(0x90.toByte(), 0x00)
  val NOT_READY = byteArrayOf(0x69, 0x85.toByte())
  val UNKNOWN = byteArrayOf(0x6D, 0x00)

  /** Reader mode stays on this long, then pauses so this phone can be read as a card. */
  private const val READ_MS = 2200L
  private const val CARD_MS = 1300L
  private const val SAME_TAP_NS = 4_000_000_000L

  /** What this phone answers as a card, or null when it is not in a nearby game. */
  @Volatile var card: ByteArray? = null
  /** What this phone writes back after reading a card. */
  @Volatile var hello: ByteArray? = null
  /** (type, text): "nfcCard" a card this phone read, "nfcTapped" a card written to it, "nfcError" a code. */
  @Volatile var sink: ((String, String) -> Unit)? = null

  private val main by lazy { Handler(Looper.getMainLooper()) }
  private val flip = Runnable { step() }
  @Volatile private var activity: Activity? = null
  @Volatile private var wanted = false
  @Volatile private var breaks = false
  @Volatile private var readerOn = false
  @Volatile private var exchanging = false
  @Volatile private var lastCardApduAt = 0L
  private val seenLock = Any()
  private var lastSeen = ""
  private var lastSeenAt = 0L

  fun hex(value: String): ByteArray = ByteArray(value.length / 2) { i -> value.substring(i * 2, i * 2 + 2).toInt(16).toByte() }

  /** A card's bytes, or null for "none" (also when it would not fit one frame). */
  fun bytes(text: String?): ByteArray? = text?.toByteArray(Charsets.UTF_8)?.takeIf { it.isNotEmpty() && it.size <= MAX_CARD }

  fun state(context: Context): JSONObject {
    val adapter = try { NfcAdapter.getDefaultAdapter(context) } catch (_: Exception) { null }
    val hce = context.packageManager.hasSystemFeature(PackageManager.FEATURE_NFC_HOST_CARD_EMULATION)
    return JSONObject()
      .put("supported", adapter != null)
      .put("enabled", adapter?.isEnabled == true)
      .put("hce", adapter != null && hce)
      .put("reading", wanted)
  }

  // ------------------------------------------------------------ reader side
  // startReading, stopReading, resume and pause run on the main thread.

  /** Reads cards held against this phone; with `withBreaks` it is also readable itself now and then. */
  fun startReading(target: Activity, withBreaks: Boolean): Boolean {
    main.removeCallbacks(flip)
    wanted = true
    breaks = withBreaks
    activity = target
    val on = readerMode(target, true)
    if (!on) {
      wanted = false
      activity = null
      return false
    }
    if (withBreaks) main.postDelayed(flip, READ_MS)
    return true
  }

  fun stopReading() {
    main.removeCallbacks(flip)
    wanted = false
    activity?.let { readerMode(it, false) }
    activity = null
  }

  /** The screen is back in front: Android dropped reader mode when it left. */
  fun resume(target: Activity) {
    if (wanted) startReading(target, breaks)
  }

  fun pause() {
    main.removeCallbacks(flip)
    activity?.let { readerMode(it, false) }
  }

  private fun step() {
    val target = activity ?: return
    if (!wanted) return
    if (readerOn) {
      // In the middle of reading a card: finish first.
      if (exchanging) {
        main.postDelayed(flip, 400)
        return
      }
      readerMode(target, false)
      main.postDelayed(flip, CARD_MS)
      return
    }
    // Another phone is reading this one right now: let it finish.
    if (System.nanoTime() - lastCardApduAt < 1_200_000_000L) {
      main.postDelayed(flip, 500)
      return
    }
    readerMode(target, true)
    main.postDelayed(flip, READ_MS)
  }

  private fun readerMode(target: Activity, on: Boolean): Boolean {
    val adapter = try { NfcAdapter.getDefaultAdapter(target) } catch (_: Exception) { null }
    if (adapter == null) {
      readerOn = false
      return false
    }
    return try {
      if (on) {
        if (!adapter.isEnabled) {
          readerOn = false
          return false
        }
        val extras = Bundle().apply { putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 300) }
        adapter.enableReaderMode(
          target,
          { tag -> onTag(tag) },
          NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK,
          extras,
        )
        readerOn = true
      } else {
        readerOn = false
        adapter.disableReaderMode(target)
      }
      true
    } catch (error: Exception) {
      Log.w(TAG, "reader mode $on", error)
      readerOn = false
      false
    }
  }

  private fun onTag(tag: Tag) {
    val iso = IsoDep.get(tag)
    if (iso == null) {
      sink?.invoke("nfcError", "not_a_phone")
      return
    }
    exchanging = true
    try {
      iso.connect()
      iso.timeout = 2500
      val select = byteArrayOf(0x00, 0xA4.toByte(), 0x04, 0x00, AID.size.toByte()) + AID + byteArrayOf(0x00)
      val response = iso.transceive(select)
      if (!endsOk(response) || response.size <= 2) {
        val notReady = response.size >= 2 && response[response.size - 2] == NOT_READY[0] && response[response.size - 1] == NOT_READY[1]
        sink?.invoke("nfcError", if (notReady) "not_ready" else "not_connect")
        return
      }
      val theirs = String(response, 0, response.size - 2, Charsets.UTF_8)
      hello?.let { mine ->
        try {
          iso.transceive(byteArrayOf(0x80.toByte(), 0x10, 0x00, 0x00, mine.size.toByte()) + mine)
        } catch (_: Exception) {}
      }
      if (!again("read:$theirs")) sink?.invoke("nfcCard", theirs)
    } catch (error: Exception) {
      Log.w(TAG, "tap failed: ${error.message}")
      sink?.invoke("nfcError", "lost")
    } finally {
      try { iso.close() } catch (_: Exception) {}
      exchanging = false
    }
  }

  /** True when this very card was handled a moment ago (phones still held together). */
  private fun again(key: String): Boolean = synchronized(seenLock) {
    val now = System.nanoTime()
    val same = key == lastSeen && now - lastSeenAt < SAME_TAP_NS
    lastSeen = key
    lastSeenAt = now
    same
  }

  private fun endsOk(response: ByteArray): Boolean =
    response.size >= 2 && response[response.size - 2] == OK[0] && response[response.size - 1] == OK[1]

  // -------------------------------------------------------------- card side

  /** This phone's answer to one APDU (called by LudoHceService). */
  fun answer(apdu: ByteArray): ByteArray {
    if (apdu.size < 4) return UNKNOWN
    val cla = apdu[0].toInt() and 0xff
    val ins = apdu[1].toInt() and 0xff
    if ((cla == 0x00 && ins == 0xA4) || (cla == 0x80 && ins == 0xCA)) {
      val mine = card ?: return NOT_READY
      lastCardApduAt = System.nanoTime()
      return mine + OK
    }
    if (cla == 0x80 && ins == 0x10 && apdu.size > 5) {
      if (card == null) return NOT_READY
      lastCardApduAt = System.nanoTime()
      val length = apdu[4].toInt() and 0xff
      val theirs = String(apdu.copyOfRange(5, minOf(apdu.size, 5 + length)), Charsets.UTF_8)
      if (!again("written:$theirs")) sink?.invoke("nfcTapped", theirs)
      return OK
    }
    return UNKNOWN
  }
}

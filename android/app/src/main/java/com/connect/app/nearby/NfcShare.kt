package com.connect.app.nearby

import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.nfc.tech.IsoDep
import android.os.Bundle
import android.util.Log
import org.json.JSONObject

/**
 * Tap to connect. Android has no phone-to-phone NFC any more (Beam is gone),
 * so one phone acts as a card and the other reads it:
 *  - the phone ready to RECEIVE answers as a card (ShareHceService) with a
 *    short ticket: who it is and where its receiver listens;
 *  - the phone that picked files to SEND turns on reader mode, reads that
 *    ticket and says who it is in return.
 * Reader mode switches card emulation off, so a phone does one or the other.
 *
 * APDUs (application id F0434F4E4E5348415245, "CONNSHARE"):
 *   00 A4 04 00 0A <aid>      -> [len hi][len lo] first part of the ticket, 90 00
 *   80 B0 <off hi> <off lo> 00 -> next part from that offset, 90 00
 *   80 10 00 00 <n> <hello>    -> 90 00   (the reader's own card, JSON)
 */
object NfcShare {
  private const val TAG = "ConnectShareNfc"
  val AID = hex("F0434F4E4E5348415245")
  const val PART = 230
  val OK = byteArrayOf(0x90.toByte(), 0x00)
  val NOT_READY = byteArrayOf(0x69, 0x85.toByte())
  val UNKNOWN = byteArrayOf(0x6D, 0x00)

  /** Ticket the card side gives out, or null when the Share screen is not ready to receive. */
  @Volatile var ticket: ByteArray? = null
  /** What the reader side says about itself after reading a ticket. */
  @Volatile var hello: ByteArray? = null
  @Volatile private var readerActivity: Activity? = null
  @Volatile private var lastTicket = ""
  @Volatile private var lastTicketAt = 0L

  fun hex(value: String): ByteArray = ByteArray(value.length / 2) { i -> value.substring(i * 2, i * 2 + 2).toInt(16).toByte() }

  fun state(context: Context): JSONObject {
    val adapter = try { NfcAdapter.getDefaultAdapter(context) } catch (_: Exception) { null }
    val hce = context.packageManager.hasSystemFeature(PackageManager.FEATURE_NFC_HOST_CARD_EMULATION)
    return JSONObject()
      .put("supported", adapter != null)
      .put("enabled", adapter?.isEnabled == true)
      .put("hce", hce)
      .put("reader", readerActivity != null)
  }

  fun enableReader(activity: Activity): Boolean {
    val adapter = NfcAdapter.getDefaultAdapter(activity) ?: return false
    if (!adapter.isEnabled) return false
    return try {
      val extras = Bundle().apply { putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 300) }
      adapter.enableReaderMode(
        activity,
        { tag -> onTag(tag) },
        NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or NfcAdapter.FLAG_READER_SKIP_NDEF_CHECK,
        extras,
      )
      readerActivity = activity
      true
    } catch (error: Exception) {
      Log.w(TAG, "reader mode", error)
      false
    }
  }

  fun disableReader(activity: Activity?) {
    val target = activity ?: readerActivity ?: return
    try { NfcAdapter.getDefaultAdapter(target)?.disableReaderMode(target) } catch (_: Exception) {}
    readerActivity = null
  }

  private fun onTag(tag: Tag) {
    val iso = IsoDep.get(tag)
    if (iso == null) {
      ShareEvents.emit("nfcError", JSONObject().put("code", "not_a_phone"))
      return
    }
    try {
      iso.connect()
      iso.timeout = 2500
      val select = byteArrayOf(0x00, 0xA4.toByte(), 0x04, 0x00, AID.size.toByte()) + AID + byteArrayOf(0x00)
      var response = iso.transceive(select)
      if (!endsOk(response)) {
        val code = if (response.size >= 2 && response[response.size - 2] == NOT_READY[0]) "not_ready" else "not_connect"
        ShareEvents.emit("nfcError", JSONObject().put("code", code))
        return
      }
      val total = ((response[0].toInt() and 0xff) shl 8) or (response[1].toInt() and 0xff)
      val data = java.io.ByteArrayOutputStream(total)
      data.write(response, 2, response.size - 4)
      while (data.size() < total) {
        val offset = data.size()
        response = iso.transceive(byteArrayOf(0x80.toByte(), 0xB0.toByte(), (offset shr 8).toByte(), offset.toByte(), 0x00))
        if (!endsOk(response) || response.size <= 2) break
        data.write(response, 0, response.size - 2)
      }
      val text = data.toString("UTF-8")
      val ticket = JSONObject(text)
      hello?.let { mine ->
        val part = mine.copyOf(minOf(mine.size, 240))
        try { iso.transceive(byteArrayOf(0x80.toByte(), 0x10, 0x00, 0x00, part.size.toByte()) + part) } catch (_: Exception) {}
      }
      val now = System.currentTimeMillis()
      if (text == lastTicket && now - lastTicketAt < 4000) return
      lastTicket = text
      lastTicketAt = now
      ShareEvents.emit("nfcTicket", JSONObject().put("ticket", ticket))
    } catch (error: Exception) {
      Log.w(TAG, "tap failed: ${error.message}")
      ShareEvents.emit("nfcError", JSONObject().put("code", "lost"))
    } finally {
      try { iso.close() } catch (_: Exception) {}
    }
  }

  private fun endsOk(response: ByteArray): Boolean =
    response.size >= 2 && response[response.size - 2] == OK[0] && response[response.size - 1] == OK[1]

  /** The card side's answer to one APDU (called by ShareHceService). */
  fun answer(apdu: ByteArray): ByteArray {
    if (apdu.size < 4) return UNKNOWN
    val cla = apdu[0].toInt() and 0xff
    val ins = apdu[1].toInt() and 0xff
    if (cla == 0x00 && ins == 0xA4) {
      val bytes = ticket ?: return NOT_READY
      val first = bytes.copyOf(minOf(bytes.size, PART))
      return byteArrayOf((bytes.size shr 8).toByte(), bytes.size.toByte()) + first + OK
    }
    if (cla == 0x80 && ins == 0xB0) {
      val bytes = ticket ?: return NOT_READY
      val offset = ((apdu[2].toInt() and 0xff) shl 8) or (apdu[3].toInt() and 0xff)
      if (offset >= bytes.size) return OK
      return bytes.copyOfRange(offset, minOf(bytes.size, offset + PART)) + OK
    }
    if (cla == 0x80 && ins == 0x10 && apdu.size > 5) {
      val length = apdu[4].toInt() and 0xff
      val data = apdu.copyOfRange(5, minOf(apdu.size, 5 + length))
      try {
        ShareEvents.emit("nfcTapped", JSONObject().put("from", JSONObject(String(data, Charsets.UTF_8))))
      } catch (_: Exception) {}
      return OK
    }
    return UNKNOWN
  }
}

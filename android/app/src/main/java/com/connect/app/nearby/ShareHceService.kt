package com.connect.app.nearby

import android.nfc.cardemulation.HostApduService
import android.os.Bundle

/**
 * The card side of an NFC tap (see NfcShare). Android calls it when another
 * phone in reader mode selects Connect Share's application id. It only
 * answers while the Connect Share screen has set a ticket.
 */
class ShareHceService : HostApduService() {
  override fun processCommandApdu(commandApdu: ByteArray?, extras: Bundle?): ByteArray =
    if (commandApdu == null) NfcShare.UNKNOWN else NfcShare.answer(commandApdu)

  override fun onDeactivated(reason: Int) = Unit
}

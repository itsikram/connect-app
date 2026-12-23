package com.connect.app.ludo

import android.nfc.cardemulation.HostApduService
import android.os.Bundle

/**
 * The card side of a Ludo tap (see LudoNfc). Android calls it when another
 * phone selects Ludo's application id. It answers only while this phone is
 * hosting or looking for a nearby game.
 */
class LudoHceService : HostApduService() {
  override fun processCommandApdu(commandApdu: ByteArray?, extras: Bundle?): ByteArray =
    if (commandApdu == null) LudoNfc.UNKNOWN else LudoNfc.answer(commandApdu)

  override fun onDeactivated(reason: Int) = Unit
}

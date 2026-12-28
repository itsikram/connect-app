package com.connect.app.links

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import com.connect.app.MainActivity

/**
 * Where Android sends a tapped link to the website. Shows nothing itself: it
 * opens the app, or the browser for a page that only the website has.
 */
class AppLinkActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val link = intent?.takeIf { it.action == Intent.ACTION_VIEW }?.data
    if (link != null && AppLinks.isOurs(link)) open(link)
    finish()
  }

  private fun open(link: Uri) {
    if (AppLinks.isForBrowser(link) && AppLinks.openInBrowser(this, link)) return
    AppLinks.offer(link.toString())
    // As the launcher starts it: reopened from the recent apps later, the app
    // must not go back to this link.
    startActivity(
      Intent(this, MainActivity::class.java)
        .setAction(Intent.ACTION_MAIN)
        .addCategory(Intent.CATEGORY_LAUNCHER)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
    )
  }
}

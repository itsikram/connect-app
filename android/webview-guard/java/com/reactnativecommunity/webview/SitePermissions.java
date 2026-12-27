package com.reactnativecommunity.webview;

import android.app.Activity;
import android.app.AlertDialog;
import android.net.Uri;
import android.os.SystemClock;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;

import java.lang.ref.WeakReference;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Asks before a website opened inside Connect uses the camera, the microphone
 * or the position. The library itself gives a site whatever Connect may use,
 * and Connect may use all three, for calls. An answer counts until the app is
 * closed. All calls come in on the main thread.
 */
final class SitePermissions {
  /** The addresses our own pages are loaded under: calls, walkie-talkie, face and pulse scans. */
  private static final Set<String> OWN_PAGES =
      new HashSet<>(Arrays.asList("https://localhost", "https://download.agora.io"));
  /** A page that is refused may ask again at once: no new question for so long. */
  private static final long QUIET_MS = 60_000;

  private static final Set<String> allowed = new HashSet<>();
  private static final Map<String, Long> refusedAt = new HashMap<>();
  /** The screen that shows the question right now. One that was closed meanwhile no longer counts. */
  private static WeakReference<Activity> asker = new WeakReference<>(null);

  private SitePermissions() {}

  static void check(Activity activity, PermissionRequest request, Runnable allow) {
    List<String> wanted = Arrays.asList(request.getResources());
    boolean camera = wanted.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
    boolean microphone = wanted.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
    if (!camera && !microphone) {
      allow.run();
      return;
    }
    String what = camera && microphone ? "camera and microphone" : camera ? "camera" : "microphone";
    ask(activity, request.getOrigin(), what, allow, request::deny);
  }

  static void checkPosition(
      Activity activity, String origin, GeolocationPermissions.Callback callback, Runnable allow) {
    ask(activity, Uri.parse(origin), "location", allow, () -> callback.invoke(origin, false, false));
  }

  private static void ask(Activity activity, Uri origin, String what, Runnable allow, Runnable refuse) {
    String site = origin == null ? "" : origin.getScheme() + "://" + origin.getAuthority();
    String key = site + " " + what;
    if (OWN_PAGES.contains(site) || allowed.contains(key)) {
      allow.run();
      return;
    }
    Long refused = refusedAt.get(key);
    boolean quiet = refused != null && SystemClock.elapsedRealtime() - refused < QUIET_MS;
    Activity asking = asker.get();
    if (quiet || (asking != null && !asking.isDestroyed()) || activity == null || activity.isFinishing() || activity.isDestroyed()) {
      refuse.run();
      return;
    }
    Runnable no = () -> {
      asker.clear();
      refusedAt.put(key, SystemClock.elapsedRealtime());
      refuse.run();
    };
    asker = new WeakReference<>(activity);
    try {
      new AlertDialog.Builder(activity)
          .setTitle(origin.getHost())
          .setMessage("Allow this site to use your " + what + "?")
          .setPositiveButton("Allow", (dialog, which) -> {
            asker.clear();
            allowed.add(key);
            allow.run();
          })
          .setNegativeButton("Don't allow", (dialog, which) -> no.run())
          .setOnCancelListener(dialog -> no.run())
          .show();
    } catch (RuntimeException windowIsGone) {
      no.run();
    }
  }
}

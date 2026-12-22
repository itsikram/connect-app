"""Checks a finished Google Play bundle (.aab) for what Play rejects.

    python -I scripts/check_play_bundle.py app-release.aab [--cert SHA256]

Libraries can add permissions and services without anyone noticing, so this
reads the bundle itself, not our AndroidManifest.xml. A new permission has to
be added to ALLOWED_PERMISSIONS below, after making sure that Play allows it
and that the Play Console answers in docs/google-play still fit.

--cert also checks the signing certificate (needs keytool, part of Java).
"""

import argparse
import os
import re
import subprocess
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from check_apk import PAGE_16K, load_alignments  # noqa: E402

# The app's id on Google Play (com.connect.app belongs to another developer there),
# and the package of our own classes, which is the same in both versions.
PACKAGE = "online.connectbd.app"
CODE_PACKAGE = "com.connect.app"
# New apps and updates, since 31 August 2026:
# https://support.google.com/googleplay/android-developer/answer/11926878
MIN_TARGET_SDK = 36

ALLOWED_PERMISSIONS = {
    "android.permission." + name
    for name in """
    ACCESS_NETWORK_STATE ACCESS_WIFI_STATE CHANGE_NETWORK_STATE INTERNET
    BLUETOOTH MODIFY_AUDIO_SETTINGS
    CAMERA RECORD_AUDIO
    FOREGROUND_SERVICE FOREGROUND_SERVICE_DATA_SYNC FOREGROUND_SERVICE_MEDIA_PLAYBACK
    FOREGROUND_SERVICE_MEDIA_PROJECTION FOREGROUND_SERVICE_MICROPHONE
    POST_NOTIFICATIONS USE_FULL_SCREEN_INTENT RECEIVE_BOOT_COMPLETED VIBRATE WAKE_LOCK
    USE_BIOMETRIC USE_FINGERPRINT
    READ_EXTERNAL_STORAGE WRITE_EXTERNAL_STORAGE
    BROADCAST_CLOSE_SYSTEM_DIALOGS READ_APP_BADGE
    NFC CHANGE_WIFI_MULTICAST_STATE
    """.split()
} | {
    PACKAGE + ".DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION",
    "com.google.android.c2dm.permission.RECEIVE",
    "com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE",
    # The number on the app icon, on phones of different makers.
    "com.sec.android.provider.badge.permission.READ",
    "com.sec.android.provider.badge.permission.WRITE",
    "com.htc.launcher.permission.READ_SETTINGS",
    "com.htc.launcher.permission.UPDATE_SHORTCUT",
    "com.sonyericsson.home.permission.BROADCAST_BADGE",
    "com.sonymobile.home.permission.PROVIDER_INSERT_BADGE",
    "com.anddoes.launcher.permission.UPDATE_COUNT",
    "com.majeur.launcher.permission.UPDATE_BADGE",
    "com.huawei.android.launcher.permission.CHANGE_BADGE",
    "com.huawei.android.launcher.permission.READ_SETTINGS",
    "com.huawei.android.launcher.permission.WRITE_SETTINGS",
    "com.oppo.launcher.permission.READ_SETTINGS",
    "com.oppo.launcher.permission.WRITE_SETTINGS",
    "me.everything.badger.permission.BADGE_COUNT_READ",
    "me.everything.badger.permission.BADGE_COUNT_WRITE",
}
# Allowed only on phones older than Android 13, which have no photo picker of their own.
OLD_PHONES_ONLY = {
    "android.permission.READ_EXTERNAL_STORAGE": 32,
    "android.permission.WRITE_EXTERNAL_STORAGE": 32,
}

# Each of these needs its own answer and video in Play Console
# (docs/google-play/play-console-answers.md).
FOREGROUND_TYPES = {
    0x1: "dataSync",
    0x2: "mediaPlayback",
    0x20: "mediaProjection",
    0x80: "microphone",
    0x800: "shortService",
}
# Android's other types, only to be able to name them.
FOREGROUND_NAMES = {name: bit for bit, name in FOREGROUND_TYPES.items()} | {
    "phoneCall": 0x4,
    "location": 0x8,
    "connectedDevice": 0x10,
    "camera": 0x40,
    "health": 0x100,
    "remoteMessaging": 0x200,
    "systemExempted": 0x400,
    "mediaProcessing": 0x2000,
    "specialUse": 0x40000000,
}

# Parts of the website version (android/app/src/website/java and the screens in
# scripts/play/storeBuild.js) that must not be inside the bundle.
BANNED_CLASSES = [
    b"Lcom/connect/app/" + name
    for name in (b"update/", b"adblock/", b"vpn/", b"overlay/", b"BootReceiver;", b"KeepAliveService;")
]
BANNED_JS = [b"yt-download/", b"fb-download", b"bkash", b"nagad", b"VpnProxy", b"AdBlock.", b"installApk"]

problems = []


def fail(msg):
    problems.append(msg)
    print("  FAIL  " + msg)


def ok(msg):
    print("  ok    " + msg)


def fields(data):
    """(number, value) of every field in a protobuf message."""
    at = 0

    def varint():
        nonlocal at
        value = shift = 0
        while True:
            byte = data[at]
            at += 1
            value |= (byte & 0x7F) << shift
            if byte < 0x80:
                return value
            shift += 7

    while at < len(data):
        key = varint()
        kind = key & 7
        if kind == 0:
            yield key >> 3, varint()
            continue
        size = varint() if kind == 2 else {1: 8, 5: 4}[kind]
        yield key >> 3, data[at : at + size]
        at += size


def read_value(attribute):
    """The attribute's text, or its compiled number when the text was dropped."""
    text = attribute.get(3, b"").decode()
    if text or 6 not in attribute:
        return text
    primitive = dict(fields(dict(fields(attribute[6])).get(7, b"")))
    if 8 in primitive:
        return "true" if primitive[8] else "false"
    return str(primitive.get(6, primitive.get(7, "")))


def read_element(node):
    """An aapt.pb.XmlNode as (tag, {attribute: text}, [children])."""
    element = dict(fields(node)).get(1)
    if element is None:
        return None
    tag, attributes, children = "", {}, []
    for number, value in fields(element):
        if number == 3:
            tag = value.decode()
        elif number == 4:
            attribute = dict(fields(value))
            attributes[attribute.get(2, b"").decode()] = read_value(attribute)
        elif number == 5:
            child = read_element(value)
            if child:
                children.append(child)
    return tag, attributes, children


def foreground_bits(text):
    """2, 0x82 or microphone|mediaPlayback as one number."""
    bits = 0
    for part in (text or "0").split("|"):
        bits |= FOREGROUND_NAMES[part] if part in FOREGROUND_NAMES else int(part, 0)
    return bits


def check_manifest(bundle):
    print("\nManifest")
    _, manifest, children = read_element(bundle.read("base/manifest/AndroidManifest.xml"))
    ok("version %s (build %s)" % (manifest.get("versionName"), manifest.get("versionCode")))
    if manifest.get("package") != PACKAGE:
        fail("package is %s, not %s" % (manifest.get("package"), PACKAGE))

    sdk = next(a for tag, a, _ in children if tag == "uses-sdk")
    target = int(sdk.get("targetSdkVersion", "0"))
    if target < MIN_TARGET_SDK:
        fail("targetSdk %d: Google Play asks for %d or higher" % (target, MIN_TARGET_SDK))
    else:
        ok("targetSdk %d, minSdk %s" % (target, sdk.get("minSdkVersion")))

    asked = {}
    for tag, attributes, _ in children:
        if tag in ("uses-permission", "uses-permission-sdk-23"):
            asked[attributes["name"]] = attributes.get("maxSdkVersion")
    extra = sorted(set(asked) - ALLOWED_PERMISSIONS)
    if extra:
        fail("permissions that are not on the list: " + ", ".join(extra))
    for name, highest in OLD_PHONES_ONLY.items():
        if name in asked and int(asked[name] or 99) > highest:
            fail("%s needs android:maxSdkVersion=%d" % (name, highest))
    ok("%d permissions" % len(asked))

    packages = [
        a.get("name") for tag, _, inner in children if tag == "queries" for t, a, _ in inner if t == "package"
    ]
    if packages:
        fail("looks for other apps on the phone: " + ", ".join(packages))

    _, app, components = next(c for c in children if c[0] == "application")
    if app.get("debuggable") == "true":
        fail("debuggable build")
    types = 0
    for tag, attributes, inner in components:
        name = attributes.get("name", "")
        if attributes.get("permission") in (
            "android.permission.BIND_VPN_SERVICE",
            "android.permission.BIND_ACCESSIBILITY_SERVICE",
        ):
            fail("%s is a VPN or accessibility service" % name)
        if name == "com.google.android.gms.ads.APPLICATION_ID":
            fail("AdMob is set up, but the store listing says that the app has no ads")
        types |= foreground_bits(attributes.get("foregroundServiceType"))
    unknown = types & ~sum(FOREGROUND_TYPES)
    if unknown:
        named = [n for n, bit in FOREGROUND_NAMES.items() if unknown & bit]
        fail("foreground service types without an answer in Play Console: %s" % (", ".join(named) or hex(unknown)))
    ok("foreground services: " + ", ".join(n for bit, n in FOREGROUND_TYPES.items() if types & bit))
    return components


def check_contents(bundle, components):
    print("\nContents")
    names = bundle.namelist()
    code = [bundle.read(n) for n in names if re.match(r"base/dex/.+\.dex$", n)]
    for banned in BANNED_CLASSES:
        if any(banned in dex for dex in code):
            fail("still has the class " + banned.decode())
    # Android crashes when it starts something the manifest names but the app lacks.
    for tag, attributes, _ in components:
        name = attributes.get("name", "")
        if tag in ("activity", "service", "receiver", "provider") and name.startswith(CODE_PACKAGE + "."):
            if not any(("L%s;" % name.replace(".", "/")).encode() in dex for dex in code):
                fail("the manifest names %s, which is not in the app" % name)
    script = bundle.read("base/assets/index.android.bundle")
    lower = script.lower()
    for banned in BANNED_JS:
        if banned.lower() in lower:
            fail("the JavaScript still has '%s'" % banned.decode())
    ok("%d dex files, %.1f MB of JavaScript" % (len(code), len(script) / 1e6))

    print("\nNative code")
    abis = {n.split("/")[2] for n in names if re.match(r"base/lib/[^/]+/.+\.so$", n)}
    if "arm64-v8a" not in abis:
        fail("no 64-bit (arm64-v8a) code")
    bad = [
        n
        for n in names
        if re.match(r"base/lib/(arm64-v8a|x86_64)/.+\.so$", n)
        and min(load_alignments(bundle.read(n)) or [PAGE_16K]) < PAGE_16K
    ]
    if bad:
        fail("not ready for phones with 16 KB pages: " + ", ".join(bad))
    ok("%s, 16 KB pages checked" % ", ".join(sorted(abis)))


def check_certificate(path, expected):
    print("\nSigning")
    out = subprocess.run(["keytool", "-printcert", "-jarfile", path], capture_output=True, text=True).stdout
    found = re.search(r"SHA256: ([0-9A-F:]+)", out)
    actual = found.group(1).replace(":", "").lower() if found else "nothing"
    if actual != expected.lower():
        fail("signed by %s, not by the app's key" % actual)
    else:
        ok("signed with the app's key")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("aab")
    parser.add_argument("--cert", help="SHA-256 of the certificate it must be signed with")
    args = parser.parse_args()

    print("Checking %s (%.1f MB)" % (args.aab, os.path.getsize(args.aab) / (1024 * 1024)))
    with zipfile.ZipFile(args.aab) as bundle:
        check_contents(bundle, check_manifest(bundle))
    if args.cert:
        check_certificate(args.aab, args.cert)

    print("\n%d problem(s)" % len(problems))
    if problems and os.environ.get("GITHUB_ACTIONS"):
        print("::error title=Google Play would reject this::" + "; ".join(problems))
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()

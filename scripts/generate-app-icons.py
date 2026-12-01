"""Generate every Android / iOS app-icon size from one master logo.

Usage:  python scripts/generate-app-icons.py assets/icon-source.png

Source: a square image of the Connect logo (cyan ring + nodes + wordmark) on a
white background. The script finds the ring, crops tightly around it, and builds:

  assets/icon.png               1024 full-bleed, opaque  (Expo "icon", iOS)
  assets/adaptive-icon.png      1024 transparent foreground, logo in safe zone
  assets/favicon.png            48
  assets/generated/connect-*.png  common sizes for store listings / web
  android/app/src/main/res/mipmap-*/ic_launcher(.png|_round.png)   legacy launchers
  android/app/src/main/res/mipmap-*/ic_launcher_foreground.png     adaptive fg per density
  ios/Connect/Images.xcassets/AppIcon.appiconset/*.png             all iPhone/iPad sizes
"""
import os
import sys

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WHITE = (255, 255, 255, 255)


def load_logo(path):
    """Return the logo cropped to the ring's bounding box, on white, RGBA."""
    im = Image.open(path).convert("RGBA")
    bg = Image.new("RGBA", im.size, WHITE)
    im = Image.alpha_composite(bg, im)
    # Bounding box of "ink": anything clearly not white.
    gray = im.convert("L").point(lambda v: 255 if v < 235 else 0)
    box = gray.getbbox()
    if not box:
        sys.exit("source image looks blank")
    x0, y0, x1, y1 = box
    side = max(x1 - x0, y1 - y0)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    half = side / 2
    crop = im.crop((round(cx - half), round(cy - half), round(cx + half), round(cy + half)))
    return crop


def place(logo, canvas, fraction, background):
    """Center the logo on a square canvas, logo width = fraction * canvas."""
    out = Image.new("RGBA", (canvas, canvas), background)
    size = round(canvas * fraction)
    scaled = logo.resize((size, size), Image.LANCZOS)
    off = (canvas - size) // 2
    if background[3] == 0:
        # Transparent canvas: knock the white out of the logo so only the cyan
        # artwork remains (the adaptive background colour supplies the white).
        scaled = white_to_alpha(scaled)
    out.alpha_composite(scaled, (off, off))
    return out


def white_to_alpha(img):
    """Turn white into transparency, keeping anti-aliased edges smooth."""
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            # how far from white (0 = white, 1 = full colour)
            m = 255 - min(r, g, b)
            if m == 0:
                px[x, y] = (0, 0, 0, 0)
                continue
            alpha = m / 255
            # un-premultiply against white
            nr = round((r - 255 * (1 - alpha)) / alpha)
            ng = round((g - 255 * (1 - alpha)) / alpha)
            nb = round((b - 255 * (1 - alpha)) / alpha)
            px[x, y] = (max(0, min(255, nr)), max(0, min(255, ng)), max(0, min(255, nb)), round(a * alpha))
    return img


def circle_mask(img):
    size = img.size[0]
    scale = 4
    mask = Image.new("L", (size * scale, size * scale), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size * scale - 1, size * scale - 1), fill=255)
    mask = mask.resize((size, size), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def save(img, rel, rgb=False):
    path = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if rgb:
        img = img.convert("RGB")  # App Store rejects icons with alpha
    img.save(path, optimize=True)
    return path


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    logo = load_logo(sys.argv[1])

    # Full-bleed square: ring fills ~92% so the OS corner mask never clips it.
    full = place(logo, 1024, 0.92, WHITE)
    save(full, "assets/icon.png", rgb=True)
    # Adaptive foreground: 108dp canvas, launcher masks show the centre 72dp
    # circle (66.7%). Keep the ring at 64% so it's fully visible in every mask.
    fg = place(logo, 1024, 0.64, (255, 255, 255, 0))
    save(fg, "assets/adaptive-icon.png")
    save(place(logo, 48, 0.92, WHITE), "assets/favicon.png", rgb=True)

    for s in (16, 20, 29, 32, 40, 48, 58, 60, 64, 72, 76, 80, 87, 96, 120, 128,
              144, 152, 167, 180, 192, 256, 384, 512, 1024):
        save(full.resize((s, s), Image.LANCZOS), f"assets/generated/connect-{s}.png", rgb=True)

    # ---- Android ----
    res = "android/app/src/main/res"
    densities = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
    # Legacy launcher (API < 26): logo fills a white circle / square.
    legacy = place(logo, 1024, 0.92, WHITE)
    for d, f in densities.items():
        n = round(48 * f)
        sq = legacy.resize((n, n), Image.LANCZOS)
        save(sq, f"{res}/mipmap-{d}/ic_launcher.png")
        save(circle_mask(sq), f"{res}/mipmap-{d}/ic_launcher_round.png")
        fgn = round(108 * f)
        save(fg.resize((fgn, fgn), Image.LANCZOS), f"{res}/mipmap-{d}/ic_launcher_foreground.png")

    # ---- iOS ----
    ios = "ios/Connect/Images.xcassets/AppIcon.appiconset"
    ios_sizes = {
        "icon-20.png": 20, "icon-20@2x.png": 40, "icon-20@2x-ipad.png": 40, "icon-20@3x.png": 60,
        "icon-29.png": 29, "icon-29@2x.png": 58, "icon-29@2x-ipad.png": 58, "icon-29@3x.png": 87,
        "icon-40.png": 40, "icon-40@2x.png": 80, "icon-40@2x-ipad.png": 80, "icon-40@3x.png": 120,
        "icon-60@2x.png": 120, "icon-60@3x.png": 180,
        "icon-76.png": 76, "icon-76@2x.png": 152, "icon-83.5@2x.png": 167,
        "icon-1024.png": 1024,
    }
    for name, s in ios_sizes.items():
        save(full.resize((s, s), Image.LANCZOS), f"{ios}/{name}", rgb=True)

    print("done")


if __name__ == "__main__":
    main()

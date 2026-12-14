"""Generate every Android / iOS app-icon size from a crisp redraw of the Connect logo.

Usage:  python scripts/generate-app-icons.py [assets/icon-source.png]

The original logo file (assets/icon-source.png, 1024 px) has soft, JPEG-like
edges, so scaling it directly gives blurry / noisy icons. Instead this script
rebuilds the logo at 4096 px:

  * ring, the two nodes and the two connector lines are drawn as exact shapes
    (geometry measured from the original, in 1024-px units below);
  * the "Connect" wordmark is traced from the original: its coverage is
    upscaled 4x, smoothed and thresholded, which gives clean edges while keeping
    the original letter shapes.

The result is a coverage mask; every icon is the brand cyan composited through
that mask, so edges are clean anti-aliasing with no background noise.

Outputs:
  assets/logo-master.png        4096 cyan logo on transparent (for future use)
  assets/icon.png               1024 opaque, logo fills the square (Expo icon, iOS)
  assets/adaptive-icon.png      1024 transparent foreground, logo in safe zone
  assets/favicon.png            48
  assets/generated/connect-*.png  common sizes for store listings / web
  android/app/src/main/res/mipmap-*/ic_launcher.png, ic_launcher_round.png
  android/app/src/main/res/mipmap-*/ic_launcher_foreground.png (adaptive)
  ios/Connect/Images.xcassets/AppIcon.appiconset/*.png   all iPhone/iPad sizes
"""
import os
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CYAN = (0, 209, 255)
WHITE = (255, 255, 255)
M = 4096            # master size
K = M / 1024        # master px per source px

# Geometry measured from the original 1024-px logo.
RING_CENTER = (511.5, 511.5)
RING_OUTER_R = 479.5
RING_STROKE = 31.0
NODE_R = 82.0
NODE_LEFT = (390.0, 435.0)
NODE_TOP = (626.0, 250.0)
LINE_W = 36.5
LOWER_LINE_END = (560.0, 553.0)       # centre of the rounded end cap
TEXT_BOX = (130, 590, 890, 770)        # region holding the wordmark


def disc(draw, c, r):
    draw.ellipse((K * (c[0] - r), K * (c[1] - r), K * (c[0] + r), K * (c[1] + r)), fill=255)


def thick_line(draw, a, b, w):
    draw.line((K * a[0], K * a[1], K * b[0], K * b[1]), fill=255, width=round(K * w))
    disc(draw, a, w / 2)
    disc(draw, b, w / 2)


def wordmark_mask(source_path):
    """Trace the 'Connect' lettering from the original at master resolution."""
    src = Image.open(source_path).convert("RGB")
    # Cyan is (0, 209, 255) and the background white, so 255 - red is coverage.
    r = src.getchannel("R")
    cov = r.point(lambda v: 255 - v)
    x0, y0, x1, y1 = TEXT_BOX
    crop = cov.crop(TEXT_BOX)
    big = crop.resize((round((x1 - x0) * K), round((y1 - y0) * K)), Image.BICUBIC)
    big = big.filter(ImageFilter.GaussianBlur(K * 1.2))
    big = big.point(lambda v: 255 if v >= 128 else 0)
    # A light open/close removes leftover specks without moving edges.
    big = big.filter(ImageFilter.MedianFilter(5))
    out = Image.new("L", (M, M), 0)
    out.paste(big, (round(x0 * K), round(y0 * K)))
    return out


def master_mask(source_path):
    mask = Image.new("L", (M, M), 0)
    d = ImageDraw.Draw(mask)
    # Ring: outer disc minus inner disc.
    disc(d, RING_CENTER, RING_OUTER_R)
    hole = Image.new("L", (M, M), 0)
    disc(ImageDraw.Draw(hole), RING_CENTER, RING_OUTER_R - RING_STROKE)
    mask = ImageChops.subtract(mask, hole)
    d = ImageDraw.Draw(mask)
    thick_line(d, NODE_LEFT, NODE_TOP, LINE_W)
    thick_line(d, NODE_LEFT, LOWER_LINE_END, LINE_W)
    disc(d, NODE_LEFT, NODE_R)
    disc(d, NODE_TOP, NODE_R)
    return ImageChops.lighter(mask, wordmark_mask(source_path))


def crop_to_ring(mask):
    """Square crop tightly around the ring (the logo's full extent)."""
    cx, cy = RING_CENTER
    r = RING_OUTER_R
    return mask.crop((round(K * (cx - r)), round(K * (cy - r)), round(K * (cx + r)), round(K * (cy + r))))


def render(logo_mask, canvas, fraction, bg):
    """Logo (cyan) centred on a square canvas; logo diameter = fraction * canvas.

    bg is an RGB tuple for an opaque icon, or None for transparent.
    Rendering at 4x and box-reducing keeps small sizes crisp without ringing.
    """
    ss = 4 if canvas <= 1024 else 1
    big = canvas * ss
    size = round(big * fraction)
    m = logo_mask.resize((size, size), Image.LANCZOS)
    full = Image.new("L", (big, big), 0)
    off = (big - size) // 2
    full.paste(m, (off, off))
    if ss > 1:
        full = full.resize((canvas, canvas), Image.BOX)
    if bg is None:
        out = Image.new("RGBA", (canvas, canvas), CYAN + (0,))
        out.putalpha(full)
        return out
    color = Image.new("RGB", (canvas, canvas), CYAN)
    out = Image.new("RGB", (canvas, canvas), bg)
    out.paste(color, (0, 0), full)
    return out


def circle_crop(img):
    n = img.size[0]
    m = Image.new("L", (n * 4, n * 4), 0)
    ImageDraw.Draw(m).ellipse((0, 0, n * 4 - 1, n * 4 - 1), fill=255)
    m = m.resize((n, n), Image.BOX)
    out = Image.new("RGBA", (n, n), (0, 0, 0, 0))
    out.paste(img.convert("RGBA"), (0, 0), m)
    return out


def save(img, rel):
    path = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, optimize=True)


def main():
    source = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "assets", "icon-source.png")
    logo = crop_to_ring(master_mask(source))

    master = Image.new("RGBA", logo.size, CYAN + (0,))
    master.putalpha(logo)
    save(master, "assets/logo-master.png")

    # Opaque square icon (iOS, Expo "icon"): ring fills 92% so the OS corner
    # mask never clips it. Opaque RGB because the App Store rejects alpha.
    def full(n):
        return render(logo, n, 0.92, WHITE)

    save(full(1024), "assets/icon.png")
    save(full(48), "assets/favicon.png")
    for s in (16, 20, 29, 32, 40, 48, 58, 60, 64, 72, 76, 80, 87, 96, 120, 128,
              144, 152, 167, 180, 192, 256, 384, 512, 1024):
        save(full(s), f"assets/generated/connect-{s}.png")

    # Android adaptive foreground: 108dp canvas; launchers show at least the
    # centre 72dp (66.7%). Ring at 64% keeps it whole in every mask shape.
    save(render(logo, 1024, 0.64, None), "assets/adaptive-icon.png")

    res = "android/app/src/main/res"
    for d, f in {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}.items():
        n = round(48 * f)
        save(full(n), f"{res}/mipmap-{d}/ic_launcher.png")
        save(circle_crop(full(n)), f"{res}/mipmap-{d}/ic_launcher_round.png")
        save(render(logo, round(108 * f), 0.64, None), f"{res}/mipmap-{d}/ic_launcher_foreground.png")

    ios = "ios/Connect/Images.xcassets/AppIcon.appiconset"
    for name, s in {
        "icon-20.png": 20, "icon-20@2x.png": 40, "icon-20@2x-ipad.png": 40, "icon-20@3x.png": 60,
        "icon-29.png": 29, "icon-29@2x.png": 58, "icon-29@2x-ipad.png": 58, "icon-29@3x.png": 87,
        "icon-40.png": 40, "icon-40@2x.png": 80, "icon-40@2x-ipad.png": 80, "icon-40@3x.png": 120,
        "icon-60@2x.png": 120, "icon-60@3x.png": 180,
        "icon-76.png": 76, "icon-76@2x.png": 152, "icon-83.5@2x.png": 167,
        "icon-1024.png": 1024,
    }.items():
        save(full(s), f"{ios}/{name}")

    print("done")


if __name__ == "__main__":
    main()

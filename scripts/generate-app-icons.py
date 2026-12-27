"""Generate every Android / iOS app-icon size from the one Connect logo.

Usage:  python scripts/generate-app-icons.py

Inputs (transparent; exported from docs/brand/svg, the same drawing as
src/components/logo/logoArt.tsx):
  assets/logo-master.png        full-colour logo, 2048 px
  assets/logo-small.png         without the name, for sizes where it is unreadable
  assets/logo-mono.png          white, one colour, for Android themed icons

Outputs:
  assets/icon.png               1024 opaque, logo fills the square (Expo icon, iOS)
  assets/adaptive-icon.png      1024 transparent foreground, logo in safe zone
  assets/favicon.png            48
  assets/splash.png             1284, logo on the brand's darkest shade
  assets/generated/connect-*.png  common sizes for store listings / web
  src/assets/images/logo.png    1018 transparent, used inside the app
  android/app/src/main/res/mipmap-*/ic_launcher.png, ic_launcher_round.png
  android/app/src/main/res/mipmap-*/ic_launcher_foreground.png (adaptive)
  android/app/src/main/res/mipmap-*/ic_launcher_monochrome.png (themed)
  ios/Connect/Images.xcassets/AppIcon.appiconset/*.png   all iPhone/iPad sizes,
                                only when a native ios folder exists
"""
import os

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WHITE = (255, 255, 255)
DEEP = (6, 45, 59)  # palette 950


def load(name):
    return Image.open(os.path.join(ROOT, "assets", name)).convert("RGBA")


def render(logo, canvas, fraction, bg=None):
    """Logo centred on a square canvas; logo diameter = fraction * canvas.

    bg is an RGB tuple for an opaque icon, or None for transparent.
    """
    size = round(canvas * fraction)
    size -= (canvas - size) % 2  # same margin on both sides
    out = Image.new("RGBA", (canvas, canvas), (bg + (255,)) if bg else (0, 0, 0, 0))
    out.alpha_composite(logo.resize((size, size), Image.LANCZOS), ((canvas - size) // 2,) * 2)
    return out.convert("RGB") if bg else out


def save(img, rel):
    path = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, optimize=True)


def main():
    logo, mono, small = load("logo-master.png"), load("logo-mono.png"), load("logo-small.png")

    # Opaque square icon (iOS, Expo "icon"): ring fills 92% so the OS corner
    # mask never clips it. Opaque RGB because the App Store rejects alpha.
    def full(n):
        return render(logo, n, 0.92, WHITE)

    # Browser-tab sizes: the name would only be a smudge, so the symbol stands alone.
    def tiny(n):
        return render(small, n, 0.96, WHITE)

    save(full(1024), "assets/icon.png")
    save(tiny(48), "assets/favicon.png")
    save(render(logo, 1284, 0.42, DEEP), "assets/splash.png")
    for s in (16, 20, 29, 32, 40, 48, 58, 60, 64, 72, 76, 80, 87, 96, 120, 128,
              144, 152, 167, 180, 192, 256, 384, 512, 1024):
        save(tiny(s) if s <= 48 else full(s), f"assets/generated/connect-{s}.png")

    in_app = render(logo, 1018, 1)
    save(in_app, "src/assets/images/logo.png")

    # Android adaptive foreground: 108dp canvas; launchers show at least the
    # centre 72dp (66.7%). Ring at 64% keeps it whole in every mask shape.
    save(render(logo, 1024, 0.64), "assets/adaptive-icon.png")

    res = "android/app/src/main/res"
    save(in_app, f"{res}/drawable-mdpi/src_assets_images_logo.png")
    for d, f in {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}.items():
        n, a = round(48 * f), round(108 * f)
        save(full(n), f"{res}/mipmap-{d}/ic_launcher.png")
        save(render(logo, n, 1), f"{res}/mipmap-{d}/ic_launcher_round.png")
        save(render(logo, a, 0.64), f"{res}/mipmap-{d}/ic_launcher_foreground.png")
        save(render(mono, a, 0.64), f"{res}/mipmap-{d}/ic_launcher_monochrome.png")

    # Expo makes the ios folder at build time and takes assets/icon.png. Writing
    # one here would make EAS treat the project as having its own.
    ios = "ios/Connect/Images.xcassets/AppIcon.appiconset"
    if not os.path.isdir(os.path.join(ROOT, ios)):
        print("done")
        return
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

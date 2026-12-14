"""Generate Connect app icons from the existing 1024 px brand artwork."""

import json
from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "assets" / "icon.png"
OUT = ROOT / "assets" / "generated"
IOS = ROOT / "ios" / "Connect" / "Images.xcassets" / "AppIcon.appiconset"
ANDROID = ROOT / "android" / "app" / "src" / "main" / "res"
RESAMPLE = Image.Resampling.LANCZOS


def rgb_icon(size):
    artwork = Image.open(SOURCE).convert("RGBA").resize((size, size), RESAMPLE)
    background = Image.new("RGB", (size, size), "white")
    background.paste(artwork, mask=artwork.getchannel("A"))
    return background


def save_icon(path, size):
    path.parent.mkdir(parents=True, exist_ok=True)
    rgb_icon(size).save(path, optimize=True)


def adaptive_foreground():
    # Android adaptive icons are masked by the launcher. Keep all artwork in
    # the central safe area and turn the white source background transparent.
    source = Image.open(SOURCE).convert("RGBA")
    pixels = source.load()
    for y in range(1024):
        for x in range(1024):
            red, green, blue, original_alpha = pixels[x, y]
            # The source contains slightly off-white pixels in its white fill.
            # Red cleanly separates those pixels from the cyan brand artwork.
            alpha = round(original_alpha * max(0, 245 - red) / 245)
            pixels[x, y] = (red, green, blue, alpha)
    source = source.resize((700, 700), RESAMPLE)
    canvas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
    canvas.alpha_composite(source, (162, 162))
    canvas.save(ROOT / "assets" / "adaptive-icon.png", optimize=True)
    canvas.save(ANDROID / "drawable" / "ic_launcher_foreground.png", optimize=True)


def main():
    if Image.open(SOURCE).size != (1024, 1024):
        raise ValueError("Source app icon must be 1024 x 1024")

    for size in (16, 20, 29, 32, 40, 48, 58, 60, 64, 72, 76, 80,
                 87, 96, 120, 128, 144, 152, 167, 180, 192, 256,
                 384, 512, 1024):
        save_icon(OUT / f"connect-{size}.png", size)

    # The checked-in native iOS project uses the sizes in Contents.json.
    contents = json.loads((IOS / "Contents.json").read_text())
    for item in contents["images"]:
        size = round(float(item["size"].split("x")[0]) * int(item["scale"][0]))
        save_icon(IOS / item["filename"], size)

    for density, size in {"mdpi": 48, "hdpi": 72, "xhdpi": 96,
                          "xxhdpi": 144, "xxxhdpi": 192}.items():
        folder = ANDROID / f"mipmap-{density}"
        save_icon(folder / "ic_launcher.png", size)
        round_icon = rgb_icon(size).convert("RGBA")
        mask = Image.new("L", (size, size))
        ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
        round_icon.putalpha(mask)
        round_icon.save(folder / "ic_launcher_round.png", optimize=True)

    adaptive_foreground()
    save_icon(ROOT / "assets" / "favicon.png", 48)
    print(f"Generated 25 logo sizes, 18 iOS icons, 10 Android icons, adaptive foreground and favicon in {ROOT}")


if __name__ == "__main__":
    main()

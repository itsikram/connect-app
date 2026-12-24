"""Draws the default chat wallpaper: a teal gradient with faint chat doodles.

    python -I scripts/make-chat-wallpaper.py

Writes src/assets/images/chat-wallpaper.jpg (1080 x 2340). The colours are
brighter than the chat looks on the screen: the chat dims its wallpaper
(ChatTheme.overlay, on by default), and with that the result is the teal of
the classic theme's header and message box.
"""
import math
import os
import random

from PIL import Image, ImageDraw

W, H = 1080, 2340
TILE = 216            # one repeat of the doodles, in output pixels (75 pt on a phone)
SS = 4                # the doodles are drawn 4x and scaled down, for smooth lines
TOP = (51, 113, 137)      # #337189
MID = (44, 100, 122)      # #2c647a
BOTTOM = (37, 86, 104)    # #255668
LINE_ALPHA = 30           # doodle lines: white at about 12 %
STROKE = 2.3              # line width in output pixels

OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'assets', 'images', 'chat-wallpaper.jpg')


def lerp(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def gradient():
    image = Image.new('RGB', (W, H))
    pixels = image.load()
    rng = random.Random(7)
    for y in range(H):
        t = y / (H - 1)
        base = lerp(TOP, MID, t / 0.5) if t < 0.5 else lerp(MID, BOTTOM, (t - 0.5) / 0.5)
        for x in range(W):
            # A little light from the top right, and grain so the slope does not band.
            glow = max(0.0, 1 - math.hypot((x - W * 0.9) / W, (y - H * 0.12) / H) * 1.5) * 7
            noise = rng.uniform(-1.2, 1.2)
            pixels[x, y] = tuple(int(max(0, min(255, c + glow + noise))) for c in base)
    return image


class Pen:
    """Draws white lines on a transparent 4x tile; coordinates are output pixels."""

    def __init__(self):
        self.image = Image.new('L', (TILE * SS, TILE * SS), 0)
        self.draw = ImageDraw.Draw(self.image)
        self.width = max(1, round(STROKE * SS))

    def line(self, points, closed=False):
        pts = [(x * SS, y * SS) for x, y in points]
        if closed:
            pts.append(pts[0])
        self.draw.line(pts, fill=255, width=self.width, joint='curve')
        radius = self.width / 2
        for x, y in pts:   # round ends and corners
            self.draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=255)

    def dot(self, x, y, radius):
        self.draw.ellipse(((x - radius) * SS, (y - radius) * SS, (x + radius) * SS, (y + radius) * SS), fill=255)

    def arc(self, cx, cy, rx, ry, start, end, steps=40, turn=0.0):
        points = []
        for i in range(steps + 1):
            a = math.radians(start + (end - start) * i / steps)
            points.append(rotate(cx + rx * math.cos(a), cy + ry * math.sin(a), cx, cy, turn))
        self.line(points)

    def circle(self, cx, cy, radius):
        self.arc(cx, cy, radius, radius, 0, 360, steps=60)


def rotate(x, y, cx, cy, degrees):
    if not degrees:
        return (x, y)
    a = math.radians(degrees)
    dx, dy = x - cx, y - cy
    return (cx + dx * math.cos(a) - dy * math.sin(a), cy + dx * math.sin(a) + dy * math.cos(a))


def rounded_box(pen, cx, cy, w, h, r, turn=0.0, gap=None):
    """A rounded rectangle outline. `gap` = (x0, x1) leaves the bottom edge open there."""
    left, right, top, bottom = cx - w / 2, cx + w / 2, cy - h / 2, cy + h / 2
    def corner(ox, oy, start):
        return [rotate(ox + r * math.cos(math.radians(start + 90 * i / 8)), oy + r * math.sin(math.radians(start + 90 * i / 8)), cx, cy, turn) for i in range(9)]
    path = []
    path += corner(right - r, top + r, -90)
    path += corner(right - r, bottom - r, 0)
    if gap:
        pen.line(path + [rotate(gap[1], bottom, cx, cy, turn)])
        path = [rotate(gap[0], bottom, cx, cy, turn)]
    path += corner(left + r, bottom - r, 90)
    path += corner(left + r, top + r, 180)
    path.append(rotate(right - r, top, cx, cy, turn))
    pen.line(path)


def smile(pen, cx, cy, r=13):
    pen.circle(cx, cy, r)
    pen.dot(cx - r * 0.36, cy - r * 0.22, 1.5)
    pen.dot(cx + r * 0.36, cy - r * 0.22, 1.5)
    pen.arc(cx, cy + r * 0.08, r * 0.5, r * 0.46, 20, 160, steps=16)


def sparkle(pen, cx, cy, r=10):
    points = []
    for quarter in range(4):
        tip = math.radians(quarter * 90 - 90)
        nxt = math.radians(quarter * 90)
        ax, ay = cx + r * math.cos(tip), cy + r * math.sin(tip)
        bx, by = cx + r * math.cos(nxt), cy + r * math.sin(nxt)
        for i in range(10):   # sides curve in towards the middle
            t = i / 10
            qx, qy = cx + (ax - cx) * 0.12 + (bx - cx) * 0.12, cy + (ay - cy) * 0.12 + (by - cy) * 0.12
            points.append(((1 - t) ** 2 * ax + 2 * (1 - t) * t * qx + t * t * bx,
                           (1 - t) ** 2 * ay + 2 * (1 - t) * t * qy + t * t * by))
    pen.line(points, closed=True)


def typing(pen, cx, cy, w=38, h=20):
    rounded_box(pen, cx, cy, w, h, h / 2 - 0.5)
    for dx in (-8, 0, 8):
        pen.dot(cx + dx, cy, 1.6)


def at_sign(pen, cx, cy, r=12):
    pen.circle(cx, cy, r)
    pen.circle(cx, cy, r * 0.42)


def bubble(pen, cx, cy, w=56, h=36, turn=-5):
    bottom = cy + h / 2
    x0, x1 = cx - w * 0.30, cx - w * 0.08
    rounded_box(pen, cx, cy, w, h, 7, turn=turn, gap=(x0, x1))
    pen.line([rotate(x0, bottom, cx, cy, turn), rotate(x0 - 1, bottom + 9, cx, cy, turn), rotate(x1, bottom, cx, cy, turn)])
    pen.line([rotate(cx - w * 0.22, cy - 5, cx, cy, turn), rotate(cx + w * 0.22, cy - 5, cx, cy, turn)])
    pen.line([rotate(cx - w * 0.22, cy + 4, cx, cy, turn), rotate(cx + w * 0.10, cy + 4, cx, cy, turn)])


def plane(pen, cx, cy, s=17):
    nose = (cx + s, cy - s * 0.85)
    left = (cx - s, cy - s * 0.25)
    fold = (cx - s * 0.2, cy + s * 0.1)
    tail = (cx + s * 0.05, cy + s)
    pen.line([nose, left, fold, tail], closed=True)
    pen.line([fold, nose])


def bell(pen, cx, cy, s=12):
    dome = [(cx + s * 0.78 * math.cos(math.radians(a)), cy - s * 0.15 + s * 0.85 * math.sin(math.radians(a))) for a in range(180, 361, 12)]
    pen.line([(cx - s, cy + s * 0.62), (cx - s * 0.78, cy + s * 0.3)] + dome + [(cx + s * 0.78, cy + s * 0.3), (cx + s, cy + s * 0.62)], closed=True)
    pen.arc(cx, cy + s * 0.72, s * 0.3, s * 0.3, 10, 170, steps=10)
    pen.line([(cx, cy - s), (cx, cy - s * 1.15)])


def heart(pen, cx, cy, s=16):
    points = []
    for i in range(72):
        t = math.radians(i * 5)
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        points.append((cx + x * s / 16, cy - y * s / 17))
    pen.line(points, closed=True)


def doodles():
    pen = Pen()
    smile(pen, 32, 24)
    sparkle(pen, 104, 14)
    typing(pen, 130, 56)
    at_sign(pen, 190, 63)
    bubble(pen, 37, 124)
    plane(pen, 140, 116)
    bell(pen, 68, 180)
    heart(pen, 184, 190)
    for x, y in ((204, 24), (89, 67), (113, 152), (172, 142), (16, 168), (206, 118)):
        pen.dot(x, y, 1.6)
    return pen.image.resize((TILE, TILE), Image.LANCZOS)


def main():
    image = gradient()
    tile = doodles().point(lambda v: v * LINE_ALPHA // 255)
    white = Image.new('RGB', (TILE, TILE), (214, 240, 248))
    for y in range(0, H, TILE):
        for x in range(0, W, TILE):
            image.paste(white, (x, y), tile)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    image.save(OUT, 'JPEG', quality=88, subsampling=0, optimize=True)
    print(os.path.normpath(OUT), os.path.getsize(OUT), 'bytes')


if __name__ == '__main__':
    main()

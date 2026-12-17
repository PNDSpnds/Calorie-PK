#!/usr/bin/env python
"""Build the demo / test food photos for 热量PK (flat-illustration style, 1200x900 JPG, <=150KB).

Re-runnable:  python scripts/fixtures/build-fixtures.py [--preview DIR]

Outputs (scripts/fixtures/):
  food-salad.jpg     chicken salad bowl      -> Mock estimate "鸡胸肉沙拉 180"
  food-yogurt.jpg    yogurt + berries bowl   -> illustration only
  food-fruit.jpg     fruit plate             -> illustration only
  food-sandwich.jpg  club sandwich           -> illustration only
  food-noodles.jpg   beef noodle bowl        -> illustration only
  food-label.jpg     packaged food close-up with 营养成分表 -> Mock label "卤牛肉 268"

All illustrations are drawn from scratch with Pillow shapes (no photos, no watermarks).
The only text is on the packaging label of food-label.jpg, which is part of the scene.
"""
from __future__ import annotations

import argparse
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent

# logical canvas (4:3); drawn at 2x and downsampled for crisp anti-aliased edges
W, H, S = 1200, 900, 2
MAX_KB = 150

FONT_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"
FONT_REG = r"C:\Windows\Fonts\msyh.ttc"

INK = "#3E423B"
INK_SOFT = "#5E6259"


# ----------------------------------------------------------------------------- helpers
def X(v: float) -> int:
    return int(round(v * S))


def Wd(w: float) -> int:
    return max(1, int(round(w * S)))


def P(pts):
    return [(X(x), X(y)) for x, y in pts]


def rgba(hex_: str, a: int):
    h = hex_.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def capsule_pts(cx, cy, length, thick, angle_deg=0.0, n=14):
    a = math.radians(angle_deg)
    ux, uy = math.cos(a), math.sin(a)
    vx, vy = -uy, ux
    r = thick / 2.0
    half = max(0.0, length / 2.0 - r)
    pts = []
    for i in range(n + 1):
        t = -math.pi / 2 + math.pi * i / n
        pts.append((cx + ux * (half + r * math.cos(t)) + vx * r * math.sin(t),
                    cy + uy * (half + r * math.cos(t)) + vy * r * math.sin(t)))
    for i in range(n + 1):
        t = math.pi / 2 + math.pi * i / n
        pts.append((cx + ux * (-half + r * math.cos(t)) + vx * r * math.sin(t),
                    cy + uy * (-half + r * math.cos(t)) + vy * r * math.sin(t)))
    return pts


def leaf_pts(cx, cy, length, width, angle_deg=0.0, sharp=0.72, n=18):
    """A pointed-oval leaf/lettuce-blob outline, centred on (cx, cy)."""
    a = math.radians(angle_deg)
    ux, uy = math.cos(a), math.sin(a)
    vx, vy = -uy, ux
    hw = width / 2.0
    pts = []
    for i in range(n + 1):
        t = i / n
        w = hw * (math.sin(math.pi * t) ** sharp)
        pts.append((cx + ux * (t - 0.5) * length + vx * w, cy + uy * (t - 0.5) * length + vy * w))
    for i in range(n, -1, -1):
        t = i / n
        w = hw * (math.sin(math.pi * t) ** sharp)
        pts.append((cx + ux * (t - 0.5) * length - vx * w, cy + uy * (t - 0.5) * length - vy * w))
    return pts


def along(cx, cy, angle_deg, t, v=0.0):
    """Point at offset t along the axis, v across it."""
    a = math.radians(angle_deg)
    ux, uy = math.cos(a), math.sin(a)
    return (cx + ux * t - uy * v, cy + uy * t + ux * v)


class C:
    """Tiny scaled drawing surface (logical 1200x900 coords, 2x supersampled)."""

    def __init__(self, bg="#FFFFFF"):
        self.im = Image.new("RGB", (W * S, H * S), bg)
        self.d = ImageDraw.Draw(self.im, "RGBA")

    @classmethod
    def layer(cls):
        self = cls.__new__(cls)
        self.im = Image.new("RGBA", (W * S, H * S), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.im, "RGBA")
        return self

    # --- compositing
    def over(self, other: "C"):
        self.im = Image.alpha_composite(self.im.convert("RGBA"), other.im).convert("RGB")
        self.d = ImageDraw.Draw(self.im, "RGBA")

    def clip_circle(self, cx, cy, r):
        mask = Image.new("L", (W * S, H * S), 0)
        ImageDraw.Draw(mask).ellipse((X(cx - r), X(cy - r), X(cx + r), X(cy + r)), fill=255)
        self.im.putalpha(Image.composite(self.im.getchannel("A"), Image.new("L", mask.size, 0), mask))

    def clip_rrect(self, x0, y0, x1, y1, rad):
        mask = Image.new("L", (W * S, H * S), 0)
        ImageDraw.Draw(mask).rounded_rectangle((X(x0), X(y0), X(x1), X(y1)), radius=X(rad), fill=255)
        self.im.putalpha(Image.composite(self.im.getchannel("A"), Image.new("L", mask.size, 0), mask))

    def finish(self) -> Image.Image:
        return self.im.convert("RGB").resize((W, H), Image.Resampling.LANCZOS)

    # --- soft shadow
    def shadow(self, cx, cy, rx, ry, alpha=60, blur=18, color=(104, 80, 56)):
        layer = Image.new("RGBA", (W * S, H * S), (0, 0, 0, 0))
        ImageDraw.Draw(layer).ellipse((X(cx - rx), X(cy - ry), X(cx + rx), X(cy + ry)), fill=color + (alpha,))
        layer = layer.filter(ImageFilter.GaussianBlur(X(blur)))
        self.im = Image.alpha_composite(self.im.convert("RGBA"), layer).convert("RGB")
        self.d = ImageDraw.Draw(self.im, "RGBA")

    # --- primitives
    def ell(self, cx, cy, rx, ry=None, fill=None, outline=None, width=0):
        ry = rx if ry is None else ry
        self.d.ellipse((X(cx - rx), X(cy - ry), X(cx + rx), X(cy + ry)), fill=fill, outline=outline, width=Wd(width))

    def poly(self, pts, fill=None, outline=None, width=0):
        pp = P(pts)
        if fill is not None:
            self.d.polygon(pp, fill=fill)
        if outline is not None and width:
            self.d.line(pp + [pp[0]], fill=outline, width=Wd(width), joint="curve")

    def line(self, pts, fill, width, cap=True, alpha=None):
        col = rgba(fill, alpha) if alpha is not None else fill
        pp = P(pts)
        self.d.line(pp, fill=col, width=Wd(width), joint="curve")
        if cap:
            r = Wd(width) / 2.0
            for x, y in (pp[0], pp[-1]):
                self.d.ellipse((x - r, y - r, x + r, y + r), fill=col)

    def rrect(self, x0, y0, x1, y1, rad, fill=None, outline=None, width=0):
        self.d.rounded_rectangle((X(x0), X(y0), X(x1), X(y1)), radius=X(rad), fill=fill, outline=outline, width=Wd(width))

    def arc(self, cx, cy, rx, ry, start, end, fill, width, alpha=None):
        col = rgba(fill, alpha) if alpha is not None else fill
        self.d.arc((X(cx - rx), X(cy - ry), X(cx + rx), X(cy + ry)), start=start, end=end, fill=col, width=Wd(width))

    def text(self, xy, s, size, fill=INK, bold=False, anchor="mm"):
        font = ImageFont.truetype(FONT_BOLD if bold else FONT_REG, X(size))
        self.d.text((X(xy[0]), X(xy[1])), s, font=font, fill=fill, anchor=anchor)

    def capsule(self, cx, cy, length, thick, angle=0.0, fill=None, outline=None, width=0):
        self.poly(capsule_pts(cx, cy, length, thick, angle), fill=fill, outline=outline, width=width)

    def leaf(self, cx, cy, length, width, angle=0.0, fill=None, outline=None, ow=0):
        self.poly(leaf_pts(cx, cy, length, width, angle), fill=fill, outline=outline, width=ow)


def branch(c: C, x, y, dx, dy, s=1.0, color="#C9D8C2", bud="#F2C4A4"):
    """Soft decorative leaf sprig for the table (low contrast)."""
    a = math.degrees(math.atan2(dy, dx))
    c.line([(x, y), (x + dx, y + dy)], color, 5 * s)
    for i, t in enumerate((0.24, 0.44, 0.64, 0.84)):
        px, py = x + dx * t, y + dy * t
        side = 1 if i % 2 == 0 else -1
        c.leaf(px, py, 48 * s, 24 * s, angle=a + side * 52, fill=color)
    c.ell(x + dx, y + dy, 7 * s, fill=bud)


def table_dots(c: C, pts, color="#E9D2BC", r=6):
    for x, y in pts:
        c.ell(x, y, r, fill=color)


def plate_top(c: C, cx=600, cy=450, r=330):
    """Top-down white plate with a warm rim (used by salad / yogurt / fruit)."""
    c.shadow(cx + 12, cy + 30, r * 0.99, r * 0.94, alpha=72, blur=24)
    c.ell(cx, cy, r, fill="#FFFDF9")
    c.ell(cx, cy, r, outline="#EFE6D5", width=6)
    c.ell(cx, cy, r - 20, outline="#F6F0E4", width=3)
    c.ell(cx, cy, r - 48, fill="#FBF8F2")
    c.ell(cx, cy, r - 48, outline="#F1EADD", width=3)


# ----------------------------------------------------------------------------- food: salad
def food_salad():
    rng = random.Random(11)
    c = C("#F8EEDF")
    c.ell(600, 450, 432, fill="#E4ECDB")
    c.ell(600, 450, 432, outline="#D3DFC8", width=4)
    for i in range(30):
        a = math.radians(i * 360 / 30)
        c.ell(600 + 408 * math.cos(a), 450 + 408 * math.sin(a), 4.6, fill="#C9D8C0")
    branch(c, 66, 104, 78, -42, 1.0)
    branch(c, 1124, 806, -74, 40, 0.9)
    table_dots(c, [(106, 760), (1100, 120), (1090, 170)], "#EAD6C0", 6)

    # bowl
    c.shadow(614, 486, 326, 312, alpha=78, blur=26)
    c.ell(600, 450, 334, fill="#FFFDF9")
    c.ell(600, 450, 334, outline="#EFE5D3", width=7)
    c.ell(600, 450, 306, outline="#F5EFE2", width=3)
    c.ell(600, 450, 292, fill="#EFF4E8")

    # lettuce bed: outer ring, inner ring, centre fill
    c.ell(600, 450, 238, fill="#A6C286")
    rings = ((222, 16, 142, 66, 90), (166, 12, 122, 58, 90), (110, 8, 100, 50, 90))
    for r0, n, ln, wd, base in rings:
        for i in range(n):
            a = 360 * i / n + rng.uniform(-9, 9) + (r0 * 0.15)
            rad = math.radians(a)
            cx, cy = 600 + r0 * math.cos(rad), 450 + r0 * math.sin(rad)
            col = rng.choice(["#9DBB7C", "#8FB471", "#A9C68A", "#B7D09A", "#86AC6C", "#A3C081"])
            c.leaf(cx, cy, ln, wd, angle=a + 90 + rng.uniform(-22, 22), fill=col)
            # light vein
            c.line([along(cx, cy, a + 90, -ln * 0.32), along(cx, cy, a + 90, ln * 0.30)],
                   "#DCEAC6", 3, alpha=150)

    # ---- chicken strips: a fan of 6 grilled slices on the left / centre
    ang = -18
    for off in (-80, -48, -16, 16, 48, 80):
        cx, cy = 545 + 0.309 * off + 0 * 0.951, 372 + 0.951 * off
        c.capsule(cx + 4, cy + 6, 214, 60, ang, fill="#DDB77F")
        c.capsule(cx, cy, 214, 60, ang, fill="#F4D6AA")
        c.capsule(cx, cy, 200, 48, ang, fill="#F6DCB4")
        # grill marks across the strip
        for t in (-52, -2, 48):
            c.line([along(cx, cy, ang, t, -21), along(cx, cy, ang, t + 8, 21)], "#D6A165", 6, alpha=170)
        # highlight along the top edge
        c.line([along(cx, cy, ang, -62, -17), along(cx, cy, ang, 38, -17)], "#FCEFD8", 7, alpha=230)
        # tiny herb flecks
        for t in (-30, 26):
            c.ell(*along(cx, cy, ang, t, 4), 4, fill="#8FA984")

    # ---- cherry tomatoes
    def tomato(cx, cy, r):
        c.ell(cx + 4, cy + 6, r, fill=(120, 62, 44, 70))
        c.ell(cx, cy, r, fill="#E9634F")
        c.ell(cx + r * 0.10, cy + r * 0.12, r * 0.78, fill="#E45A47")
        c.ell(cx - r * 0.34, cy - r * 0.38, r * 0.30, r * 0.20, fill="#F9A189")
        c.ell(cx - r * 0.42, cy - r * 0.44, r * 0.12, r * 0.09, fill="#FDE0D2")
        # calyx (top-down little green star)
        for k in range(4):
            a = 45 + 90 * k
            c.leaf(cx, cy, r * 0.72, r * 0.26, angle=a, fill="#7C9473")
        c.ell(cx, cy, r * 0.13, fill="#5F7A58")

    tomato(772, 372, 38)
    tomato(800, 512, 35)
    tomato(712, 640, 37)
    tomato(438, 690, 32)

    # ---- cucumber slices
    def cucumber(cx, cy, r):
        c.ell(cx + 3, cy + 5, r, fill=(110, 90, 60, 60))
        c.ell(cx, cy, r, fill="#7FA568")
        c.ell(cx, cy, r * 0.88, fill="#CFE2AC")
        c.ell(cx, cy, r * 0.72, fill="#E9F2D2")
        for k in range(8):
            a = math.radians(k * 45 + 12)
            xx, yy = cx + r * 0.40 * math.cos(a), cy + r * 0.40 * math.sin(a)
            c.ell(xx, yy, r * 0.085, r * 0.06, fill="#FBFDF2")
            c.ell(xx, yy, r * 0.035, fill="#CFE2AC")
        c.ell(cx, cy, r * 0.16, fill="#F3F8E2")

    cucumber(478, 612, 44)
    cucumber(548, 676, 38)
    cucumber(410, 548, 38)

    # ---- corn cluster (top right)
    for i in range(22):
        a = rng.uniform(0, math.tau)
        rr = rng.uniform(0, 46)
        xx, yy = 752 + rr * math.cos(a), 318 + rr * math.sin(a) * 0.82
        c.ell(xx + 1.5, yy + 2.5, 10, 8.2, fill="#E3AB45")
        c.ell(xx, yy, 9.6, 7.8, fill=rng.choice(["#F6C95C", "#F2BE4C", "#FAD57A", "#F8CE68"]))
        c.ell(xx - 3, yy - 2.5, 3.2, 2.2, fill="#FCE7AE")

    # ---- microgreens + seeds on top
    for _ in range(9):
        a = rng.uniform(0, math.tau)
        rr = rng.uniform(60, 190)
        xx, yy = 610 + rr * math.cos(a) * 0.8, 450 + rr * math.sin(a) * 0.8
        c.leaf(xx, yy, rng.uniform(26, 38), rng.uniform(12, 17), angle=rng.uniform(0, 360), fill=rng.choice(["#6F8C66", "#83A277"]))
    for _ in range(16):
        a = rng.uniform(0, math.tau)
        rr = rng.uniform(40, 200)
        xx, yy = 610 + rr * math.cos(a), 450 + rr * math.sin(a)
        c.ell(xx, yy, rng.uniform(2.6, 4), rng.uniform(4, 5.6), fill=rng.choice(["#FCEFD0", "#F3D9A4", "#EFC98A"]),
              outline=None)

    # little oil / dressing droplets
    for xx, yy, rr in ((566, 598, 9), (602, 620, 7), (536, 634, 6)):
        c.ell(xx, yy, rr, fill="#F6E3B8", outline="#E9CC94", width=2)
        c.ell(xx - rr * 0.3, yy - rr * 0.35, rr * 0.3, fill="#FFF8E6")

    return c


# ----------------------------------------------------------------------------- food: yogurt
def food_yogurt():
    rng = random.Random(23)
    c = C("#FAE8DB")
    c.ell(600, 450, 430, fill="#FFF6EC")
    c.ell(600, 450, 430, outline="#F1DCC8", width=5)
    for i in range(28):
        a = math.radians(i * 360 / 28 + 6)
        c.ell(600 + 406 * math.cos(a), 450 + 406 * math.sin(a), 4.4, fill="#EACFBA")
    branch(c, 72, 110, 76, -40, 1.0)
    branch(c, 1120, 796, -72, 38, 0.9)
    table_dots(c, [(112, 780), (1092, 130)], "#F0D9C6", 6)

    # plate + bowl
    plate_top(c, 600, 450, 330)
    c.ell(600, 450, 268, fill="#EAD9C0")
    c.ell(600, 450, 262, fill="#FFF7E9")
    c.ell(600, 450, 262, outline="#EAD9C0", width=4)
    # yogurt swirl
    for rr, a0, a1, w in ((242, 20, 130, 10), (214, 200, 320, 9), (186, 30, 150, 8), (158, 210, 320, 8), (126, 10, 160, 8)):
        c.arc(600, 450, rr, rr, a0, a1, "#F2E3CB", w)
    # berry coulis swirl
    c.arc(600, 450, 238, 238, 26, 98, "#F5BFB8", 13)
    c.arc(600, 450, 210, 210, 208, 262, "#F5BFB8", 10, alpha=210)
    c.arc(600, 450, 238, 238, 240, 286, "#FFFDF8", 7)
    c.ell(600, 450, 120, fill="#FFFBF4")

    # ---- granola clusters (left / lower-left)
    for i in range(26):
        a = rng.uniform(0, math.tau)
        rr = rng.uniform(0, 132)
        xx, yy = 470 + rr * math.cos(a), 508 + rr * math.sin(a) * 0.9
        r = rng.uniform(9, 16)
        c.ell(xx + 2, yy + 3, r, r * 0.85, fill=(120, 88, 52, 70))
        c.ell(xx, yy, r, r * 0.86, fill=rng.choice(["#C99A62", "#B3824E", "#D8AD78", "#A97844", "#C08F58"]))
        c.ell(xx - r * 0.3, yy - r * 0.3, r * 0.34, r * 0.26, fill="#EBCB9E")
    # oat flakes
    for _ in range(13):
        a = rng.uniform(0, math.tau)
        rr = rng.uniform(20, 156)
        xx, yy = 476 + rr * math.cos(a), 506 + rr * math.sin(a)
        c.ell(xx, yy, rng.uniform(5, 8), rng.uniform(3, 4.4), fill="#E9C690")
    # extra granola scattered lower in the bowl
    for cx0, cy0, n in ((512, 632, 7), (700, 642, 7), (576, 606, 4)):
        for _ in range(n):
            a = rng.uniform(0, math.tau)
            rr = rng.uniform(0, 34)
            xx, yy = cx0 + rr * math.cos(a), cy0 + rr * math.sin(a) * 0.7
            r = rng.uniform(8, 13)
            c.ell(xx + 2, yy + 3, r, r * 0.85, fill=(120, 88, 52, 60))
            c.ell(xx, yy, r, r * 0.86, fill=rng.choice(["#C99A62", "#B3824E", "#D8AD78", "#A97844", "#C08F58"]))
            c.ell(xx - r * 0.3, yy - r * 0.3, r * 0.34, r * 0.26, fill="#EBCB9E")

    # ---- banana slices (top-left)
    def banana(cx, cy, r):
        c.ell(cx + 2, cy + 4, r, fill=(120, 100, 60, 50))
        c.ell(cx, cy, r, fill="#F8E6AC")
        c.ell(cx, cy, r, outline="#EFD184", width=5)
        c.ell(cx, cy, r * 0.62, outline="#F1D88F", width=4)
        for k in range(3):
            a = math.radians(90 + 120 * k)
            c.ell(cx + r * 0.2 * math.cos(a), cy + r * 0.2 * math.sin(a), 3.6, fill="#D9B46A")

    banana(545, 352, 40)
    banana(598, 330, 34)
    banana(490, 398, 32)

    # ---- strawberries (top right / right)
    def strawberry(cx, cy, r, rot=0.0):
        c.ell(cx + 3, cy + 4, r * 0.95, fill=(120, 70, 50, 60))
        # heart-ish body: circle + rounded point
        c.ell(cx, cy, r, r * 0.92, fill="#E85F5B")
        c.poly([(cx - r * 0.72, cy + r * 0.18), (cx + r * 0.72, cy + r * 0.18), (cx, cy + r * 1.24)], fill="#E85F5B")
        c.ell(cx, cy, r * 0.86, r * 0.78, fill="#EA655F")
        c.ell(cx - r * 0.34, cy - r * 0.3, r * 0.30, r * 0.20, fill="#F89C90")
        for k, (dx, dy) in enumerate(((-0.42, -0.08), (0.38, -0.12), (0.0, 0.26), (-0.46, 0.42), (0.46, 0.42), (0.0, 0.68))):
            c.ell(cx + dx * r, cy + dy * r, r * 0.10, r * 0.15, fill="#FBE6C2")
        # green calyx
        for k in range(5):
            a = -90 + (k - 2) * 36
            c.leaf(cx, cy - r * 0.82, r * 0.86, r * 0.36, angle=a, fill="#7C9473")
        c.ell(cx, cy - r * 0.86, r * 0.12, fill="#5F7A58")

    strawberry(752, 352, 40)
    strawberry(806, 420, 34)
    strawberry(720, 434, 30)
    strawberry(802, 502, 30)

    # ---- blueberries (centre / lower)
    for _ in range(15):
        a = rng.uniform(0, math.tau)
        rr = rng.uniform(0, 94)
        xx, yy = 636 + rr * math.cos(a), 566 + rr * math.sin(a) * 0.85
        r = rng.uniform(12, 16)
        c.ell(xx + 2, yy + 3, r, fill=(70, 70, 110, 60))
        c.ell(xx, yy, r, fill=rng.choice(["#5E6A9E", "#4F5B88", "#6874AC"]))
        c.ell(xx - r * 0.32, yy - r * 0.34, r * 0.30, r * 0.24, fill="#9AA5CF")
        c.ell(xx + r * 0.1, yy + r * 0.15, r * 0.32, fill="#3F4A70")
        c.ell(xx + r * 0.1, yy + r * 0.15, r * 0.16, fill="#2F3A5C")

    # ---- kiwi / green fruit slices? keep a couple of green grapes for colour balance
    for xx, yy, r in ((678, 392, 18), (700, 372, 16), (660, 372, 15)):
        c.ell(xx + 2, yy + 3, r, fill=(90, 100, 60, 60))
        c.ell(xx, yy, r, fill="#A9C86B")
        c.ell(xx - r * 0.3, yy - r * 0.32, r * 0.32, r * 0.24, fill="#D2E3A2")

    # ---- mint leaves
    for cx, cy, ln, wd, ang, col in ((582, 262, 54, 26, -40, "#7C9473"), (612, 252, 46, 22, 20, "#8FA984"),
                                     (590, 590, 44, 22, -140, "#7C9473")):
        c.leaf(cx, cy, ln, wd, angle=ang, fill=col)
        c.line([along(cx, cy, ang, -ln * 0.32), along(cx, cy, ang, ln * 0.30)], "#DCEAC6", 2.6, alpha=170)

    # ---- honey drizzle
    c.line([(520, 420), (560, 448), (605, 452), (648, 440), (676, 456)], "#E9B45C", 6, alpha=230)
    c.ell(676, 460, 7, fill="#E9B45C")
    c.ell(516, 418, 6, fill="#E9B45C")

    # ---- chia seeds
    for _ in range(28):
        a = rng.uniform(0, math.tau)
        rr = rng.uniform(30, 226)
        c.ell(600 + rr * math.cos(a), 450 + rr * math.sin(a), 3.4, 2.6, fill="#5A4A3A")

    # ---- spoon on the right
    c.shadow(1012, 566, 46, 220, alpha=45, blur=16)
    c.capsule(1012, 560, 360, 26, -4, fill="#D8C4A4")
    c.capsule(1012, 560, 340, 16, -4, fill="#EFE3CF")
    c.ell(1004, 392, 42, 58, fill="#E4D4BA")
    c.ell(1004, 392, 34, 48, fill="#F3E9D8")
    c.ell(1000, 380, 12, 16, fill="#FFFDF8")
    c.line([(990, 500), (996, 640)], "#FFF9EE", 5, alpha=160)

    # loose berries on the placemat
    for xx, yy, r in ((250, 720, 15), (222, 694, 13), (284, 748, 13)):
        c.ell(xx + 2, yy + 3, r, fill=(70, 70, 110, 60))
        c.ell(xx, yy, r, fill="#5E6A9E")
        c.ell(xx - r * 0.32, yy - r * 0.34, r * 0.3, r * 0.24, fill="#9AA5CF")
        c.ell(xx + 2, yy + 2, r * 0.3, fill="#3F4A70")
    c.leaf(246, 660, 38, 20, angle=-130, fill="#A9C8A2")

    return c


# ----------------------------------------------------------------------------- food: fruit plate
def food_fruit():
    rng = random.Random(37)
    c = C("#F4F1E4")
    c.ell(600, 450, 434, fill="#E8EFDF")
    c.ell(600, 450, 434, outline="#D5E0CA", width=4)
    for i in range(30):
        a = math.radians(i * 360 / 30 + 4)
        c.ell(600 + 412 * math.cos(a), 450 + 412 * math.sin(a), 4.6, fill="#CBDAC2")
    branch(c, 68, 108, 78, -42, 1.0)
    branch(c, 1126, 800, -74, 40, 0.9)
    table_dots(c, [(108, 776), (1096, 126)], "#DDE6D2", 6)

    plate_top(c, 600, 450, 334)

    # ---- orange slices (fanned, left)
    def orange(cx, cy, r):
        c.ell(cx + 3, cy + 5, r, fill=(110, 76, 48, 65))
        c.ell(cx, cy, r, fill="#F08A3C")
        c.ell(cx, cy, r * 0.86, fill="#F8B96B")
        c.ell(cx, cy, r * 0.80, fill="#F9C27A")
        c.ell(cx, cy, r * 0.74, fill="#F9B264")
        for k in range(8):
            a = math.radians(k * 45 + 10)
            c.line([(cx, cy), (cx + r * 0.72 * math.cos(a), cy + r * 0.72 * math.sin(a))], "#FDE3C0", 6)
        c.ell(cx, cy, r * 0.12, fill="#FDE3C0")
        for k in range(8):
            a = math.radians(k * 45 + 32)
            c.ell(cx + r * 0.45 * math.cos(a), cy + r * 0.45 * math.sin(a), r * 0.07, fill="#FBD9A6")
        c.arc(cx, cy, r * 0.94, r * 0.94, 200, 300, "#FBD9AE", 5, alpha=200)

    orange(455, 555, 76)
    orange(408, 452, 70)
    orange(482, 392, 64)

    # ---- kiwi slices
    def kiwi(cx, cy, r):
        c.ell(cx + 3, cy + 5, r, fill=(90, 100, 50, 65))
        c.ell(cx, cy, r, fill="#9DBB6E")
        c.ell(cx, cy, r * 0.90, fill="#C3DA8E")
        c.ell(cx, cy, r * 0.82, fill="#D3E4A2")
        for k in range(18):
            a = math.radians(k * 20 + 8)
            rr = r * 0.48
            c.ell(cx + rr * math.cos(a), cy + rr * math.sin(a), r * 0.055, r * 0.09, fill="#4A4438")
        c.ell(cx, cy, r * 0.24, fill="#FBF6E2")
        c.ell(cx, cy, r * 0.10, fill="#EFE6C4")

    kiwi(676, 482, 74)
    kiwi(760, 556, 62)

    # ---- green grapes (top right)
    c.line([(760, 292), (800, 250), (816, 228)], "#8A6A45", 8)
    c.leaf(808, 232, 46, 26, angle=-40, fill="#8FA984")
    for xx, yy, r in ((722, 300, 25), (768, 292, 24), (806, 320, 23), (696, 340, 23), (746, 344, 24),
                      (786, 368, 23), (726, 380, 23), (764, 404, 22), (706, 414, 20)):
        c.ell(xx + 3, yy + 4, r, fill=(80, 96, 56, 65))
        c.ell(xx, yy, r, fill=rng.choice(["#A9C86B", "#98B95C", "#B7D17C", "#A2C164"]))
        c.ell(xx - r * 0.32, yy - r * 0.34, r * 0.32, r * 0.24, fill="#D9E8B2")
        c.ell(xx - r * 0.38, yy - r * 0.42, r * 0.12, r * 0.10, fill="#F1F7DE")

    # ---- banana slices (top centre)
    def banana(cx, cy, r):
        c.ell(cx + 2, cy + 4, r, fill=(110, 92, 56, 55))
        c.ell(cx, cy, r, fill="#F8E6AC")
        c.ell(cx, cy, r, outline="#EFD184", width=5)
        c.ell(cx, cy, r * 0.62, outline="#F1D88F", width=4)
        for k in range(3):
            a = math.radians(90 + 120 * k)
            c.ell(cx + r * 0.2 * math.cos(a), cy + r * 0.2 * math.sin(a), 3.6, fill="#D9B46A")

    banana(594, 358, 38)
    banana(646, 386, 33)

    # ---- strawberries (bottom right)
    def strawberry(cx, cy, r):
        c.ell(cx + 3, cy + 4, r * 0.95, fill=(120, 70, 50, 60))
        c.ell(cx, cy, r, r * 0.92, fill="#E85F5B")
        c.poly([(cx - r * 0.72, cy + r * 0.18), (cx + r * 0.72, cy + r * 0.18), (cx, cy + r * 1.24)], fill="#E85F5B")
        c.ell(cx, cy, r * 0.86, r * 0.78, fill="#EA655F")
        c.ell(cx - r * 0.34, cy - r * 0.3, r * 0.30, r * 0.20, fill="#F89C90")
        for dx, dy in ((-0.42, -0.08), (0.38, -0.12), (0.0, 0.26), (-0.46, 0.42), (0.46, 0.42), (0.0, 0.68)):
            c.ell(cx + dx * r, cy + dy * r, r * 0.10, r * 0.15, fill="#FBE6C2")
        for k in range(5):
            a = -90 + (k - 2) * 36
            c.leaf(cx, cy - r * 0.82, r * 0.86, r * 0.36, angle=a, fill="#7C9473")
        c.ell(cx, cy - r * 0.86, r * 0.12, fill="#5F7A58")

    strawberry(650, 642, 42)
    strawberry(720, 660, 34)

    # ---- blueberries (lower left + scattered)
    for xx, yy, r in ((486, 640, 17), (518, 664, 15), (474, 672, 14), (510, 626, 13), (700, 600, 14), (746, 618, 13)):
        c.ell(xx + 2, yy + 3, r, fill=(70, 70, 110, 60))
        c.ell(xx, yy, r, fill=rng.choice(["#5E6A9E", "#4F5B88", "#6874AC"]))
        c.ell(xx - r * 0.32, yy - r * 0.34, r * 0.30, r * 0.24, fill="#9AA5CF")
        c.ell(xx + r * 0.1, yy + r * 0.15, r * 0.3, r * 0.24, fill="#3F4A70")

    # ---- mint sprig in the middle
    c.line([(612, 560), (628, 532), (646, 512)], "#7C9473", 5)
    for cx, cy, ln, wd, ang, col in ((610, 548, 44, 22, -150, "#7C9473"), (626, 528, 42, 20, -40, "#8FA984"),
                                     (644, 514, 40, 20, 10, "#7C9473")):
        c.leaf(cx, cy, ln, wd, angle=ang, fill=col)

    # loose fruit on the placemat (bottom left)
    c.leaf(236, 700, 46, 24, angle=-140, fill="#A9C8A2")
    c.ell(252, 726, 20, fill="#A9C86B")
    c.ell(246, 720, 7, 5, fill="#D9E8B2")

    return c


# ----------------------------------------------------------------------------- food: sandwich
def sandwich_stack(c: C, x0, x1, y_bottom, top_h=104):
    """A layered club-sandwich stack viewed from the cut side (flat shapes)."""
    mid = (x0 + x1) / 2
    w = x1 - x0
    y = y_bottom
    # soft cast shadow on the plate
    c.ell(mid + 6, y + 10, w * 0.52, 26, fill=(100, 74, 50, 70))
    # bottom bread
    c.rrect(x0 - 4, y - 66, x1 + 4, y + 8, 26, fill="#E5B97B")
    c.rrect(x0, y - 68, x1, y, 24, fill="#F2D29C")
    c.line([(x0 + 26, y - 12), (x1 - 26, y - 12)], "#E5B97B", 6, alpha=150)
    y -= 62
    # egg layer (wavy white + yolk bumps)
    c.rrect(x0 + 4, y - 44, x1 - 4, y + 4, 20, fill="#FFFDF8")
    for tx, ry in ((x0 + w * 0.24, 17), (x0 + w * 0.56, 15), (x0 + w * 0.82, 14)):
        c.ell(tx, y - 20, 34, ry, fill="#F7C75F")
        c.ell(tx - 10, y - 26, 12, 6, fill="#FCE3A6")
    y -= 40
    # ham / cheese layer
    c.rrect(x0 + 4, y - 28, x1 - 6, y + 2, 14, fill="#F3B995")
    c.poly([(x1 - 30, y - 30), (x1 + 42, y - 6), (x1 - 22, y + 4)], fill="#F7CA66")
    c.poly([(x0 + 4, y - 22), (x0 - 30, y - 4), (x0 + 14, y + 4)], fill="#F7CA66")
    y -= 24
    # tomato layer
    c.rrect(x0 + 6, y - 32, x1 - 6, y + 2, 16, fill="#E8664F")
    for i in range(5):
        tx = x0 + w * (0.16 + 0.17 * i)
        c.ell(tx, y - 15, 18, 10, fill="#F28B72")
        c.ell(tx, y - 15, 9, 5, fill="#F9B49E")
        c.ell(tx - 4, y - 17, 3, 2, fill="#FDE2D2")
    y -= 30
    # lettuce ruffle (scalloped edge peeking out of both sides)
    for i in range(11):
        tx = x0 + 6 + (w - 12) * i / 10
        c.ell(tx, y + 2 + (6 if i % 2 else 0), 26, 21, fill="#9DBB7C")
    for i in range(8):
        tx = x0 + 26 + (w - 52) * i / 7
        c.ell(tx, y - 2, 20, 15, fill="#B0CC92")
        c.line([(tx - 10, y + 2), (tx + 8, y - 3)], "#7FA568", 3, alpha=150)
    y -= 12
    # top bread: body + darker crust band on top
    c.rrect(x0 - 2, y - top_h + 4, x1 + 2, y + 6, 28, fill="#F2D29C")
    c.rrect(x0 - 5, y - top_h, x1 + 5, y - top_h + 40, 26, fill="#E5B97B")
    c.ell(mid, y - top_h + 12, w * 0.34, 12, fill="#EFC98D")
    c.line([(x0 + 34, y - top_h + 48), (x0 + 34 + w * 0.22, y - top_h + 48)], "#FBEBCF", 8, alpha=170)
    # sesame seeds on the top face
    for i in range(9):
        sx = x0 + w * (0.12 + 0.09 * i)
        sy = y - top_h + 58 + (14 if i % 2 else 0)
        c.ell(sx, sy, 7, 4, fill="#FFF6E2")
        c.ell(sx, sy + 1, 7, 2.4, fill="#E9CFA2")


def food_sandwich():
    rng = random.Random(51)
    c = C("#FBF0E0")
    c.ell(600, 470, 442, fill="#E7EEDF")
    for i in range(30):
        a = math.radians(i * 360 / 30)
        c.ell(600 + 420 * math.cos(a), 470 + 420 * math.sin(a), 4.6, fill="#D2DFC8")
    branch(c, 70, 104, 76, -40, 1.0)
    branch(c, 1128, 156, -72, -34, 0.9)
    table_dots(c, [(106, 790), (1100, 790)], "#E8D7C2", 6)

    # ---- plate (3/4 view ellipse)
    c.shadow(600, 720, 410, 74, alpha=64, blur=22)
    c.ell(600, 668, 408, 112, fill="#EFE6D5")
    c.ell(600, 658, 404, 108, fill="#FFFDF9")
    c.ell(600, 658, 404, 108, outline="#EFE6D5", width=5)
    c.ell(600, 658, 356, 84, fill="#FBF8F2")
    c.ell(600, 658, 356, 84, outline="#F2EBDD", width=3)

    # ---- orange juice glass (back left)
    c.shadow(268, 430, 66, 16, alpha=45, blur=12)
    c.capsule(292, 250, 190, 15, 14, fill="#F2A6A0")
    c.capsule(292, 250, 190, 15, 14, fill=None)
    c.poly([(224, 236), (318, 236), (306, 432), (236, 432)], fill="#F3F7F3")
    c.poly([(230, 300), (312, 300), (303, 424), (239, 424)], fill="#F8C97A")
    c.ell(271, 300, 41, 9, fill="#FBE3B0")
    c.line([(240, 260), (248, 410)], "#FFFFFF", 9, alpha=170)
    c.ell(271, 236, 47, 10, fill="#FFFFFF")
    c.ell(271, 236, 42, 7, fill="#FBE9C4")
    c.arc(271, 330, 31, 78, 130, 230, "#FBE3B0", 5, alpha=170)

    # ---- back sandwich stack (peeks above / right of the front one)
    sandwich_stack(c, 620, 906, 600)

    # ---- front sandwich stack
    sandwich_stack(c, 330, 700, 688)

    # ---- cherry tomato on a pick through the front stack
    c.line([(540, 430), (540, 372)], "#C9A36E", 6)
    c.ell(540, 356, 23, 22, fill="#E9634F")
    c.ell(532, 348, 8, 5, fill="#F9A189")
    for k in range(4):
        a = 45 + 90 * k
        c.leaf(540, 356, 22, 9, angle=a, fill="#7C9473")
    c.ell(540, 356, 4.5, fill="#5F7A58")

    # ---- small side salad on the plate (right front)
    c.ell(884, 720, 60, 24, fill=(100, 80, 55, 45))
    for cx, cy, ln, wd, ang, col in ((862, 690, 66, 34, -34, "#9DBB7C"), (884, 676, 62, 32, 26, "#B0CC92"),
                                     (898, 702, 58, 30, 80, "#8FB471"), (858, 718, 54, 28, -110, "#A3C081")):
        c.leaf(cx, cy, ln, wd, angle=ang, fill=col)
        c.line([along(cx, cy, ang, -ln * 0.3), along(cx, cy, ang, ln * 0.28)], "#DCEAC6", 3, alpha=160)
    c.ell(902, 676, 25, 22, fill="#E9634F")
    c.ell(895, 668, 9, 5.5, fill="#F9A189")
    for k in range(4):
        c.leaf(902, 676, 20, 8, angle=45 + 90 * k, fill="#7C9473")
    c.ell(890, 722, 20, 14, fill="#7FA568")
    c.ell(890, 722, 14, 9, fill="#CFE2AC")

    # ---- dip ramekin (front left)
    c.shadow(286, 742, 66, 16, alpha=50, blur=12)
    c.ell(286, 712, 64, 40, fill="#FFFDF9")
    c.ell(286, 712, 64, 40, outline="#EFE6D5", width=5)
    c.ell(286, 706, 52, 30, fill="#F7E7C4")
    c.ell(286, 706, 44, 24, fill="#F9EDD2")
    for xx, yy, rr, col in ((270, 700, 5, "#7C9473"), (296, 704, 4, "#E8664F"), (284, 714, 4, "#7C9473"),
                            (302, 694, 3.6, "#F2B48C"), (266, 714, 3.6, "#F2B48C")):
        c.ell(xx, yy, rr, fill=col)
    c.ell(262, 726, 6, 3, fill="#EFE6D5")

    # ---- fork (left of the plate)
    def fork(cx, cy, ang, length=190):
        c.shadow(cx + 8, cy + 12, 28, 96, alpha=42, blur=12)
        c.capsule(cx, cy, length, 17, ang, fill="#CBB89E")
        c.capsule(cx, cy, length - 20, 9, ang, fill="#EFE4D2")
        # head: a small rounded base + four tines
        hx, hy = along(cx, cy, ang, length / 2 + 16)
        c.capsule(hx, hy, 42, 30, ang, fill="#D6C4AA")
        for k in (-1, 0, 1, 2):
            tx, ty = along(hx, hy, ang, 38, (k - 0.5) * 9)
            c.capsule(tx, ty, 46, 8, ang, fill="#D6C4AA")

    fork(128, 690, -68, 200)

    # ---- loose leaves + seeds on the table
    c.leaf(1088, 700, 52, 26, angle=-30, fill="#A9C8A2")
    c.leaf(1062, 732, 40, 20, angle=-60, fill="#C9D8C2")
    for xx, yy in ((1020, 420), (1060, 392), (980, 760), (180, 440)):
        c.ell(xx, yy, 5, 3.4, fill="#E9C690")
    c.ell(1016, 420, 3, 2, fill="#F3D9A4")

    return c


# ----------------------------------------------------------------------------- food: beef noodles
def food_noodles():
    rng = random.Random(63)
    c = C("#F8E6D4")
    c.ell(600, 450, 438, fill="#FBF0E4")
    c.ell(600, 450, 438, outline="#F0DCC8", width=5)
    for i in range(30):
        a = math.radians(i * 360 / 30 + 3)
        c.ell(600 + 416 * math.cos(a), 450 + 416 * math.sin(a), 4.6, fill="#EDD3BC")
    branch(c, 66, 104, 76, -40, 1.0)
    branch(c, 1128, 800, -74, 40, 0.9)
    table_dots(c, [(106, 790), (1100, 116)], "#EBD6C2", 6)

    # ---- chopsticks (behind the bowl, right side)
    for off, col, hi in ((0, "#B9835A", "#D6A47C"), (26, "#A9744B", "#C99A72")):
        c.capsule(1036 + off * 0.4, 470 + off, 580, 17, -66, fill=col)
        c.line([along(1036 + off * 0.4, 470 + off, -66, -230, -4), along(1036 + off * 0.4, 470 + off, -66, 210, -4)], hi, 5, alpha=170)

    # ---- bowl
    c.shadow(614, 488, 326, 314, alpha=78, blur=26)
    c.ell(600, 450, 336, fill="#FFFDF9")
    c.ell(600, 450, 336, outline="#EADFCB", width=7)
    c.ell(600, 450, 306, fill="#F6EFE3")
    c.ell(600, 450, 298, fill="#FBF5EC")
    c.ell(600, 450, 284, fill="#D9864A")
    c.ell(600, 450, 272, fill="#D9864A")
    c.ell(600, 450, 284, outline="#C5753C", width=6)
    # broth sheen
    for rr, a0, a1, w, col, al in ((244, 196, 260, 14, "#E8A15E", 130), (214, 20, 70, 16, "#E8A15E", 110),
                                   (252, 300, 340, 12, "#F0B274", 90)):
        c.arc(600, 450, rr, rr, a0, a1, col, w, alpha=al)

    # ---- noodles layer (clipped to the soup circle)
    nl = C.layer()
    strands = [
        (300, 30, 150, 20), (342, 28, 150, 160), (386, 34, 140, 300), (430, 26, 160, 80),
        (474, 32, 140, 220), (520, 30, 150, 10), (566, 34, 140, 140), (612, 28, 160, 260),
        (286, 24, 134, 100), (648, 30, 150, 40),
    ]
    for base_y, amp, period, phase in strands:
        pts = []
        for i in range(0, 31):
            x = 352 + i * 17
            y = base_y + amp * math.sin((x - 352) / period * math.tau + phase) + (base_y - 450) * 0.06
            pts.append((x, y))
        nl.line([(x + 4, y + 5) for x, y in pts], "#B9743A", 18, alpha=200)
        nl.line(pts, "#F8E2A6", 14)
        nl.line([(x, y - 3) for x, y in pts], "#FDF0CC", 4, alpha=170)
    nl.clip_circle(600, 450, 280)
    c.over(nl)

    # ---- bok choy (top-left and bottom-left)
    def bokchoy(cx, cy, ang):
        # pale stem base
        c.capsule(*along(cx, cy, ang, 26), 110, 34, ang, fill="#EEF2DC")
        c.capsule(*along(cx, cy, ang, 40), 90, 20, ang, fill="#F8FAEE")
        for da, col in ((-34, "#7C9473"), (0, "#8FA984"), (34, "#6F8C66")):
            lx, ly = along(cx, cy, ang, -44, (da) * 0.5)
            c.leaf(lx, ly, 122, 54, angle=ang - 180 + da, fill=col)
            c.line([along(lx, ly, ang - 180 + da, -40), along(lx, ly, ang - 180 + da, 44)], "#DCEAC6", 4, alpha=160)

    bokchoy(492, 344, 128)
    bokchoy(470, 600, 150)

    # ---- beef slices (right half)
    def beef(cx, cy, length, thick, ang):
        c.capsule(cx + 4, cy + 6, length, thick, ang, fill=(90, 58, 36, 110))
        c.capsule(cx, cy, length, thick, ang, fill="#8E5B3C")
        c.capsule(cx, cy, length - 10, thick - 10, ang, fill="#9A6644")
        # marbling
        for t, v in ((-30, -8), (0, 6), (30, -4), (-6, 14), (18, -18)):
            p0 = along(cx, cy, ang, t, v)
            p1 = along(cx, cy, ang, t + 26, v + 8)
            c.line([p0, p1], "#C08A60", 5, alpha=190)
        c.line([along(cx, cy, ang, -length * 0.28, -thick * 0.28), along(cx, cy, ang, length * 0.22, -thick * 0.28)], "#D6A57E", 6, alpha=150)

    beef(762, 356, 172, 78, 16)
    beef(812, 452, 160, 72, 34)
    beef(748, 552, 168, 76, -8)
    beef(676, 640, 140, 62, 26)

    # ---- egg half (centre-left, on top of noodles)
    c.ell(566, 478, 62, 48, fill=(100, 60, 40, 80))
    c.ell(562, 472, 62, 48, fill="#FFFDF8")
    c.ell(562, 472, 46, 34, fill="#FDF8EC")
    c.ell(560, 470, 32, 26, fill="#F7C75F")
    c.ell(550, 460, 12, 8, fill="#FCE3A6")
    c.ell(572, 482, 14, 8, fill="#EFB64B")

    # ---- scallions
    for xx, yy, r in ((690, 300, 8), (736, 318, 7), (782, 300, 7), (700, 420, 7), (800, 540, 8), (826, 600, 7),
                      (650, 700, 8), (700, 690, 7), (560, 662, 7), (494, 668, 8), (446, 500, 7), (510, 280, 7),
                      (620, 330, 6), (860, 420, 7)):
        c.ell(xx, yy, r, fill="#8FA984")
        c.ell(xx, yy, r * 0.5, fill="#DCEAC6")

    # ---- chili oil + sesame
    for _ in range(14):
        a = rng.uniform(0, math.tau)
        rr = rng.uniform(60, 250)
        xx, yy = 600 + rr * math.cos(a), 450 + rr * math.sin(a) * 0.92
        c.ell(xx, yy, rng.uniform(4, 8), rng.uniform(3, 5), fill=rng.choice(["#F08A4B", "#E8703C", "#F6A45C"]), )
        c.ell(xx, yy, rng.uniform(1.4, 2.4), fill="#FBD9A8")
    for _ in range(16):
        a = rng.uniform(0, math.tau)
        rr = rng.uniform(40, 240)
        c.ell(600 + rr * math.cos(a), 450 + rr * math.sin(a), 2.8, 4, fill="#F8EBC8")

    # ---- steam curls (soft, above the bowl)
    for cx, cy, s in ((520, 150, 1.0), (600, 120, 1.15), (682, 156, 0.9)):
        pts = [(cx + 12 * s * math.sin(i * 0.9), cy - i * 7 * s) for i in range(5)]
        c.line(pts, "#F3D9C2", 7 * s, alpha=170)

    return c


# ----------------------------------------------------------------------------- food: label close-up
def food_label():
    rng = random.Random(71)
    c = C("#FAEEDF")
    c.ell(600, 470, 446, fill="#E7EEDF")
    for i in range(30):
        a = math.radians(i * 360 / 30 + 5)
        c.ell(600 + 424 * math.cos(a), 470 + 424 * math.sin(a), 4.6, fill="#D2DFC8")
    branch(c, 64, 112, 76, -40, 1.0)
    branch(c, 1132, 810, -76, 40, 0.9)
    table_dots(c, [(96, 760), (1104, 120)], "#E8D7C2", 6)

    # ---- pouch
    c.shadow(614, 818, 300, 30, alpha=70, blur=18)
    c.rrect(326, 74, 874, 812, 44, fill="#FBF3E3")
    # side shade + highlight
    c.rrect(760, 120, 868, 800, 36, fill=(238, 226, 204, 150))
    c.rrect(346, 96, 366, 790, 10, fill=(255, 252, 244, 180))
    # top seal band (sage) with zig-zag lower edge
    c.rrect(326, 74, 874, 160, 44, fill="#A9C8A2")
    c.rrect(326, 120, 874, 164, 0, fill="#A9C8A2")
    zig = [(330, 164)]
    for i in range(1, 21):
        xx = 330 + (870 - 330) * i / 20
        zig.append((xx, 164 + (11 if i % 2 else 0)))
    zig.append((870, 164))
    zig += [(870, 150), (330, 150)]
    c.poly(zig, fill="#A9C8A2")
    # tear notches
    c.poly([(326, 180), (350, 194), (326, 208)], fill="#FAEEDF")
    c.poly([(874, 180), (850, 194), (874, 208)], fill="#FAEEDF")
    # brand on seal band
    c.leaf(432, 112, 36, 20, angle=-30, fill="#F6F1E2")
    c.line([(420, 126), (432, 112), (440, 118)], "#F6F1E2", 5)
    c.text((466, 114), "轻食小铺", 27, fill="#FFFDF6", bold=True, anchor="lm")
    c.text((800, 114), "即食 · 五香", 21, fill="#F6F1E2", anchor="rm")
    # seal ribbing lines
    for xx in range(350, 856, 34):
        c.line([(xx, 84), (xx, 100)], "#93B28C", 5, alpha=160)

    # ---- product name
    c.text((600, 214), "卤牛肉", 62, fill="#3E423B", bold=True)
    c.text((600, 262), "五香卤味 · 高蛋白 · 即食", 23, fill="#7A7E74")
    c.line([(470, 282), (730, 282)], "#E3D6C0", 3)

    # ---- nutrition label panel
    px0, py0, px1, py1 = 388, 300, 812, 712
    c.rrect(px0 + 4, py0 + 5, px1 + 4, py1 + 5, 18, fill=(120, 96, 66, 40))
    c.rrect(px0, py0, px1, py1, 18, fill="#FFFDF8", outline="#E3D6C0", width=4)
    c.text((600, 338), "营养成分表", 40, fill="#3E423B", bold=True)
    c.line([(416, 374), (784, 374)], "#3E423B", 4)
    # header row
    cols = (430, 612, 744)
    c.text((cols[0], 398), "项目", 23, fill="#4A4D47", bold=True, anchor="lm")
    c.text((cols[1], 398), "每100克", 23, fill="#4A4D47", bold=True, anchor="mm")
    c.text((cols[2], 398), "NRV%", 23, fill="#4A4D47", bold=True, anchor="mm")
    c.line([(416, 418), (784, 418)], "#B9B2A4", 3)
    rows = [("能量", "1120千焦", "13%"), ("蛋白质", "26.0克", "43%"), ("脂肪", "5.2克", "9%"),
            ("碳水化合物", "3.1克", "1%"), ("钠", "480毫克", "24%")]
    y = 446
    for i, (a, b, d) in enumerate(rows):
        c.text((cols[0], y), a, 24, fill="#3E423B", anchor="lm")
        c.text((cols[1], y), b, 24, fill="#3E423B", anchor="mm")
        c.text((cols[2], y), d, 24, fill="#3E423B", anchor="mm")
        y += 44
        c.line([(416, y - 22), (784, y - 22)], "#EFE9DC", 3 if i < 4 else 0)
    c.line([(416, 660), (784, 660)], "#B9B2A4", 3)
    c.line([(416, 676), (784, 676)], "#3E423B", 4)

    # ---- bottom row: barcode + net weight
    c.rrect(398, 732, 566, 792, 8, fill="#FFFDF8", outline="#E3D6C0", width=3)
    bx = 412
    while bx < 552:
        wbar = rng.choice([3, 3, 4, 5, 7])
        c.rrect(bx, 742, bx + wbar, 782, 1, fill="#3E423B")
        bx += wbar + rng.choice([4, 5, 6, 8])
    c.text((600, 760), "净含量：200克", 25, fill="#3E423B", bold=True, anchor="lm")
    c.text((600, 792), "配料：牛肉、食用盐、香辛料、白砂糖", 17, fill="#8A8D83", anchor="lm")

    # ---- props on the table: a sprig + cherry tomatoes + a couple of seeds
    c.shadow(196, 800, 42, 12, alpha=50, blur=10)
    c.ell(196, 786, 38, 34, fill="#E9634F")
    c.ell(185, 774, 12, 7, fill="#F9A189")
    for k in range(4):
        c.leaf(196, 786, 32, 12, angle=45 + 90 * k, fill="#7C9473")
    c.ell(196, 786, 6, fill="#5F7A58")
    c.ell(252, 812, 25, 22, fill="#E9634F")
    c.ell(245, 804, 8, 5, fill="#F9A189")
    for k in range(4):
        c.leaf(252, 812, 22, 9, angle=45 + 90 * k, fill="#7C9473")
    c.ell(252, 812, 4.5, fill="#5F7A58")

    c.leaf(1072, 760, 56, 28, angle=-32, fill="#A9C8A2")
    c.leaf(1042, 792, 44, 22, angle=-66, fill="#C9D8C2")
    for xx, yy in ((1044, 700), (1082, 676), (1016, 716)):
        c.ell(xx, yy, 6, 4, fill="#E9C690")

    return c


# ----------------------------------------------------------------------------- build
SCENES = [
    ("food-salad.jpg", food_salad),
    ("food-yogurt.jpg", food_yogurt),
    ("food-fruit.jpg", food_fruit),
    ("food-sandwich.jpg", food_sandwich),
    ("food-noodles.jpg", food_noodles),
    ("food-label.jpg", food_label),
]


def save_jpg(im: Image.Image, path: Path, max_kb: int = MAX_KB) -> int:
    """Save as progressive JPEG, stepping quality down until the file fits the budget."""
    best = None
    for q in (92, 90, 88, 86, 84, 82, 80, 78, 75, 72, 68):
        tmp = path.with_suffix(".tmp.jpg")
        im.save(tmp, "JPEG", quality=q, optimize=True, progressive=True, subsampling=1)
        size = tmp.stat().st_size
        best = (tmp, size, q)
        if size <= max_kb * 1024:
            break
    tmp, size, q = best
    tmp.replace(path)
    return q


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", type=Path, default=None, help="write a contact sheet + copies here")
    args = ap.parse_args()

    out = HERE
    results = []
    for name, fn in SCENES:
        c = fn()
        im = c.finish()
        path = out / name
        q = save_jpg(im, path)
        results.append((name, path.stat().st_size, q))
        print(f"  {name:20s} {path.stat().st_size/1024:6.1f}KB  q={q}  {im.size[0]}x{im.size[1]}")

    if args.preview:
        args.preview.mkdir(parents=True, exist_ok=True)
        sheet = Image.new("RGB", (3 * 480, 2 * 360), (246, 245, 241))
        for i, (name, _, _) in enumerate(results):
            im = Image.open(out / name).resize((480, 360), Image.Resampling.LANCZOS)
            sheet.paste(im, ((i % 3) * 480, (i // 3) * 360))
        sheet.save(args.preview / "fixtures-contact.png")
        print(f"  preview: {args.preview / 'fixtures-contact.png'}")


if __name__ == "__main__":
    main()

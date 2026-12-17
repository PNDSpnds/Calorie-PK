#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build every icon asset from `app-icon-source.webp` (the user-designated icon).

Zero hand-drawn redesign: everything is derived from the 820x820 source:
  * full-bleed square PNGs (app-icon-1024/512/192) = source resized;
  * Android legacy mipmaps + round mipmaps = source resized / circular crop;
  * adaptive-icon foreground (432x432) = background gradient reconstructed from the
    source + flame artwork extracted from the source, re-centred and scaled so it
    lives inside the 66dp safe circle of the 108dp adaptive canvas;
  * ic_launcher_background color = warm cream sampled from the source.

Usage (from anywhere; needs Pillow + numpy):
  python build-icons.py [--preview DIR]

Re-run after replacing app-icon-source.webp to regenerate everything.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
SRC = HERE / "app-icon-source.webp"
ANDROID = HERE / "android"

# Android legacy launcher icon sizes (px) per density bucket.
MIPMAPS = {
    "mdpi": 48,
    "hdpi": 72,
    "xhdpi": 96,
    "xxhdpi": 144,
    "xxxhdpi": 192,
}

# Adaptive icon geometry (px on the 432x432 foreground canvas):
# 108dp canvas / 72dp visible mask / 66dp safe circle -> 264px safe diameter.
ADAPTIVE_CANVAS = 432
SAFE_DIAMETER = 264
# Artwork height inside the safe circle (2px breathing room top+bottom).
ART_HEIGHT = 260
SS = 4  # supersampling factor for masks / compositing

# White-ish warm background pixels used to fit the gradient (r>=g>=b, light).
BG_MIN = (228, 195, 160)  # (r, g, b) lower bounds for a pixel to count as background
POLY_DEGREE = 3
# Alpha extraction: distance-from-background ramp.
D_LO = 10.0
D_REF = 140.0


def load_source() -> Image.Image:
    if not SRC.exists():
        sys.exit(f"source icon missing: {SRC}")
    im = Image.open(SRC).convert("RGB")
    return im


def fit_background(arr: np.ndarray) -> np.ndarray:
    """Fit a smooth 2D polynomial to the warm background, per channel.

    Returns the reconstructed background (float32 HxWx3) covering the whole image,
    so the artwork can be cleanly separated from the cream->peach gradient.
    """
    h, w, _ = arr.shape
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    bgmask = (r >= g - 2) & (g >= b - 2) & (r > BG_MIN[0]) & (g > BG_MIN[1]) & (b > BG_MIN[2])
    ys, xs = np.nonzero(bgmask)
    # subsample for speed
    step = max(1, len(xs) // 60000)
    ys, xs = ys[::step], xs[::step]
    xn = xs.astype(np.float64) / (w - 1) * 2.0 - 1.0
    yn = ys.astype(np.float64) / (h - 1) * 2.0 - 1.0
    terms = [np.ones_like(xn), xn, yn, xn * xn, xn * yn, yn * yn]
    if POLY_DEGREE >= 3:
        terms += [xn**3, xn * xn * yn, xn * yn * yn, yn**3]
    A = np.stack(terms, axis=1)
    gy, gx = np.mgrid[0:h, 0:w]
    MX = gx.astype(np.float64) / (w - 1) * 2.0 - 1.0
    MY = gy.astype(np.float64) / (h - 1) * 2.0 - 1.0
    M = [np.ones_like(MX), MX, MY, MX * MX, MX * MY, MY * MY]
    if POLY_DEGREE >= 3:
        M += [MX**3, MX * MX * MY, MX * MY * MY, MY**3]
    out = np.empty((h, w, 3), dtype=np.float64)
    for c in range(3):
        vals = arr[..., c][ys, xs].astype(np.float64)
        coef, *_ = np.linalg.lstsq(A, vals, rcond=None)
        pred = sum(coef[i] * M[i] for i in range(len(M)))
        out[..., c] = pred
    resid = np.abs(out[bgmask] - arr[bgmask]).mean()
    print(f"  background fit: {int(bgmask.sum())} px, mean abs residual {resid:.2f} (0-255)")
    return out.astype(np.float32)


def extract_artwork(arr: np.ndarray, bg: np.ndarray) -> Image.Image:
    """Separate the teal flame + orange arrows from the gradient -> RGBA image."""
    dist = np.linalg.norm(arr - bg, axis=2)
    alpha = np.clip((dist - D_LO) / (D_REF - D_LO), 0.0, 1.0)
    # Un-mix the background from anti-aliased edge pixels: obs = a*art + (1-a)*bg
    a = np.clip(alpha, 0.06, 1.0)[..., None]
    art = (arr - (1.0 - a) * bg) / a
    art = np.clip(art, 0.0, 255.0)
    art = np.where(alpha[..., None] > 0.985, arr, art)
    alpha = np.where(alpha < 0.02, 0.0, alpha)
    rgba = np.dstack([art, alpha * 255.0]).round().astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def artwork_bbox(art: Image.Image) -> tuple[int, int, int, int]:
    a = np.asarray(art)[..., 3]
    ys, xs = np.nonzero(a > 128)
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def fit_square(im: Image.Image, size: int) -> Image.Image:
    """Resize the 820x820 source to a square `size` (high quality Lanczos)."""
    if im.size == (size, size):
        return im.copy()
    return im.resize((size, size), Image.Resampling.LANCZOS)


def circle_icon(src: Image.Image, size: int) -> Image.Image:
    """Circular crop of the source with transparent corners (supersampled)."""
    big = size * SS
    base = src.resize((big, big), Image.Resampling.LANCZOS).convert("RGBA")
    mask = Image.new("L", (big, big), 0)
    d = ImageDraw.Draw(mask)
    d.ellipse((0, 0, big - 1, big - 1), fill=255)
    base.putalpha(mask)
    return base.resize((size, size), Image.Resampling.LANCZOS)


def rounded_icon(src: Image.Image, size: int, radius_ratio: float = 0.225) -> Image.Image:
    """Rounded-square crop of the source with transparent corners (supersampled)."""
    big = size * SS
    base = src.resize((big, big), Image.Resampling.LANCZOS).convert("RGBA")
    mask = Image.new("L", (big, big), 0)
    d = ImageDraw.Draw(mask)
    rad = int(round(big * radius_ratio))
    d.rounded_rectangle((0, 0, big - 1, big - 1), radius=rad, fill=255)
    base.putalpha(mask)
    return base.resize((size, size), Image.Resampling.LANCZOS)


def build_adaptive_foreground(
    src: Image.Image, bg_float: np.ndarray, art: Image.Image, bbox: tuple[int, int, int, int]
) -> Image.Image:
    """432x432 full-bleed adaptive foreground: source gradient + re-centred artwork.

    The visible mask is 72/108 of the canvas and the safe circle is 66/108, so the
    artwork (60% x 80% of the source) is shrunk to ~ART_HEIGHT px and centred; the
    warm cream->peach gradient is reconstructed from the source as the full-bleed
    backdrop.  Any launcher mask (circle / squircle / rounded square) then shows the
    same composition as the user's source icon, with nothing clipped.
    """
    big = ADAPTIVE_CANVAS * SS
    bg_img = Image.fromarray(np.clip(bg_float, 0, 255).round().astype(np.uint8), "RGB")
    canvas = bg_img.resize((big, big), Image.Resampling.LANCZOS).convert("RGBA")

    x0, y0, x1, y1 = bbox
    art_h = y1 - y0
    s = (ART_HEIGHT * SS) / art_h
    art_w = art.size[0]
    scaled = art.resize((int(round(art_w * s)), int(round(art.size[1] * s))), Image.Resampling.LANCZOS)
    # centre the *artwork* (not the 820 frame) on the canvas centre
    cx, cy = (x0 + x1) / 2.0, (y0 + y1) / 2.0
    ox = int(round(big / 2.0 - cx * s))
    oy = int(round(big / 2.0 - cy * s))
    canvas.alpha_composite(scaled, (ox, oy))
    return canvas.resize((ADAPTIVE_CANVAS, ADAPTIVE_CANVAS), Image.Resampling.LANCZOS).convert("RGB")


def save_png(im: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, "PNG", optimize=True)


def write_android_xml(bg_hex: str) -> None:
    values = ANDROID / "values"
    values.mkdir(parents=True, exist_ok=True)
    (values / "ic_launcher_background.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<resources>\n'
        f'    <color name="ic_launcher_background">{bg_hex}</color>\n'
        '</resources>\n',
        encoding="utf-8",
    )
    anydpi = ANDROID / "mipmap-anydpi-v26"
    anydpi.mkdir(parents=True, exist_ok=True)
    adaptive = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <background android:drawable="@color/ic_launcher_background" />\n'
        '    <foreground android:drawable="@drawable/ic_launcher_foreground" />\n'
        '</adaptive-icon>\n'
    )
    (anydpi / "ic_launcher.xml").write_text(adaptive, encoding="utf-8")
    (anydpi / "ic_launcher_round.xml").write_text(adaptive, encoding="utf-8")


def make_previews(src: Image.Image, fg: Image.Image, bg_hex: str, preview_dir: Path) -> None:
    """Contact sheet to eyeball the result (not shipped in the repo)."""
    preview_dir.mkdir(parents=True, exist_ok=True)
    bg = tuple(int(bg_hex[i : i + 2], 16) for i in (1, 3, 5))
    W, H = 1600, 780
    sheet = Image.new("RGB", (W, H), (246, 245, 241))
    d = ImageDraw.Draw(sheet)

    def paste(img: Image.Image, x: int, y: int) -> None:
        sheet.paste(img, (x, y), img if img.mode == "RGBA" else None)

    # 1) source, straight resize at 192 and 48
    s192 = fit_square(src, 192)
    paste(s192, 30, 60)
    d.text((30, 36), "source 192 (legacy square)", fill=(47, 51, 45))
    paste(fit_square(src, 48), 250, 80)
    paste(fit_square(src, 96), 250, 140)
    d.text((250, 36), "48 / 96 legacy", fill=(47, 51, 45))

    # 2) round
    paste(circle_icon(src, 192), 380, 60)
    paste(circle_icon(src, 72), 610, 80)
    paste(circle_icon(src, 48), 610, 170)
    d.text((380, 36), "round 192 / 72 / 48", fill=(47, 51, 45))

    # 3) logo
    paste(rounded_icon(src, 192), 720, 60)
    d.text((720, 36), "logo.png 512 (rounded)", fill=(47, 51, 45))

    # 4) adaptive foreground as-is (432 -> 216 preview)
    fg_half = fg.resize((216, 216), Image.Resampling.LANCZOS)
    paste(fg_half, 30, 330)
    d.text((30, 306), "adaptive foreground 432 (full-bleed)", fill=(47, 51, 45))

    # 5) adaptive preview: circle mask + squircle mask + rounded-square mask
    def masked(mask_kind: str, out: int) -> Image.Image:
        """Preview how a launcher mask shows the adaptive icon: only the central
        72/108 of the foreground layer is visible (and the layer is scaled to the
        72dp equivalent of the requested icon size)."""
        big = out * SS
        base = fg.resize((big, big), Image.Resampling.LANCZOS).convert("RGBA")
        vis = int(round(big * 72 / 108))
        off = (big - vis) // 2
        m = Image.new("L", (big, big), 0)
        md = ImageDraw.Draw(m)
        if mask_kind == "circle":
            md.ellipse((off, off, off + vis - 1, off + vis - 1), fill=255)
        elif mask_kind == "squircle":
            md.rounded_rectangle((off, off, off + vis - 1, off + vis - 1), radius=int(vis * 0.42), fill=255)
        else:
            md.rounded_rectangle((off, off, off + vis - 1, off + vis - 1), radius=int(vis * 0.20), fill=255)
        base.putalpha(m)
        return base.crop((off, off, off + vis, off + vis)).resize((out, out), Image.Resampling.LANCZOS)

    x = 300
    for kind in ("circle", "squircle", "rounded"):
        d.text((x, 306), f"{kind} mask", fill=(47, 51, 45))
        for out in (192, 96, 48):
            paste(masked(kind, out), x, 330 if out == 192 else 330 + (192 - out) // 2)
            x += out + 12
        x += 24

    # 6) adaptive on a dark launcher-ish backdrop to check mask edges
    strip = Image.new("RGB", (W, 160), (30, 32, 30))
    for i, kind in enumerate(("circle", "squircle", "rounded")):
        strip.paste(masked(kind, 96), (40 + i * 120, 32), masked(kind, 96))
    sheet.paste(strip, (0, 600))
    d.text((40, 580), "adaptive masks on dark backdrop", fill=(47, 51, 45))
    sheet.save(preview_dir / "icon-preview.png")
    # 3x zoom of the foreground artwork to inspect edge extraction quality
    fg.crop((96, 70, 336, 360)).resize((480, 580), Image.Resampling.LANCZOS).save(preview_dir / "foreground-zoom.png")
    print(f"  preview: {preview_dir / 'icon-preview.png'}")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", type=Path, default=None, help="directory for a contact-sheet preview")
    args = ap.parse_args()

    src = load_source()
    arr = np.asarray(src).astype(np.float32)
    print("source:", SRC.name, src.size)

    bg = fit_background(arr)
    art = extract_artwork(arr, bg)
    bbox = artwork_bbox(art)
    print(f"  artwork bbox: {bbox} (w={bbox[2]-bbox[0]}, h={bbox[3]-bbox[1]})")

    # --- sample the warm cream background colour used for the adaptive background layer
    bg_center = bg[410, 410]
    bg_mean = bg[(arr[..., 0] > 230) & (arr[..., 1] > 200) & (arr[..., 2] > 170)].mean(axis=0)
    bg_hex = "#%02X%02X%02X" % tuple(int(round(v)) for v in bg_center)
    mean_hex = "#%02X%02X%02X" % tuple(int(round(min(255.0, max(0.0, v)))) for v in bg_mean)
    print(f"  background sample: centre {bg_hex}, mean {mean_hex}")

    # --- full-bleed square icons (for web/app + store)
    for name, size in (("app-icon-1024.png", 1024), ("app-icon-512.png", 512), ("app-icon-192.png", 192)):
        save_png(fit_square(src, size).convert("RGB"), HERE / name)

    # --- logo (login / loading), rounded-square with transparent corners
    save_png(rounded_icon(src, 512), HERE / "logo.png")

    # --- Android staging tree
    ANDROID.mkdir(parents=True, exist_ok=True)
    for bucket, size in MIPMAPS.items():
        d = ANDROID / f"mipmap-{bucket}"
        save_png(fit_square(src, size).convert("RGB"), d / "ic_launcher.png")
        save_png(circle_icon(src, size), d / "ic_launcher_round.png")

    fg = build_adaptive_foreground(src, bg, art, bbox)
    save_png(fg, ANDROID / "drawable" / "ic_launcher_foreground.png")
    write_android_xml(bg_hex)

    # --- report
    print("written:")
    files = sorted(p for p in HERE.rglob("*") if p.is_file() and p.suffix in (".png", ".xml") and "preview" not in p.parts)
    for p in files:
        im = Image.open(p) if p.suffix == ".png" else None
        extra = f"{im.size[0]}x{im.size[1]} {im.mode}" if im else "xml"
        print(f"  {p.relative_to(HERE)}  {p.stat().st_size/1024:.1f}KB  {extra}")

    if args.preview:
        make_previews(src, fg, bg_hex, args.preview)


if __name__ == "__main__":
    main()

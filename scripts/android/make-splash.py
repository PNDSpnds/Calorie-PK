#!/usr/bin/env python3
"""生成 Android 启动图（splash.png）——纸感底色 + 应用图标。

用法（需要 Pillow）：
    python scripts/android/make-splash.py
输入：apps/mobile/src/assets/icon/app-icon-1024.png
输出：apps/mobile/android/app/src/main/res/drawable*/splash.png（与模板尺寸一致）
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
ICON = ROOT / "apps/mobile/src/assets/icon/app-icon-1024.png"
RES = ROOT / "apps/mobile/android/app/src/main/res"
PAPER = (246, 245, 241)  # theme.css --paper

# 与 Capacitor 模板生成的启动图尺寸保持一致
SIZES = {
    "drawable/splash.png": (480, 320),
    "drawable-land-mdpi/splash.png": (480, 320),
    "drawable-land-hdpi/splash.png": (800, 480),
    "drawable-land-xhdpi/splash.png": (1280, 720),
    "drawable-land-xxhdpi/splash.png": (1600, 960),
    "drawable-land-xxxhdpi/splash.png": (1920, 1280),
    "drawable-port-mdpi/splash.png": (320, 480),
    "drawable-port-hdpi/splash.png": (480, 800),
    "drawable-port-xhdpi/splash.png": (720, 1280),
    "drawable-port-xxhdpi/splash.png": (960, 1600),
    "drawable-port-xxxhdpi/splash.png": (1280, 1920),
}


def rounded_icon(size: int) -> Image.Image:
    icon = Image.open(ICON).convert("RGBA").resize((size, size), Image.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=int(size * 0.22), fill=255)
    icon.putalpha(mask)
    return icon


def main() -> None:
    for rel, (w, h) in SIZES.items():
        canvas = Image.new("RGB", (w, h), PAPER)
        icon_size = int(min(w, h) * 0.34)
        icon = rounded_icon(icon_size)
        canvas.paste(icon, ((w - icon_size) // 2, (h - icon_size) // 2), icon)
        out = RES / rel
        out.parent.mkdir(parents=True, exist_ok=True)
        canvas.save(out, "PNG", optimize=True)
        print(f"wrote {rel} {w}x{h}")


if __name__ == "__main__":
    main()

"""生成深译的扩展图标（无外部资源依赖，仅 Pillow + numpy）。

用法：python tools/make_icons.py
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
MASTER = 1024
SIZES = (16, 32, 48, 128, 256)

FONT_CANDIDATES = [
    r"C:\Windows\Fonts\msyhbd.ttc",
    r"C:\Windows\Fonts\msyh.ttc",
    r"C:\Windows\Fonts\simhei.ttf",
    "/System/Library/Fonts/PingFang.ttc",
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
]


def load_font(size: int) -> ImageFont.FreeTypeFont:
    for path in FONT_CANDIDATES:
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size)
            except OSError:
                continue
    raise SystemExit("找不到可用的中文字体")


def gradient(size: int) -> Image.Image:
    y, x = np.mgrid[0:size, 0:size]
    t = (x + y) / (2.0 * (size - 1))
    c1 = np.array([77, 107, 254], dtype=np.float64)   # #4D6BFE
    c2 = np.array([139, 92, 246], dtype=np.float64)   # #8B5CF6
    rgb = (c1[None, None, :] * (1 - t[..., None]) + c2[None, None, :] * t[..., None]).astype(np.uint8)
    return Image.fromarray(rgb, "RGB").convert("RGBA")


def rounded_mask(size: int, radius: int) -> Image.Image:
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return mask


def build_master() -> Image.Image:
    size = MASTER
    radius = int(size * 0.235)
    base = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    grad = gradient(size)

    # 左上角柔光
    gloss = Image.new("L", (size, size), 0)
    gdraw = ImageDraw.Draw(gloss)
    gdraw.ellipse((-size * 0.25, -size * 0.55, size * 0.95, size * 0.45), fill=70)
    gloss = gloss.filter(ImageFilter.GaussianBlur(size * 0.08))
    white = Image.new("RGBA", (size, size), (255, 255, 255, 255))
    grad = Image.composite(white, grad, gloss.point(lambda v: int(v * 0.55)))

    base.paste(grad, (0, 0), rounded_mask(size, radius))

    # 字形阴影
    font = load_font(int(size * 0.62))
    text = "译"
    tmp = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    tdraw = ImageDraw.Draw(tmp)
    bbox = tdraw.textbbox((0, 0), text, font=font)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    pos = ((size - tw) / 2 - bbox[0], (size - th) / 2 - bbox[1] - size * 0.012)

    shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shadow)
    sdraw.text((pos[0], pos[1] + size * 0.014), text, font=font, fill=(25, 28, 70, 90))
    shadow = shadow.filter(ImageFilter.GaussianBlur(size * 0.012))
    base = Image.alpha_composite(base, shadow)

    # 白色字形
    glyph = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glyph)
    gdraw.text(pos, text, font=font, fill=(255, 255, 255, 255))
    base = Image.alpha_composite(base, glyph)

    # 右下角小圆点，增强品牌记忆点
    dot = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ddraw = ImageDraw.Draw(dot)
    r = size * 0.035
    cx, cy = size * 0.795, size * 0.795
    ddraw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(255, 255, 255, 235))
    base = Image.alpha_composite(base, dot)

    return base


def main() -> None:
    ASSETS.mkdir(parents=True, exist_ok=True)
    master = build_master()
    master.save(ASSETS / "icon-master.png")
    for size in SIZES:
        icon = master.resize((size, size), Image.LANCZOS)
        icon.save(ASSETS / f"icon-{size}.png")
    master.save(
        ASSETS / "app.ico",
        format="ICO",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    print("icons written:", ", ".join(str(ASSETS / f"icon-{s}.png") for s in SIZES))
    print("exe icon:", ASSETS / "app.ico")


if __name__ == "__main__":
    main()

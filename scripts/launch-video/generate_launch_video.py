#!/usr/bin/env python3
"""
EPE LAWA — Android launch video generator (programmatic VFX + synthesized SFX).

Renders a 1080x1920 @ 30fps, ~30s promo video entirely in code:
  * 7 scenes: title, news, Map AI, chats, radio, CTA, outro
  * per-frame animation: ease-out-back zooms, Ken-Burns drifts, staggered
    card slide-ins, route draw-on, pulsing map dot, read-tick animation,
    waveform bars, confetti burst, vignette + film grain
  * synthesized sound design (whoosh, boom, chime, ticks, pops, riser,
    radio sweep, chord, shimmer) via numpy -> WAV -> ffmpeg mux

Usage:
  python3 generate_launch_video.py --frames START END --outdir DIR   # render a frame range to JPEGs
  python3 generate_launch_video.py --audio OUT.wav                   # render the soundtrack
  python3 generate_launch_video.py --encode FRAME_DIR OUT.mp4 WAV    # assemble + mux
"""
import argparse
import math
import os
import random
import struct
import wave

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

# ---------------------------------------------------------------- constants
W, H = 1080, 1920
FPS = 30.0
DUR = 30.0
N_FRAMES = int(DUR * FPS)  # 900

NAVY = (41, 75, 145)
NAVY_DEEP = (23, 44, 88)
NAVY_DARK = (13, 26, 52)
CREAM = (250, 249, 245)
RED = (214, 40, 57)
GOLD = (214, 168, 74)
GREEN = (46, 139, 87)
BLUE_TICK = (41, 118, 227)
INK = (26, 28, 32)
GREY = (120, 124, 132)

FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
_FONT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../frontend/apps/mobile/assets")
FONT_BRAND = os.path.join(_FONT_DIR, "fonts/PlayfairDisplay_800ExtraBold.ttf")
ICON = os.path.join(_FONT_DIR, "icon.png")

SCENES = [  # (start, end, renderer)
    (0.00, 3.20, "title"),
    (3.20, 8.20, "news"),
    (8.20, 13.40, "map"),
    (13.40, 18.40, "chats"),
    (18.40, 22.60, "radio"),
    (22.60, 27.40, "cta"),
    (27.40, 30.00, "outro"),
]

rng = random.Random(20261216)


def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def ease_out_cubic(p):
    p = clamp(p)
    return 1 - (1 - p) ** 3


def ease_out_back(p, s=1.70158):
    p = clamp(p)
    p -= 1
    return 1 + p * p * ((s + 1) * p + s)


def ease_in_out(p):
    p = clamp(p)
    return p * p * (3 - 2 * p)


def lerp(a, b, p):
    return a + (b - a) * clamp(p)


_font_cache = {}


def font(path, size):
    key = (path, size)
    if key not in _font_cache:
        _font_cache[key] = ImageFont.truetype(path, size)
    return _font_cache[key]


def text_wh(draw, s, f):
    b = draw.textbbox((0, 0), s, font=f)
    return b[2] - b[0], b[3] - b[1]


_icon_img = None


def icon_rgba():
    global _icon_img
    if _icon_img is None:
        _icon_img = Image.open(ICON).convert("RGBA")
    return _icon_img


_icon_cache = {}


def icon(size):
    """App icon masked to a rounded square with a subtle rim, on transparency."""
    if size in _icon_cache:
        return _icon_cache[size]
    src = icon_rgba().resize((size, size), Image.LANCZOS)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=int(size * 0.22), fill=255)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(src, (0, 0), mask)
    rim = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(rim).rounded_rectangle((0, 0, size - 1, size - 1), radius=int(size * 0.22), outline=(255, 255, 255, 70), width=max(2, size // 170))
    out.alpha_composite(rim)
    _icon_cache[size] = out
    return out


def icon_with_shadow(size, alpha=1.0):
    """Icon + soft drop shadow beneath."""
    pad = size // 5
    canvas = Image.new("RGBA", (size + pad * 2, size + pad * 2), (0, 0, 0, 0))
    sh = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((pad + size * 0.05, pad + size * 0.10, pad + size + size * 0.05, pad + size + size * 0.10), radius=int(size * 0.22), fill=(0, 0, 0, 110))
    sh = sh.filter(ImageFilter.GaussianBlur(size * 0.05))
    canvas.alpha_composite(sh)
    ic = icon(size)
    if alpha < 1.0:
        a = ic.getchannel("A").point(lambda v: int(v * alpha))
        ic.putalpha(a)
    canvas.alpha_composite(ic, (pad, pad))
    return canvas


class Layer:
    """Transparent overlay that composites onto the base with real alpha blending."""

    def __init__(self):
        self.img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.img)

    def text_center(self, s, y, f, fill, alpha=255, shadow=None):
        w, h = text_wh(self.d, s, f)
        x = W / 2 - w / 2
        col = fill + (int(alpha),) if len(fill) == 3 else fill
        if shadow:
            self.d.text((x + 3, y + 3), s, font=f, fill=shadow + (int(alpha * 0.5),))
        self.d.text((x, y), s, font=f, fill=col)
        return w

    def rounded(self, box, r, fill, alpha=255, outline=None, outline_alpha=255, width=2):
        self.d.rounded_rectangle(box, radius=r, fill=fill + (int(alpha),) if len(fill) == 3 else fill,
                                 outline=(outline + (int(outline_alpha),)) if outline else None, width=width)

    def circle(self, cx, cy, r, fill, alpha=255):
        self.d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=fill + (int(alpha),) if len(fill) == 3 else fill)

    def composite(self, base):
        base.alpha_composite(self.img)


def glow_background(base, t, pulse=1.0, cx=None, cy=None, strength=1.0):
    """Soft breathing radial glow composited with true alpha."""
    cx = W // 2 if cx is None else cx
    cy = int(H * 0.42) if cy is None else cy
    lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    r = int(430 + 60 * pulse * math.sin(t * 1.6))
    for i in range(26, 0, -1):
        a = int(9 * i * strength * pulse / 26)
        rr = int(r * i / 26)
        d.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), fill=(NAVY[0] + a, NAVY[1] + a, NAVY[2] + a, 26))
    base.alpha_composite(lay)


def headline(base, s, y=120, size=60, fill=NAVY_DARK, alpha_ease=1.0, shadow=False):
    """Headline auto-shrunk to fit 980px, drawn on an alpha layer."""
    a = ease_out_cubic(alpha_ease)
    if a <= 0:
        return
    lay = Layer()
    f = font(FONT_BOLD, size)
    while text_wh(lay.d, s, f)[0] > 980 and size > 30:
        size -= 2
        f = font(FONT_BOLD, size)
    lay.text_center(s, y, f, fill, alpha=int(255 * a), shadow=(255, 255, 255) if shadow else None)
    lay.composite(base)


def subhead(base, s, y, size=40, fill=(150, 162, 184), alpha_ease=1.0):
    a = ease_out_cubic(alpha_ease)
    if a <= 0:
        return
    lay = Layer()
    f = font(FONT_REG, size)
    while text_wh(lay.d, s, f)[0] > 980 and size > 24:
        size -= 2
        f = font(FONT_REG, size)
    lay.text_center(s, y, f, fill, alpha=int(235 * a))
    lay.composite(base)


def phone_frame(screen_img, cx, cy, scale, border=10):
    sw, sh = screen_img.size
    pw = int((sw + 36) * scale)
    ph = int((sh + 36) * scale)
    body = Image.new("RGBA", (pw, ph), (0, 0, 0, 0))
    d = ImageDraw.Draw(body)
    d.rounded_rectangle((0, 0, pw - 1, ph - 1), radius=int(52 * scale), fill=(14, 16, 20, 255))
    si = screen_img.resize((max(1, int(sw * scale)), max(1, int(sh * scale))), Image.BILINEAR if scale < 0.98 else Image.LANCZOS)
    body.paste(si, (18, 18), si)
    d.ellipse((pw // 2 - 13, 28, pw // 2 + 13, 54), fill=(0, 0, 0, 255))
    # soft shadow
    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((int(cx - pw / 2 + 14), int(cy - ph / 2 + 26), int(cx + pw / 2 + 14), int(cy + ph / 2 + 26)), radius=int(52 * scale), fill=(20, 26, 40, 120))
    sh = sh.filter(ImageFilter.GaussianBlur(26))
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    out.alpha_composite(sh)
    out.alpha_composite(body, (int(cx - pw / 2), int(cy - ph / 2)))
    return out


# ------------------------------------------------------------ scene: title
def scene_title(t, tl):
    base = Image.new("RGBA", (W, H), NAVY_DARK + (255,))
    glow_background(base, t, pulse=0.9)
    zoom = ease_out_back(clamp(tl / 1.1), 1.9)
    ic = icon_with_shadow(int(210 * clamp(0.45 + 0.55 * zoom)))
    if tl < 1.1:
        ic = ic.rotate(-16 * (1 - ease_out_cubic(tl / 1.1)), expand=True, resample=Image.BICUBIC)
    base.alpha_composite(ic, (W // 2 - ic.size[0] // 2, int(H * 0.285) - ic.size[1] // 2))

    lay = Layer()
    f_brand = font(FONT_BRAND, 124)
    a = ease_out_cubic((tl - 0.85) / 0.6)
    if a > 0:
        w, _ = text_wh(lay.d, "EPE LAWA", f_brand)
        tx, ty = W / 2 - w / 2, int(H * 0.455)
        lay.d.text((tx + 4, ty + 5), "EPE LAWA", font=f_brand, fill=(0, 0, 0, int(140 * a)))
        lay.d.text((tx, ty), "EPE LAWA", font=f_brand, fill=(255, 255, 255, int(255 * a)))
    lay.composite(base)

    subhead(base, "Your town, live in your pocket.", int(H * 0.585), 44, (206, 216, 236), (tl - 1.45) / 0.7)

    a3 = ease_out_cubic((tl - 2.05) / 0.7)
    if a3 > 0:
        lay = Layer()
        bw, bh = 520, 96
        bx, by = W // 2 - bw // 2, int(H * 0.665)
        lay.rounded((bx, by, bx + bw, by + bh), 48, (255, 255, 255), alpha=int(26 * a3), outline=(255, 255, 255), outline_alpha=int(80 * a3))
        lay.text_center("Now on Android", by + 24, font(FONT_BOLD, 40), (255, 255, 255), alpha=int(245 * a3))
        lay.composite(base)
    return base


# --------------------------------------------- news screen mock
def news_screen(progress):
    sw, sh = 760, 1620
    img = Image.new("RGBA", (sw, sh), CREAM + (255,))
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, sw, 190), fill=NAVY + (255,))
    d.text((36, 40), "EPE LAWA", font=font(FONT_BRAND, 62), fill=(255, 255, 255, 255))
    d.text((38, 124), "Epe Division · Today", font=font(FONT_REG, 30), fill=(190, 205, 230, 255))

    bp = ease_out_cubic(clamp(progress * 2.2))
    if bp > 0:
        banner = Image.new("RGBA", (sw - 60, 84), (0, 0, 0, 0))
        db = ImageDraw.Draw(banner)
        db.rounded_rectangle((0, 0, sw - 61, 83), 18, fill=RED + (int(255 * bp),))
        db.text((22, 22), "BREAKING", font=font(FONT_BOLD, 30), fill=(255, 255, 255, int(255 * bp)))
        db.text((214, 24), "New road opens in Epe", font=font(FONT_REG, 29), fill=(255, 226, 226, int(235 * bp)))
        img.alpha_composite(banner, (30, 216))

    cards = [
        ("Council okays market stalls", "Epe Today · 2 h", (70, 130, 200)),
        ("Fishermen welcome the rains", "Epe Today · 5 h", (52, 120, 96)),
        ("Epe Grammar wins 2-1", "Sports · 7 h", (176, 96, 60)),
    ]
    y = 330
    for i, (title, meta, hue) in enumerate(cards):
        cp = ease_out_back(clamp(progress * 1.9 - i * 0.28), 1.4)
        y += 250
        if cp <= 0:
            continue
        cw, ch = sw - 60, 230
        card = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        dc = ImageDraw.Draw(card)
        dc.rounded_rectangle((0, 0, cw - 1, ch - 1), 22, fill=(255, 255, 255, 255), outline=(224, 222, 214, 255), width=2)
        dc.rounded_rectangle((18, 18, 232, ch - 18), 16, fill=hue + (255,))
        dc.ellipse((60, 70, 190, 160), fill=(255, 255, 255, 60))
        dc.text((250, 34), title[:28], font=font(FONT_BOLD, 31), fill=INK + (255,))
        dc.text((252, 92), meta, font=font(FONT_REG, 26), fill=GREY + (255,))
        dc.rounded_rectangle((252, 140, 480, 188), 24, fill=(232, 238, 248, 255))
        dc.text((272, 148), "Saved for offline", font=font(FONT_REG, 24), fill=NAVY + (255,))
        card = card.resize((max(1, int(cw * cp)), max(1, int(ch * cp))), Image.BILINEAR)
        img.alpha_composite(card, (30, y - 250 + int(24 * (1 - cp))))

    d.rectangle((0, sh - 150, sw, sh), fill=(255, 255, 255, 255))
    d.line((0, sh - 150, sw, sh - 150), fill=(224, 222, 214, 255), width=2)
    labels = ["Home", "News", "Map", "Radio", "Me"]
    for i, lb in enumerate(labels):
        x = 60 + i * 160
        active = i == 1
        d.ellipse((x + 34, sh - 128, x + 94, sh - 68), fill=(NAVY + (255,)) if active else (222, 222, 216, 255))
        d.text((x + 44, sh - 62), lb, font=font(FONT_REG, 24), fill=(NAVY + (255,)) if active else (GREY + (255,)))
    return img


def scene_news(t, tl):
    base = Image.new("RGBA", (W, H), CREAM + (255,))
    zoom = lerp(0.86, 1.0, ease_in_out(tl / 5.0)) + 0.005 * math.sin(t * 2.0)
    drift = math.sin(t * 0.8) * 6
    base.alpha_composite(phone_frame(news_screen(clamp((tl - 0.35) / 2.2)), W / 2 + drift, H * 0.56, zoom))
    headline(base, "Your news, even with no data", 120, 60, NAVY_DARK, (tl - 0.15) / 0.5)
    return base


# ------------------------------------------------ map screen mock
ROADS = [(80, 300, 690, 330), (60, 560, 700, 540), (120, 850, 710, 880), (150, 180, 170, 900), (420, 220, 400, 920), (620, 260, 640, 900)]
ROUTE = [(150, 870), (170, 560), (400, 545), (415, 300), (640, 320), (648, 260)]


def map_screen(progress):
    sw, sh = 760, 1620
    img = Image.new("RGBA", (sw, sh), (226, 233, 226, 255))
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, sw, 150), fill=NAVY + (255,))
    d.text((36, 40), "Map · Epe Division", font=font(FONT_BOLD, 44), fill=(255, 255, 255, 255))
    d.polygon([(0, 1150), (sw, 1050), (sw, 1300), (sw - 200, 1520), (0, 1560)], fill=(150, 196, 220, 255))
    d.rounded_rectangle((470, 620, 740, 850), 30, fill=(178, 208, 172, 255))
    for x1, y1, x2, y2 in ROADS:
        d.line((x1, y1, x2, y2), fill=(250, 250, 248, 255), width=26)
    lp = ease_in_out(clamp(progress * 1.45))
    pts = []
    total = len(ROUTE) - 1
    seg = lp * total
    for i in range(int(seg) + 1):
        pts.append(ROUTE[i])
    frac = seg - int(seg)
    if frac > 0 and int(seg) < total:
        a = ROUTE[int(seg)]
        b = ROUTE[min(int(seg) + 1, total)]
        pts.append((a[0] + (b[0] - a[0]) * frac, a[1] + (b[1] - a[1]) * frac))
    if len(pts) >= 2:
        d.line(pts, fill=BLUE_TICK + (255,), width=18, joint="curve")
    pulse = (math.sin(progress * math.tau * 1.5) + 1) / 2
    r0 = 26 + 10 * pulse
    d.ellipse((ROUTE[0][0] - r0, ROUTE[0][1] - r0, ROUTE[0][0] + r0, ROUTE[0][1] + r0), fill=(66, 133, 244, 190))
    d.ellipse((ROUTE[0][0] - 16, ROUTE[0][1] - 16, ROUTE[0][0] + 16, ROUTE[0][1] + 16), fill=(255, 255, 255, 255))
    if lp > 0.98:
        x, y = ROUTE[-1]
        d.polygon([(x, y - 6), (x - 26, y - 52), (x + 26, y - 52)], fill=RED + (255,))
        d.ellipse((x - 30, y - 78, x + 30, y - 18), fill=RED + (255,))
    ep = ease_out_back(clamp((progress - 0.62) * 3.2), 1.5)
    if ep > 0:
        card = Image.new("RGBA", (sw - 60, 150), (0, 0, 0, 0))
        dc = ImageDraw.Draw(card)
        dc.rounded_rectangle((0, 0, sw - 61, 149), 24, fill=(255, 255, 255, 255), outline=(216, 224, 236, 255), width=2)
        dc.text((30, 26), "Odogbo Market", font=font(FONT_BOLD, 36), fill=INK + (255,))
        dc.text((30, 82), "12 min by keke", font=font(FONT_REG, 30), fill=(NAVY + (255,)))
        dc.rounded_rectangle((sw - 282, 30, sw - 90, 118), 24, fill=(GREEN + (255,)))
        dc.text((sw - 258, 54), "START", font=font(FONT_BOLD, 34), fill=(255, 255, 255, 255))
        img.alpha_composite(card.resize((max(1, int((sw - 60) * ep)), max(1, int(150 * ep))), Image.BILINEAR), (30, 1180))
    return img


def scene_map(t, tl):
    base = Image.new("RGBA", (W, H), CREAM + (255,))
    zoom = lerp(0.84, 0.98, ease_out_cubic(tl / 1.2)) + 0.004 * math.sin(t * 1.7)
    base.alpha_composite(phone_frame(map_screen(clamp((tl - 0.4) / 3.6)), W / 2, H * 0.56, zoom))
    headline(base, "Ask for any place — get the way", 120, 58, NAVY_DARK, (tl - 0.1) / 0.5)
    return base


# ------------------------------------------------ chat screen mock
CHAT = [
    ("them", "Are the boats at the jetty?", None),
    ("me", "Yes! From 6am tomorrow", None),
    ("them", "Perfect. Saving a spot", None),
    ("me", "Sharing the fish prices", "photo"),
]


def chat_screen(progress, t):
    sw, sh = 760, 1620
    img = Image.new("RGBA", (sw, sh), (247, 246, 242, 255))
    d = ImageDraw.Draw(img)
    d.rectangle((0, 0, sw, 150), fill=NAVY + (255,))
    d.ellipse((30, 30, 110, 110), fill=(255, 255, 255, 60))
    d.text((130, 40), "Fish Market Group", font=font(FONT_BOLD, 38), fill=(255, 255, 255, 255))
    d.text((132, 98), "24 members", font=font(FONT_REG, 26), fill=(190, 205, 230, 255))

    n = ease_out_cubic(progress * 1.25)
    y = 230
    shown = n * len(CHAT)
    ticks_done = clamp((progress - 0.72) * 3.4)
    for i, (who, msg, kind) in enumerate(CHAT):
        p = clamp(shown - i)
        y += 175
        if p <= 0:
            continue
        pop = ease_out_back(p, 1.6)
        bw, bh = 470 if who == "me" else 500, 122
        bimg = Image.new("RGBA", (bw, bh), (0, 0, 0, 0))
        db = ImageDraw.Draw(bimg)
        col = (220, 236, 255, 255) if who == "me" else (255, 255, 255, 255)
        db.rounded_rectangle((0, 0, bw - 1, bh - 1), 30, fill=col, outline=(228, 228, 222, 255) if who != "me" else None, width=2)
        if kind == "photo":
            db.rounded_rectangle((14, 14, bw - 14, bh - 14), 22, fill=(168, 198, 226, 255))
            db.text((30, 42), "fish-prices.jpg", font=font(FONT_REG, 28), fill=(30, 60, 90, 255))
        else:
            db.text((30, 38), msg, font=font(FONT_REG, 31), fill=INK + (255,))
        bx = sw - 60 - int(bw * pop) if who == "me" else 60
        img.alpha_composite(bimg, (bx, y - 175))
        if who == "me" and i == len(CHAT) - 1 and pop > 0.6:
            tx = bx + bw - 108
            ty = y - 175 + 74
            col = BLUE_TICK if ticks_done > 0.4 else (160, 164, 172)
            if ticks_done > 0.4:
                d.line((tx, ty, tx + 14, ty + 14), fill=col + (255,), width=6)
                d.line((tx + 14, ty + 14, tx + 38, ty - 18), fill=col + (255,), width=6)
                d.line((tx + 24, ty, tx + 38, ty + 14), fill=col + (255,), width=6)
                d.line((tx + 38, ty + 14, tx + 62, ty - 18), fill=col + (255,), width=6)
            else:
                d.line((tx, ty, tx + 14, ty + 14), fill=col + (255,), width=6)
                d.line((tx + 14, ty + 14, tx + 34, ty - 18), fill=col + (255,), width=6)
    if progress > 0.9:
        for k in range(3):
            a = int(150 + 90 * math.sin(t * 6 + k))
            yy = y + 16 + 8 * math.sin(t * 6 + k)
            d.ellipse((92 + k * 46, yy, 128 + k * 46, yy + 36), fill=(150, 154, 162, a))
    d.rounded_rectangle((30, sh - 160, sw - 130, sh - 60), 40, fill=(255, 255, 255, 255), outline=(224, 224, 218, 255), width=2)
    d.text((60, sh - 130), "Message", font=font(FONT_REG, 30), fill=(170, 172, 178, 255))
    d.ellipse((sw - 110, sh - 160, sw - 40, sh - 90), fill=BLUE_TICK + (255,))
    d.polygon([(sw - 88, sh - 146), (sw - 88, sh - 106), (sw - 58, sh - 126)], fill=(255, 255, 255, 255))
    return img


def scene_chats(t, tl):
    base = Image.new("RGBA", (W, H), (30, 36, 46, 255))
    zoom = lerp(0.86, 1.0, ease_out_cubic(tl / 1.4))
    base.alpha_composite(phone_frame(chat_screen(clamp((tl - 0.4) / 3.4), t), W / 2, H * 0.57, zoom))
    headline(base, "Chats that work like home", 110, 58, (238, 242, 250), (tl - 0.1) / 0.5)
    subhead(base, "End-to-end encrypted · works offline", 205, 36, (150, 162, 184), (tl - 0.45) / 0.6)
    return base


# ------------------------------------------------ radio scene
BAR_H = [0.55, 0.8, 0.42, 0.9, 0.6, 0.75, 0.5, 0.85]


def scene_radio(t, tl):
    base = Image.new("RGBA", (W, H), (16, 20, 30, 255))
    glow_background(base, t, pulse=0.6)
    lay = Layer()
    blink = (math.sin(t * 4) + 1) / 2
    ap = ease_out_back(clamp(tl / 0.7), 1.6)
    pw, ph, px, py = 340, 92, W // 2 - 170, int(H * 0.275)
    if ap > 0:
        lay.rounded((px, py, px + pw, py + ph), 46, RED, alpha=int(235 * ap))
        lay.circle(px + 44, py + 46, 18, (255, 255, 255), alpha=int(255 * ap * (0.5 + 0.5 * blink)))
        lay.d.text((px + 84, py + 22), "ON AIR", font=font(FONT_BOLD, 40), fill=(255, 255, 255, int(255 * ap)))
        wp = ease_out_cubic((tl - 0.5) / 0.8)
        if wp > 0:
            for i, h0 in enumerate(BAR_H):
                h = (0.35 + 0.65 * abs(math.sin(t * 5.2 + i * 0.9))) * h0 * 250 * wp
                x = W // 2 - 300 + i * 80
                lay.rounded((x, H * 0.42 - h, x + 44, H * 0.42 + h), 22, (86, 140, 230), alpha=255)
        a = ease_out_cubic((tl - 1.0) / 0.7)
        if a > 0:
            lay.text_center("Epe Lawa Radio — live", int(H * 0.575), font(FONT_BOLD, 56), (240, 244, 252), alpha=int(255 * a))
            lay.text_center("Thursday 1:30 pm · get the alert", int(H * 0.645), font(FONT_REG, 38), (168, 182, 208), alpha=int(235 * a))
        a2 = ease_out_back(clamp((tl - 1.6) / 0.7), 1.4)
        if a2 > 0:
            cw, ch = 640, 110
            cx0, cy0 = W // 2 - cw // 2, int(H * 0.71)
            lay.rounded((cx0, cy0, cx0 + cw, cy0 + ch), 26, (28, 36, 56), alpha=int(245 * a2), outline=(70, 90, 130), outline_alpha=int(220 * a2))
            lay.d.text((cx0 + 30, cy0 + 16), "Up next", font=font(FONT_REG, 27), fill=(150, 168, 200, int(235 * a2)))
            lay.d.text((cx0 + 30, cy0 + 54), "Epelawa on Radio Lagos", font=font(FONT_BOLD, 31), fill=(240, 244, 252, int(255 * a2)))
    lay.composite(base)
    return base


# ------------------------------------------------ CTA scene
def scene_cta(t, tl):
    base = Image.new("RGBA", (W, H), NAVY_DEEP + (255,))
    glow_background(base, t, pulse=1.1)
    a = ease_out_back(clamp(tl / 0.8), 1.5)
    if a > 0:
        ic = icon_with_shadow(int(170 * clamp(a)), alpha=1.0)
        base.alpha_composite(ic, (W // 2 - ic.size[0] // 2, int(H * 0.115)))
    lay = Layer()
    a1 = ease_out_cubic((tl - 0.35) / 0.6)
    if a1 > 0:
        lay.text_center("Now live on Android", int(H * 0.275), font(FONT_BOLD, 82), (255, 255, 255), alpha=int(255 * a1))
    a2 = ease_out_cubic((tl - 0.7) / 0.6)
    if a2 > 0:
        lay.text_center("News · Map · Chats · Radio", int(H * 0.355), font(FONT_REG, 42), (196, 210, 234), alpha=int(240 * a2))
    if tl < 1.7:
        n = ease_out_cubic(tl / 1.7)
        for i in range(150):
            ang = i * 2.399963
            spd = 0.35 + (i % 7) / 7.0
            dist = 660 * spd * n
            x = W / 2 + math.cos(ang) * dist * 0.85
            y = int(H * 0.30) + math.sin(ang) * dist * 1.1 + 150 * n * n
            col = [GOLD, RED, BLUE_TICK, (255, 255, 255)][i % 4]
            sz = 9 + (i % 5) * 3
            lay.d.ellipse((x - sz, y - sz, x + sz, y + sz), fill=col + (int(255 * (1 - n * 0.85)),))
    a3 = ease_out_back(clamp((tl - 1.0) / 0.7), 1.6)
    if a3 > 0:
        bw, bh = 660, 150
        bx, by = W // 2 - bw // 2, int(H * 0.445)
        lay.rounded((bx, by, bx + bw, by + bh), 30, (16, 18, 24), alpha=int(255 * a3), outline=(96, 106, 126), outline_alpha=int(255 * a3), width=3)
        tri_x, tri_y = bx + 62, by + 42
        lay.d.polygon([(tri_x, tri_y), (tri_x, tri_y + 66), (tri_x + 58, tri_y + 33)], fill=(70, 200, 120, int(255 * a3)))
        lay.d.text((bx + 152, by + 26), "GET IT ON", font=font(FONT_REG, 26), fill=(210, 214, 222, int(255 * a3)))
        lay.d.text((bx + 152, by + 60), "Google Play", font=font(FONT_BOLD, 52), fill=(255, 255, 255, int(255 * a3)))
    a4 = ease_out_cubic((tl - 1.5) / 0.6)
    if a4 > 0:
        lay.text_center("epelawa.com", int(H * 0.575), font(FONT_REG, 40), (170, 186, 214), alpha=int(230 * a4))
    lay.composite(base)
    return base


def scene_outro(t, tl):
    base = Image.new("RGBA", (W, H), NAVY_DARK + (255,))
    glow_background(base, t, pulse=0.5)
    a = ease_out_back(clamp(tl / 0.9), 1.4)
    if a > 0:
        ic = icon_with_shadow(int(220 * clamp(a)), alpha=1.0)
        base.alpha_composite(ic, (W // 2 - ic.size[0] // 2, int(H * 0.315) - ic.size[1] // 2))
    lay = Layer()
    a2 = ease_out_cubic((tl - 0.5) / 0.7)
    if a2 > 0:
        lay.text_center("EPE LAWA", int(H * 0.50), font(FONT_BRAND, 108), (255, 255, 255), alpha=int(255 * a2))
        lay.text_center("epelawa.com", int(H * 0.60), font(FONT_REG, 44), GOLD, alpha=int(235 * a2))
    lay.composite(base)
    return base


RENDERERS = {"title": scene_title, "news": scene_news, "map": scene_map, "chats": scene_chats, "radio": scene_radio, "cta": scene_cta, "outro": scene_outro}

# ------------------------------------------------------------ post fx
_vign = None
_grain_pool = []


def vignette():
    global _vign
    if _vign is None:
        yy, xx = np.mgrid[0:H // 4, 0:W // 4]
        cx, cy = W // 8, H // 8
        r = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / (W // 4)
        _vign = (0.82 + 0.18 * np.clip(1.25 - r, 0, 1))[..., None].astype(np.float32)
    return _vign


def grain(i):
    if len(_grain_pool) < 24:
        for k in range(len(_grain_pool), 24):
            _grain_pool.append(np.random.default_rng(9000 + k).normal(0, 3.6, (H // 4, W // 4, 1)).astype(np.float32))
    return _grain_pool[i % 24]


def post(img, fi):
    small = img.resize((W // 4, H // 4), Image.BILINEAR)
    a = np.asarray(small, dtype=np.float32)[..., :3] * vignette()
    a = np.clip(a + grain(fi), 0, 255).astype(np.uint8)
    return Image.fromarray(a, "RGB").resize((W, H), Image.BILINEAR)


def render_frame(fi):
    t = fi / FPS
    for s, e, name in SCENES:
        if t < e or (e == DUR and fi >= N_FRAMES - 1):
            return post(RENDERERS[name](t, t - s), fi)
    return post(RENDERERS["outro"](t, t - SCENES[-1][0]), fi)


# ------------------------------------------------------------ audio
SR = 44100


def env(n, a=0.01, r=0.3, sr=SR):
    x = np.ones(n)
    an = max(1, int(a * sr))
    rn = max(1, int(r * sr))
    x[:an] = np.linspace(0, 1, an)
    x[-rn:] *= np.linspace(1, 0, rn)
    return x


def fft_filter(x, lo=None, hi=None):
    X = np.fft.rfft(x)
    freqs = np.fft.rfftfreq(len(x), 1 / SR)
    mask = np.ones_like(freqs)
    if lo:
        mask *= np.clip((freqs - lo) / max(1.0, lo * 0.5), 0, 1)
    if hi:
        mask *= np.clip((hi - freqs) / max(1.0, hi * 0.5), 0, 1)
    return np.fft.irfft(X * mask, len(x))


def sine_sweep(f0, f1, dur, sr=SR):
    n = int(dur * sr)
    freqs = np.geomspace(max(f0, 1), max(f1, 1), n)
    phase = 2 * np.pi * np.cumsum(freqs) / sr
    return np.sin(phase)


def snd_whoosh(dur=0.55, rise=True):
    n = int(dur * SR)
    x = np.random.default_rng(7).normal(0, 1, n)
    x = fft_filter(x, lo=300, hi=3800)
    e = np.sin(np.linspace(0.15, 1.0, n) ** 2 * math.pi) if rise else np.exp(-np.linspace(0, 6, n))
    return x * e * 0.8


def snd_boom():
    n = int(1.1 * SR)
    x = sine_sweep(95, 44, 1.1) * np.exp(-np.linspace(0, 5.2, n))
    click = np.random.default_rng(3).normal(0, 1, int(0.02 * SR)) * np.exp(-np.linspace(0, 8, int(0.02 * SR)))
    x[: len(click)] += click * 0.5
    return x * 1.15


def snd_chime():
    n = int(0.9 * SR)
    t = np.arange(n) / SR
    x = np.sin(2 * np.pi * 987 * t) * 0.6 + np.sin(2 * np.pi * 1480 * t) * 0.35
    return x * np.exp(-np.linspace(0, 7, n)) * env(n, 0.002, 0.1)


def snd_tick():
    n = int(0.05 * SR)
    t = np.arange(n) / SR
    return np.sin(2 * np.pi * 1150 * t) * env(n, 0.001, 0.02) * 0.5


def snd_pop():
    n = int(0.09 * SR)
    return sine_sweep(420, 160, 0.09) * env(n, 0.001, 0.05) * 0.85


def snd_riser(dur=1.4):
    n = int(dur * SR)
    out = np.zeros(n)
    step = int(0.1 * SR)
    for i in range(0, n - step, step):
        seg = np.random.default_rng(100 + i).normal(0, 1, step * 2)
        centre = 400 + (i / n) * 3200
        seg = fft_filter(seg, lo=centre - 300, hi=centre + 900)
        out[i : i + step] += seg[:step]
    return out * np.linspace(0.1, 1.0, n) * 0.55


def snd_sweep_radio(dur=0.8):
    n = int(dur * SR)
    x = sine_sweep(320, 1250, dur) * env(n, 0.02, 0.25)
    am = 0.75 + 0.25 * np.sin(2 * np.pi * 7 * np.arange(n) / SR)
    return x * am * 0.5


def snd_chord():
    n = int(1.5 * SR)
    t = np.arange(n) / SR
    x = np.zeros(n)
    for f, a in [(261.6, 0.5), (329.6, 0.4), (392.0, 0.42), (523.3, 0.3)]:
        x += np.sin(2 * np.pi * f * t + 0.4 * np.sin(2 * np.pi * 2.1 * t)) * a
    x *= env(n, 0.02, 0.5)
    x *= np.exp(-np.linspace(0, 2.0, n))
    return x * 0.62


def snd_shimmer():
    n = int(0.7 * SR)
    out = np.zeros(n)
    for i, f in enumerate([1568, 1976, 2349]):
        m = int(0.35 * SR)
        seg = np.sin(2 * np.pi * f * np.arange(m) / SR) * np.exp(-np.linspace(0, 9, m)) * 0.22
        s = int(i * 0.11 * SR)
        end = min(len(out), s + m)
        out[s:end] += seg[: end - s]
    return out


def snd_outro():
    n = int(1.9 * SR)
    t = np.arange(n) / SR
    x = np.sin(2 * np.pi * 329.6 * t) * 0.4 + np.sin(2 * np.pi * 440 * t) * 0.35
    x *= np.exp(-np.linspace(0, 3.2, n)) * env(n, 0.06, 0.4)
    return x * 0.5


EVENTS = [
    (0.10, snd_whoosh(0.6)),
    (0.95, snd_boom()),
    (1.55, snd_chime()),
    (2.85, snd_whoosh(0.5, rise=False)),
    (3.40, snd_riser(1.2)),
    (3.75, snd_pop()),
    (4.55, snd_pop()),
    (5.35, snd_pop()),
    (7.95, snd_whoosh(0.5, rise=False)),
    (8.75, snd_sweep_radio()),
    (11.55, snd_tick()),
    (11.75, snd_tick()),
    (13.15, snd_whoosh(0.5, rise=False)),
    (13.85, snd_pop()),
    (14.60, snd_pop()),
    (15.35, snd_pop()),
    (16.10, snd_pop()),
    (17.55, snd_tick()),
    (18.15, snd_whoosh(0.5, rise=False)),
    (18.75, snd_sweep_radio(0.9)),
    (19.40, snd_boom()),
    (22.35, snd_whoosh(0.6, rise=False)),
    (22.75, snd_chord()),
    (23.05, snd_shimmer()),
    (27.15, snd_whoosh(0.55, rise=False)),
    (27.75, snd_outro()),
]


def render_audio(path):
    total = int(DUR * SR) + SR
    L = np.zeros(total)
    R = np.zeros(total)
    for i, (at, s) in enumerate(EVENTS):
        st = int(at * SR)
        seg = s[: total - st]
        pan = 0.5 + 0.4 * math.sin(i * 1.7)
        L[st : st + len(seg)] += seg * (1 - pan) * 1.4
        R[st : st + len(seg)] += seg * pan * 1.4
    mix = np.stack([L, R], axis=1)
    peak = np.abs(mix).max()
    if peak > 0:
        mix = mix / peak * 0.82
    mix = np.tanh(mix * 1.25) / np.tanh(1.25)
    data = (mix * 32767).astype("<i2")
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data.tobytes())
    return path


# ------------------------------------------------------------ cli
def cmd_frames(start, end, outdir):
    os.makedirs(outdir, exist_ok=True)
    for fi in range(start, min(end, N_FRAMES)):
        img = render_frame(fi)
        img.save(os.path.join(outdir, f"f_{fi:05d}.jpg"), quality=92)
        if (fi - start) % 90 == 0:
            print(f"rendered {fi}", flush=True)
    print(f"DONE {start}..{min(end, N_FRAMES) - 1}", flush=True)


def cmd_encode(framedir, out_mp4, wav, ffmpeg):
    import subprocess

    if not os.path.exists(wav):
        render_audio(wav)
    silent = out_mp4.replace(".mp4", ".silent.mp4")
    subprocess.run(
        [ffmpeg, "-y", "-framerate", str(int(FPS)), "-i", os.path.join(framedir, "f_%05d.jpg"), "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", silent],
        check=True,
    )
    subprocess.run([ffmpeg, "-y", "-i", silent, "-i", wav, "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", out_mp4], check=True)
    os.remove(silent)
    print("ENCODED", out_mp4, flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--frames", nargs=2, type=int, metavar=("START", "END"))
    ap.add_argument("--outdir", default="/tmp/launch_frames")
    ap.add_argument("--audio", metavar="WAV")
    ap.add_argument("--encode", nargs=3, metavar=("FRAME_DIR", "OUT_MP4", "WAV"))
    ap.add_argument("--ffmpeg", default=None)
    args = ap.parse_args()
    if args.audio:
        render_audio(args.audio)
        print("AUDIO OK", args.audio)
    elif args.encode:
        ff = args.ffmpeg or __import__("imageio_ffmpeg").get_ffmpeg_exe()
        cmd_encode(args.encode[0], args.encode[1], args.encode[2], ff)
    elif args.frames:
        cmd_frames(args.frames[0], args.frames[1], args.outdir)
    else:
        print(__doc__)

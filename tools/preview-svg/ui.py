"""详情图共用的界面元素。尺寸单位为 640 × 300 画布上的像素。"""
from functools import lru_cache
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[2]
ASSETS = ROOT / "plugins/dsh-claude-fonts/assets/fonts"
INK, SECONDARY, MUTED = "#0F1115", "#505862", "#646E7C"
BLUE, RULE, FILL = "#3569D8", "#DAE0E9", "#F2F4F8"
WHITE = "#FFFFFF"


@lru_cache(None)
def font_data(weight, directory=None):
    if weight == "mono":
        file = ASSETS / "AnthropicMonoWeb.ttf"
    elif weight == "serif":
        file = ASSETS / "AnthropicSerifWebText.ttf"
    elif weight == "cjk-serif":
        file = ASSETS / "NotoSerifSC-Medium.woff2"
    elif weight == "sans":
        file = ASSETS / "AnthropicSansWebText.ttf"
    elif directory:
        weights = {300: "Light", 400: "Regular", 500: "Medium", 700: "Bold"}
        name = weights[min(weights, key=lambda w: abs(w - weight))]
        file = directory / f"NotoSansSC-{name}.otf"
    else:
        name = "Regular" if weight < 450 else "Medium" if weight <= 600 else "Bold"
        file = ASSETS / f"NotoSansSC-{name}.woff2"
    font = TTFont(file)
    return font["head"].unitsPerEm, font.getBestCmap(), font.getGlyphSet(), font["hmtx"]


def glyphs(value, size, weight, condense, directory):
    for char in value:
        em, cmap, glyph_set, metrics = font_data(weight, directory)
        if ord(char) not in cmap:
            em, cmap, glyph_set, metrics = font_data("sans")
        name = cmap[ord(char)]
        scale = size / em
        yield glyph_set, name, scale, metrics[name][0] * scale * condense


def text_width(value, size, weight=400, condense=1, directory=None):
    return sum(step for _, _, _, step in glyphs(value, size, weight, condense, directory))


def icon(d, x, y, size, color, box=16, stroke=1.5):
    scale = size / box
    pen = SVGPathPen(None, ntos=lambda v: f"{v:.2f}")
    parse_path(d, TransformPen(pen, (scale, 0, 0, scale, x, y)))
    if stroke:
        return path(pen.getCommands(), color, stroke, linecap="round", linejoin="round")
    return path(pen.getCommands(), fill=color)


def bubble(label, weight=400):
    width = round(text_width(label, 17, weight) + 36, 2)
    return [rect(568 - width, 50, width, 46, 18, FILL),
            text(label, 550, 79, 17, INK, weight, "end")]


CHECK = "M2.25 8.5L5.49732 11.7473C5.90519 12.1552 6.57263 12.1344 6.95426 11.7018L13.75 4"


def text(s, x, baseline, size, color, weight=400, anchor="start", condense=1.0):
    return {"type": "text", "text": s, "x": x, "baseline": baseline, "size": size,
            "color": color, "weight": weight, "anchor": anchor, "condense": condense}


def rect(x, y, w, h, r=None, fill="none", stroke=None, strokeWidth=1, shadow=None, opacity=None):
    element = {"type": "rect", "x": x, "y": y, "w": w, "h": h, "fill": fill}
    if r is not None:
        element["r"] = r
    if stroke is not None:
        element["stroke"] = stroke
        element["strokeWidth"] = strokeWidth
    if shadow is not None:
        element["shadow"] = shadow
    if opacity is not None:
        element["opacity"] = opacity
    return element


def circle(cx, cy, r, fill="none", stroke=None, strokeWidth=1, opacity=None):
    element = {"type": "circle", "cx": cx, "cy": cy, "r": r, "fill": fill}
    if stroke is not None:
        element["stroke"] = stroke
        element["strokeWidth"] = strokeWidth
    if opacity is not None:
        element["opacity"] = opacity
    return element


def line(x1, y1, x2, y2, color, width=1, dash=None, linecap=None):
    element = {"type": "line", "x1": x1, "y1": y1, "x2": x2, "y2": y2, "color": color, "width": width}
    if dash is not None:
        element["dash"] = dash
    if linecap is not None:
        element["linecap"] = linecap
    return element


def path(d, stroke=None, strokeWidth=1, fill="none", linecap=None, linejoin=None):
    element = {"type": "path", "d": d, "fill": fill}
    if stroke is not None:
        element["stroke"] = stroke
        element["strokeWidth"] = strokeWidth
    if linecap is not None:
        element["linecap"] = linecap
    if linejoin is not None:
        element["linejoin"] = linejoin
    return element

#!/usr/bin/env python3
"""python3 -B tools/preview-svg/gen.py 生成所有插件的双语详情图。
依赖 fontTools 和 Brotli，默认使用仓库内的字体。
也可用 --scene tmp/scene.json --out tmp/preview.svg 渲染单份场景。
"""
import argparse
import json
import subprocess
from pathlib import Path
from runpy import run_path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

from ui import ROOT, RULE, WHITE, glyphs, rect


CANVAS_FILL = "#F2F5FA"


def text_path(element, directory):
    """把一段文字转成一条 path。"""
    text = element["text"]
    size = element.get("size", 13)
    weight = element.get("weight", 400)
    condense = element.get("condense", 1)
    color = element.get("color", "#0F1115")
    baseline = element["baseline"]
    x = element["x"]
    anchor = element.get("anchor", "start")
    letters = list(glyphs(text, size, weight, condense, directory))
    width = sum(step for _, _, _, step in letters)
    if anchor == "end":
        x -= width
    elif anchor == "middle":
        x -= width / 2
    parts = []
    pen_x = x
    for glyph_set, name, scale, step in letters:
        pen = SVGPathPen(glyph_set, ntos=lambda v: f"{v:.2f}")
        glyph_set[name].draw(TransformPen(pen, (scale * condense, 0, 0, -scale, pen_x, baseline)))
        commands = pen.getCommands()
        if commands:
            parts.append(commands)
        pen_x += step
    return f'<path d="{" ".join(parts)}" fill="{color}"/>'


def render(element, directory=None):
    """渲染一个元素。"""
    kind = element["type"]
    if kind == "text":
        return text_path(element, directory)
    if kind == "rect":
        attrs = [f'x="{element["x"]}"', f'y="{element["y"]}"', f'width="{element["w"]}"', f'height="{element["h"]}"']
        if element.get("r") is not None:
            attrs.append(f'rx="{element["r"]}"')
        attrs.append(f'fill="{element.get("fill", "none")}"')
        if element.get("stroke"):
            attrs.append(f'stroke="{element["stroke"]}"')
            attrs.append(f'stroke-width="{element.get("strokeWidth", 1)}"')
        if element.get("opacity") is not None:
            attrs.append(f'opacity="{element["opacity"]}"')
        if element.get("shadow"):
            attrs.append('filter="url(#previewShadow)"')
        return f'<rect {" ".join(attrs)}/>'
    if kind == "circle":
        attrs = [f'cx="{element["cx"]}"', f'cy="{element["cy"]}"', f'r="{element["r"]}"', f'fill="{element.get("fill", "none")}"']
        if element.get("stroke"):
            attrs.append(f'stroke="{element["stroke"]}"')
            attrs.append(f'stroke-width="{element.get("strokeWidth", 1)}"')
        if element.get("opacity") is not None:
            attrs.append(f'opacity="{element["opacity"]}"')
        return f'<circle {" ".join(attrs)}/>'
    if kind == "line":
        attrs = [
            f'x1="{element["x1"]}"', f'y1="{element["y1"]}"',
            f'x2="{element["x2"]}"', f'y2="{element["y2"]}"',
            f'stroke="{element.get("color", "#000")}"', f'stroke-width="{element.get("width", 1)}"',
        ]
        if element.get("dash"):
            attrs.append(f'stroke-dasharray="{" ".join(str(v) for v in element["dash"])}"')
        if element.get("linecap"):
            attrs.append(f'stroke-linecap="{element["linecap"]}"')
        return f'<line {" ".join(attrs)}/>'
    if kind == "path":
        attrs = [f'd="{element["d"]}"', f'fill="{element.get("fill", "none")}"']
        if element.get("stroke"):
            attrs.append(f'stroke="{element["stroke"]}"')
            attrs.append(f'stroke-width="{element.get("strokeWidth", 1)}"')
        if element.get("linecap"):
            attrs.append(f'stroke-linecap="{element["linecap"]}"')
        if element.get("linejoin"):
            attrs.append(f'stroke-linejoin="{element["linejoin"]}"')
        return f'<path {" ".join(attrs)}/>'
    raise SystemExit(f"preview-svg: 不认识的元素类型 {kind!r}")


def render_svg(scene, directory=None):
    width = scene.get("width", 640)
    height = scene.get("height", 300)
    canvas = scene.get("canvas")
    out_width, out_height = (canvas[0], canvas[1]) if canvas else (width, height)
    scale_x, scale_y = out_width / width, out_height / height
    defs = list(scene.get("defs", []))
    if any(element.get("shadow") for element in scene["elements"]):
        shadow = next(element["shadow"] for element in scene["elements"] if element.get("shadow"))
        defs.append(
            '<filter id="previewShadow" x="-20%" y="-20%" width="140%" height="140%">'
            f'<feDropShadow dx="0" dy="{shadow.get("dy", 2)}" stdDeviation="{shadow.get("blur", 4)}" '
            f'flood-color="{shadow.get("color", "#0F172A")}" flood-opacity="{shadow.get("opacity", 0.08)}"/>'
            "</filter>"
        )

    out = []
    out.append(f'<svg xmlns="http://www.w3.org/2000/svg" width="{out_width}" height="{out_height}" viewBox="0 0 {out_width} {out_height}" fill="none">')
    if defs:
        out.append("<defs>" + "".join(defs) + "</defs>")
    out.append(f'<rect width="{out_width}" height="{out_height}" fill="{CANVAS_FILL}"/>')
    if (scale_x, scale_y) != (1, 1):
        out.append(f'<g transform="scale({scale_x:.6f} {scale_y:.6f})">')
    for element in scene["elements"]:
        out.append(render(element, directory))
    if (scale_x, scale_y) != (1, 1):
        out.append("</g>")
    out.append("</svg>")

    return "\n".join(out) + "\n"


def write_checked(images):
    checker = ROOT / "scripts/check/assert-detail.mjs"
    for target, svg in images.items():
        result = subprocess.run(["node", checker, "--stdin", target], input=svg, encoding="utf-8")
        if result.returncode:
            raise SystemExit(result.returncode)
    for target, svg in images.items():
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(svg, encoding="utf-8")
        print(f"preview-svg: {target}")


def generate(only=None):
    examples = Path(__file__).resolve().parent / "examples"
    images = {}
    for plugin in sorted((ROOT / "plugins").iterdir()):
        source = examples / f"{plugin.name}.py"
        if not source.is_file() or (only and plugin.name != only):
            continue
        example = run_path(str(source))
        draw = example["scene"]
        frame = rect(32, 22, 576, 256, 20, example.get("PANEL_FILL", WHITE), RULE)
        for zh in (False, True):
            target = plugin / "docs" / ("preview.zh.svg" if zh else "preview.svg")
            images[target] = render_svg({"elements": [frame, *draw(zh)]})
    if only and not images:
        raise SystemExit(f"preview-svg: 找不到插件或绘图脚本 {only}")
    write_checked(images)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--only", help="只生成指定插件的双语详情图")
    parser.add_argument("--scene", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--fonts", type=Path, help="单份场景可指定 Noto Sans SC OTF 目录")
    args = parser.parse_args()
    if args.scene and args.out:
        write_checked({args.out: render_svg(json.loads(args.scene.read_text(encoding="utf-8")), args.fonts)})
    elif args.scene or args.out or args.fonts:
        parser.error("单份场景需同时提供 --scene 和 --out")
    else:
        generate(args.only)

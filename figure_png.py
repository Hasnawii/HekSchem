"""Render a schematic's paper view to a tightly cropped PNG."""

from math import ceil, floor
from pathlib import Path

from figure_labels import place_runs, preview_runs
from figure_model import (FONT_PT, GRID_MM, JUNCTION_RADIUS_MM, PORT_RADIUS_MM,
                          SCRIPT_FONT_PT, STROKE_PT, SYMBOLS, Figure, arrow_shapes)


def export_png(figure: Figure, file: Path, dpi: int = 600) -> None:
    try:
        from PIL import Image, ImageDraw, ImageFont, ImageOps
    except ImportError as error:
        raise RuntimeError("PNG export requires Pillow. Install it with python -m pip install Pillow.") from error

    scale = GRID_MM * dpi / 25.4
    stroke = max(1, round(STROKE_PT * dpi / 72))
    border = ceil(2 * dpi / 72)
    font_sizes = [max(1, round(points * dpi / 72)) for points in (FONT_PT, SCRIPT_FONT_PT)]
    for name in ("cambria.ttc", "DejaVuSerif.ttf", "Times New Roman.ttf", "times.ttf"):
        try:
            fonts = [ImageFont.truetype(name, size) for size in font_sizes]
            break
        except OSError:
            continue
    else:
        fonts = [ImageFont.load_default(size=size) for size in font_sizes]

    def label_layout(at, text, style, anchor):
        runs = []
        for value, shift in preview_runs(text, style):
            value = value.replace("\n", " ")
            typeface = fonts[bool(shift)]
            runs.append((value, shift, typeface, typeface.getlength(value), sum(typeface.getmetrics())))
        return place_runs(runs, sum(fonts[0].getmetrics()), (at[0] * scale, at[1] * scale), anchor)

    labels = [item for device in figure.devices for label in device.label_layout() for item in label_layout(*label)]
    for note in figure.notes:
        labels.extend(label_layout(note.label_at, note.text, note.style, note.label_anchor))
    left, top, right, bottom = (value * scale for value in figure.bounds())
    for (x, y), text, typeface in labels:
        x0, y0, x1, y1 = typeface.getbbox(text, anchor="la")
        left, top, right, bottom = min(left, x + x0), min(top, y + y0), max(right, x + x1), max(bottom, y + y1)
    left, top = floor(left) - stroke, floor(top) - stroke
    width, height = ceil(right) - left + stroke, ceil(bottom) - top + stroke
    if width * height > 64_000_000:
        raise RuntimeError(f"This figure is too large for a {dpi} dpi PNG. Use vector PDF for large figures.")

    image = Image.new("L", (width, height), "white")
    draw = ImageDraw.Draw(image)

    def screen(point):
        return point[0] * scale - left, point[1] * scale - top

    def draw_path(points, fill=False):
        pixels = [screen(point) for point in points]
        if fill:
            draw.polygon(pixels, fill="black")
        else:
            draw.line(pixels, fill="black", width=stroke, joint="curve")

    def draw_circle(point, radius_mm, fill, outline=None):
        x, y = screen(point)
        radius = radius_mm * dpi / 25.4
        draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=fill, outline=outline, width=stroke)

    for wire in figure.wires:
        draw_path(wire)
    for device in figure.devices:
        if device.kind == "port":
            draw_circle(device.at, PORT_RADIUS_MM, "white", "black")
        for shape in SYMBOLS[device.kind].shapes:
            draw_path((device.transform(point) for point in shape.points), shape.fill)
    for point in figure.junctions:
        draw_circle(point, JUNCTION_RADIUS_MM, "black")
    for note in figure.notes:
        for shape in arrow_shapes(note):
            draw_path(shape.points, shape.fill)
    for (x, y), text, typeface in labels:
        draw.text((x - left, y - top), text, font=typeface, fill="black", anchor="la")

    ink_bounds = ImageOps.invert(image).getbbox() or (0, 0, 1, 1)
    ImageOps.expand(image.crop(ink_bounds), border=border, fill="white").save(file, format="PNG", dpi=(dpi, dpi))

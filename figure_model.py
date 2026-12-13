"""Grid geometry, symbols, and CircuiTikZ export for the figure editor."""

from collections import Counter
from dataclasses import asdict, dataclass, field, replace
from functools import cache
import json
from math import cos, sin, tau
from pathlib import Path
from tempfile import NamedTemporaryFile

from figure_labels import LATEX, PLAIN, SIMPLE, STYLES, label_tex


Point = tuple[int, int]
XY = tuple[float, float]
Segment = tuple[Point, Point]
GRID_MM = 2.5
PORT_RADIUS_MM = 0.38
JUNCTION_RADIUS_MM = 0.45
STROKE_PT = 0.55
FONT_PT = 9
SCRIPT_FONT_PT = 6.3
LABEL_GAP = 0.34
MOSFETS = frozenset(("nmos", "pmos", "nmos4", "pmos4"))
BJTS = frozenset(("npn", "pnp"))
TRANSISTORS = MOSFETS | BJTS


@dataclass(frozen=True)
class PathShape:
    points: tuple[XY, ...]
    fill: bool = False


def line(*points: XY) -> PathShape:
    return PathShape(points)


def solid(*points: XY) -> PathShape:
    return PathShape(points, True)


def circle(radius: float, center: XY = (0, 0)) -> PathShape:
    # The same path is used in Tk and TeX. This resolution is smooth at print scale.
    x, y = center
    return line(*((x + radius * cos(i * tau / 48), y + radius * sin(i * tau / 48))
                  for i in range(49)))


@dataclass(frozen=True)
class Symbol:
    name: str
    pins: tuple[Point, ...]
    shapes: tuple[PathShape, ...]
    prefix: str = ""
    default_label: str = ""


def mos(name: str, p_type: bool, bulk: bool = False) -> Symbol:
    leads = [line((-2, 0), (-0.25, 0)), line((-0.25, -0.75), (-0.25, 0.75)),
             line((0.1, -0.7), (1, -0.7), (1, -2)),
             line((0.1, 0.7), (1, 0.7), (1, 2))]
    pins = ((-2, 0), (1, -2), (1, 2))
    if bulk:
        pins += ((2, 0),)
        # The body electrode occupies the center of the broken enhancement channel.
        leads.extend((line((0.1, -0.95), (0.1, -0.44)), line((0.1, -0.22), (0.1, 0.22)),
                      line((0.1, 0.44), (0.1, 0.95)), line((0.1, 0), (2, 0))))
        arrow_y = 0
    else:
        leads.append(line((0.1, -0.95), (0.1, 0.95)))
        arrow_y = 0.7
    start, end = (0.78, 0.24) if p_type != bulk else (0.24, 0.78)
    leads.append(solid((start, arrow_y - 0.14), (end, arrow_y), (start, arrow_y + 0.14)))
    return Symbol(name, pins, tuple(leads), "M")


def bjt(name: str, p_type: bool) -> Symbol:
    base, tip = ((0.73, 0.34), (0.34, 0.14)) if p_type else ((0.41, 0.19), (0.8, 0.39))
    return Symbol(name, ((-2, 0), (1, -2), (1, 2)), (
        line((-2, 0), (0, 0)), line((0, -0.85), (0, 0.85)),
        line((0, -0.4), (1, -0.9), (1, -2)), line((0, 0.4), (1, 0.9), (1, 2)),
        solid((base[0] - 0.08, base[1] + 0.54), (tip[0], tip[1] + 0.4),
              (base[0] + 0.08, base[1] + 0.26)),
    ), "Q")


def source(name: str, mark: tuple[PathShape, ...], prefix: str) -> Symbol:
    return Symbol(name, ((0, -2), (0, 2)), (
        line((0, -2), (0, -0.92)), circle(0.92), line((0, 0.92), (0, 2)), *mark,
    ), prefix)


HORIZONTAL = ((-2, 0), (2, 0))
SYMBOLS = {
    "nmos": mos("NMOS", False), "pmos": mos("PMOS", True),
    "nmos4": mos("NMOS · 4 pin", False, True), "pmos4": mos("PMOS · 4 pin", True, True),
    "npn": bjt("NPN", False), "pnp": bjt("PNP", True),
    "resistor": Symbol("Resistor", HORIZONTAL, (
        line((-2, 0), (-1.1, 0), (-0.9, -0.38), (-0.6, 0.38), (-0.3, -0.38),
             (0, 0.38), (0.3, -0.38), (0.6, 0.38), (0.9, -0.38), (1.1, 0), (2, 0)),
    ), "R"),
    "capacitor": Symbol("Capacitor", HORIZONTAL, (
        line((-2, 0), (-0.24, 0)), line((-0.24, -0.67), (-0.24, 0.67)),
        line((0.24, -0.67), (0.24, 0.67)), line((0.24, 0), (2, 0)),
    ), "C"),
    "inductor": Symbol("Inductor", HORIZONTAL, (
        line((-2, 0), (-1.2, 0), *((coil * 0.8 - 0.8 - 0.4 * cos(step * tau / 24),
                                   -0.53 * sin(step * tau / 24))
                                  for coil in range(3) for step in range(1, 13)), (2, 0)),
    ), "L"),
    "diode": Symbol("Diode", HORIZONTAL, (
        line((-2, 0), (-0.56, 0)), line((-0.56, -0.62), (0.55, 0), (-0.56, 0.62), (-0.56, -0.62)),
        line((0.55, -0.65), (0.55, 0.65)), line((0.55, 0), (2, 0)),
    ), "D"),
    "current": source("Current source", (
        line((0, 0.52), (0, -0.22)), solid((-0.19, -0.14), (0, -0.53), (0.19, -0.14)),
    ), "I"),
    "voltage": source("Voltage source", (
        line((-0.26, -0.34), (0.26, -0.34)), line((0, -0.59), (0, -0.09)),
        line((-0.26, 0.36), (0.26, 0.36)),
    ), "V"),
    "opamp": Symbol("Op amp", ((-2, -1), (-2, 1), (2, 0)), (
        line((-2, -1), (-1.25, -1)), line((-2, 1), (-1.25, 1)),
        line((-1.25, -1.65), (1.42, 0), (-1.25, 1.65), (-1.25, -1.65)),
        line((1.42, 0), (2, 0)), line((-1.02, -0.92), (-0.62, -0.92)),
        line((-1.02, 0.92), (-0.62, 0.92)), line((-0.82, 0.72), (-0.82, 1.12)),
    ), "A"),
    "ground": Symbol("Ground", ((0, 0),), (
        line((0, 0), (0, 0.7)), line((-0.55, 0.7), (0.55, 0.7)),
        line((-0.36, 0.88), (0.36, 0.88)), line((-0.17, 1.06), (0.17, 1.06)),
    )),
    "supply": Symbol("Supply", ((0, 0),), (
        line((0, 0), (0, -0.75)), line((-0.5, -0.75), (0.5, -0.75)),
    ), default_label="VDD"),
    "port": Symbol("Open port", ((0, 0),), ()),
    "block": Symbol("4-pin block", ((-2, -1), (-2, 1), (2, -1), (2, 1)), (
        line((-2, -1), (-1.35, -1)), line((-2, 1), (-1.35, 1)),
        line((2, -1), (1.35, -1)), line((2, 1), (1.35, 1)),
        line((-1.35, -1.55), (1.35, -1.55), (1.35, 1.55), (-1.35, 1.55), (-1.35, -1.55)),
    ), "U"),
}


def oriented(point: XY, rotation: int, flipped: bool) -> XY:
    x, y = point
    if flipped:
        x = -x
    for _ in range(rotation % 4):
        x, y = y, -x
    return x, y


@cache
def label_position(kind: str, rotation: int, flipped: bool) -> tuple[XY, str]:
    symbol = SYMBOLS[kind]
    points = [oriented(point, rotation, flipped) for shape in symbol.shapes for point in shape.points]
    if kind == "port":
        return (0, -PORT_RADIUS_MM / GRID_MM - LABEL_GAP), "s"
    top = min(y for _, y in points)
    x = (min(x for x, _ in points) + max(x for x, _ in points)) / 2
    top_pins = sorted(px for pin in symbol.pins for px, py in (oriented(pin, rotation, flipped),) if py == top)
    if top_pins:
        # Align away from terminals where a wire can continue straight upwards.
        y = top - LABEL_GAP
        if kind in TRANSISTORS and top <= -1.5:
            y += 1.2 if rotation % 2 == 0 else 0.95
        if (top_pins[0] + top_pins[-1]) / 2 < x or (top_pins[0] == x and flipped):
            return (top_pins[0] - LABEL_GAP, y), "se"
        return (top_pins[-1] + LABEL_GAP, y), "sw"
    return (x, top - LABEL_GAP), "s"


@dataclass(frozen=True, slots=True)
class TransistorSize:
    # Retained in project files while the sizing interface is hidden.
    width: str = ""
    length: str = ""
    fingers: str = ""
    emitter_area: str = ""
    visible: bool = True


@dataclass(frozen=True, slots=True)
class Device:
    kind: str
    at: Point
    text: str = ""
    style: str = SIMPLE
    rotation: int = 0
    flipped: bool = False
    label_shift: Point = (0, 0)
    sizing: TransistorSize = TransistorSize()

    def transform(self, point: XY) -> XY:
        x, y = oriented(point, self.rotation, self.flipped)
        return self.at[0] + x, self.at[1] + y

    @property
    def pins(self) -> tuple[Point, ...]:
        return tuple(self.transform(pin) for pin in SYMBOLS[self.kind].pins)

    @property
    def label_at(self) -> XY:
        return self.label_layout()[0][0]

    def label_layout(self) -> tuple[tuple[XY, str, str, str], ...]:
        (rx, ry), anchor = label_position(self.kind, self.rotation % 4, self.flipped)
        x = self.at[0] + rx + self.label_shift[0]
        y = self.at[1] + ry + self.label_shift[1]
        return (((x, y), self.text, self.style, anchor),)


@dataclass(frozen=True, slots=True)
class Note:
    at: Point
    text: str
    style: str = SIMPLE
    arrow: bool = False
    rotation: int = 0
    flipped: bool = False

    @property
    def label_at(self) -> XY:
        x, y = self.at
        dx, dy = oriented((0.64, 0) if self.arrow else (0, 0), self.rotation, self.flipped)
        return x + dx, y + dy

    @property
    def label_anchor(self) -> str:
        side = (self.rotation + (2 if self.flipped else 0)) % 4
        return ("w", "s", "e", "n")[side] if self.arrow else "center"


def arrow_shapes(note: Note) -> tuple[PathShape, ...]:
    if not note.arrow:
        return ()
    x, y = note.at
    def transform(point):
        dx, dy = oriented(point, note.rotation, False)
        return x + dx, y + dy
    return (line(transform((0, -0.65)), transform((0, 0.37))),
            solid(*(transform(p) for p in ((-0.16, 0.24), (0, 0.66), (0.16, 0.24)))))


def segment(a: Point, b: Point) -> Segment:
    return (a, b) if a < b else (b, a)


def on_segment(point: Point, wire: Segment) -> bool:
    (x, y), ((x1, y1), (x2, y2)) = point, wire
    return ((x == x1 == x2 and min(y1, y2) <= y <= max(y1, y2)) or
            (y == y1 == y2 and min(x1, x2) <= x <= max(x1, x2)))


def orthogonal(a: Point, b: Point, horizontal_first: bool) -> list[Point]:
    if a[0] == b[0] or a[1] == b[1]:
        return [a, b]
    return [a, (b[0], a[1]) if horizontal_first else (a[0], b[1]), b]


@dataclass
class Figure:
    devices: list[Device] = field(default_factory=list)
    wires: set[Segment] = field(default_factory=set)
    notes: list[Note] = field(default_factory=list)
    marked: set[Point] = field(default_factory=set)

    def snapshot(self) -> "Figure":
        # Undo states own their containers and share immutable geometry and labels.
        return Figure(self.devices.copy(), self.wires.copy(), self.notes.copy(), self.marked.copy())

    @property
    def pins(self) -> set[Point]:
        return {pin for device in self.devices for pin in device.pins}

    @property
    def junctions(self) -> set[Point]:
        degree = Counter(point for wire in self.wires for point in wire)
        # A terminal is another branch at its pin, even without a separate wire segment.
        degree.update(pin for device in self.devices for pin in device.pins)
        return self.marked | {point for point, count in degree.items() if count >= 3}

    def split_at(self, point: Point) -> None:
        for wire in tuple(self.wires):
            if point not in wire and on_segment(point, wire):
                self.wires.remove(wire)
                self.wires.update((segment(wire[0], point), segment(point, wire[1])))

    def toggle_junction(self, point: Point) -> None:
        if point not in self.marked:
            self.marked.add(point)
            self.split_at(point)
            return

        self.marked.remove(point)
        if point in self.pins:
            return
        touching = {wire for wire in self.wires if point in wire}
        neighbors = [b if a == point else a for a, b in touching]
        horizontal = [p for p in neighbors if p[1] == point[1]]
        vertical = [p for p in neighbors if p[0] == point[0]]
        # Only detach a complete crossing or remove a through-wire dot.
        if (len(horizontal), len(vertical)) in ((2, 2), (2, 0), (0, 2)):
            self.wires.difference_update(touching)
            self.wires.update(segment(*axis) for axis in (horizontal, vertical) if axis)

    def add_wire(self, points: list[Point]) -> None:
        for a, b in zip(points, points[1:]):
            if a == b:
                continue
            if a[0] != b[0] and a[1] != b[1]:
                raise ValueError("Wire segments must be horizontal or vertical.")
            wire = segment(a, b)
            vertices = self.pins | self.marked | {point for edge in self.wires for point in edge}
            for point in vertices:
                if on_segment(point, wire):
                    self.split_at(point)
            self.split_at(a)
            self.split_at(b)
            stops = sorted({a, b} | {point for point in vertices if on_segment(point, wire)})
            self.wires.update(zip(stops, stops[1:]))

    def add_device(self, device: Device) -> None:
        self.devices.append(device)
        for pin in device.pins:
            self.split_at(pin)

    def replace_device(self, index: int, device: Device) -> None:
        before = self.devices[index]
        self.devices[index] = device
        moved = {a: b for a, b in zip(before.pins, device.pins) if a != b}
        if not moved:
            return
        degree = Counter(point for wire in self.wires for point in wire)
        fixed = self.marked | {point for point, count in degree.items() if count > 1}
        fixed |= {p for i, other in enumerate(self.devices) if i != index for p in other.pins}
        stretches = []
        for a, b in tuple(self.wires):
            new_a = moved.get(a, a) if a not in fixed else a
            new_b = moved.get(b, b) if b not in fixed else b
            if (new_a, new_b) != (a, b):
                self.wires.remove((a, b))
                horizontal_first = (a[1] == b[1]) == (new_a == a)
                stretches.append(orthogonal(new_a, new_b, horizontal_first))
        for a, b in moved.items():
            if a in fixed and (degree[a] or a in self.marked):
                stretches.append(orthogonal(a, b, True))
        for points in stretches:
            self.add_wire(points)
        for pin in device.pins:
            self.split_at(pin)

    def wire_move_path(self, wire: Segment, delta: Point) -> list[Point]:
        a, b = wire
        dx, dy = (0, delta[1]) if a[1] == b[1] else (delta[0], 0)
        connected = self.pins | self.marked | {point for edge in self.wires - {wire} for point in edge}
        shifted = [(a[0] + dx, a[1] + dy), (b[0] + dx, b[1] + dy)]
        return ([a] if a in connected else []) + shifted + ([b] if b in connected else [])

    def translate_geometry(self, devices: set[int], wires: set[Segment], delta: Point) -> set[Segment]:
        """Move selected geometry once, stretching wires where it meets the rest of the figure."""
        dx, dy = delta

        def shifted(point):
            return point[0] + dx, point[1] + dy

        moving = {pin for index in devices for pin in self.devices[index].pins}
        moving.update(point for wire in wires for point in wire)
        fixed = {pin for index, device in enumerate(self.devices) if index not in devices for pin in device.pins}
        stationary_wires = self.wires - wires
        stationary_ends = {point for wire in stationary_wires for point in wire}
        fixed.update(self.marked & stationary_ends)
        self.marked = {shifted(point) if point in moving and point not in fixed else point for point in self.marked}
        for index in devices:
            device = self.devices[index]
            self.devices[index] = replace(device, at=shifted(device.at))

        # Other wires follow a moved terminal unless an unmoved pin or junction holds it in place.
        stretches = [orthogonal(point, shifted(point), True) for point in sorted(moving & fixed)]
        self.wires = set()
        for start, end in sorted(stationary_wires):
            new_start = shifted(start) if start in moving and start not in fixed else start
            new_end = shifted(end) if end in moving and end not in fixed else end
            if (new_start, new_end) == (start, end):
                self.wires.add((start, end))
            else:
                horizontal_first = (start[1] == end[1]) == (new_start == start)
                stretches.append(orthogonal(new_start, new_end, horizontal_first))

        targets = [segment(shifted(a), shifted(b)) for a, b in sorted(wires)]
        for path in (*stretches, *targets):
            self.add_wire(path)
        for index in devices:
            for pin in self.devices[index].pins:
                self.split_at(pin)
        return {edge for edge in self.wires if any(on_segment(edge[0], wire) and on_segment(edge[1], wire)
                                                    for wire in targets)}

    def next_label(self, kind: str) -> str:
        symbol = SYMBOLS[kind]
        if not symbol.prefix:
            return symbol.default_label
        used = {device.text for device in self.devices}
        index = 1
        while any(label in used for label in (f"{symbol.prefix}{index}", f"{symbol.prefix}_{index}",
                                               f"{symbol.prefix}_{{{index}}}")):
            index += 1
        return f"{symbol.prefix}_{index}"

    def bounds(self) -> tuple[float, float, float, float]:
        points = [p for wire in self.wires for p in wire] + list(self.marked)
        for device in self.devices:
            points.extend(device.pins)
            points.extend(device.transform(p) for s in SYMBOLS[device.kind].shapes for p in s.points)
            points.extend(at for at, text, _, _ in device.label_layout() if text)
        for note in self.notes:
            points.extend((note.at, note.label_at))
            points.extend(p for s in arrow_shapes(note) for p in s.points)
        if not points:
            return -8, -5, 8, 5
        xs, ys = zip(*points)
        return min(xs) - 1, min(ys) - 1, max(xs) + 1, max(ys) + 1

    def save(self, file: Path) -> None:
        data = {"version": 2, "devices": [asdict(d) for d in self.devices],
                "wires": sorted(self.wires), "notes": [asdict(n) for n in self.notes],
                "junctions": sorted(self.marked)}
        temp = None
        try:
            with NamedTemporaryFile(dir=file.parent, encoding="utf-8", mode="w", delete=False) as stream:
                temp = Path(stream.name)
                stream.write(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
            temp.replace(file)
        finally:
            if temp is not None:
                temp.unlink(missing_ok=True)

    @classmethod
    def load(cls, file: Path) -> "Figure":
        def point(value):
            if not isinstance(value, list) or len(value) != 2 or any(type(n) is not int for n in value):
                raise ValueError("A grid point must contain two integers.")
            return tuple(value)

        def verify_text(item):
            if not isinstance(item.text, str) or item.style not in STYLES or type(item.rotation) is not int:
                raise ValueError("Invalid label or orientation.")

        def label_values(values):
            if not isinstance(values, dict):
                raise ValueError("Invalid label data.")
            if version == 1:
                values = dict(values)
                math = values.pop("math")
                if type(math) is not bool:
                    raise ValueError("Invalid label style.")
                values["style"] = LATEX if math else PLAIN
            return values

        try:
            data = json.loads(file.read_text(encoding="utf-8"))
            version = data["version"]
            if version not in (1, 2):
                raise ValueError("Unsupported figure file version.")
            figure = cls()
            for values in data["devices"]:
                values = label_values(values)
                sizing = TransistorSize(**values.get("sizing", {}))
                if any(not isinstance(value, str) for value in (sizing.width, sizing.length, sizing.fingers,
                                                                sizing.emitter_area)) or type(sizing.visible) is not bool:
                    raise ValueError("Invalid transistor sizing.")
                device = Device(**{**values, "at": point(values["at"]),
                                   "label_shift": point(values["label_shift"]), "sizing": sizing})
                verify_text(device)
                if device.kind not in SYMBOLS or type(device.flipped) is not bool:
                    raise ValueError("Invalid device symbol or orientation.")
                figure.devices.append(device)
            for values in data["notes"]:
                values = label_values(values)
                note = Note(**{**values, "at": point(values["at"])})
                verify_text(note)
                if type(note.arrow) is not bool or type(note.flipped) is not bool:
                    raise ValueError("Invalid annotation kind.")
                figure.notes.append(note)
            for a, b in data["wires"]:
                a, b = point(a), point(b)
                if a >= b or (a[0] != b[0] and a[1] != b[1]):
                    raise ValueError("Invalid wire segment.")
                figure.wires.add((a, b))
            figure.marked = {point(value) for value in data["junctions"]}
        except (KeyError, TypeError) as error:
            raise ValueError("Invalid figure file.") from error
        return figure


def export_tex(figure: Figure) -> str:
    def coordinate(p):
        return f"({p[0]:.4f},{-p[1]:.4f})"

    def path(shape):
        coords = " -- ".join(coordinate(p) for p in shape.points)
        return (rf"\fill {coords} -- cycle;" if shape.fill else rf"\draw {coords};")

    def label(at, text, style, anchor):
        value = label_tex(text, style)
        tikz_anchor = {"s": "south", "se": "south east", "sw": "south west", "w": "west", "e": "east",
                       "n": "north", "center": "center"}[anchor]
        return rf"\node[anchor={tikz_anchor},inner sep=0pt] at {coordinate(at)} {{{value}}};"

    lines = [r"\documentclass[10pt,border=2pt]{standalone}", r"\usepackage{circuitikz}",
             r"\begin{document}",
             rf"\begin{{circuitikz}}[x={GRID_MM}mm,y={GRID_MM}mm,line width={STROKE_PT}pt,line cap=round,line join=round]",
             rf"\fontsize{{{FONT_PT}}}{{11}}\selectfont", "  % Explicit wire segments"]
    lines.extend("  " + path(line(*edge)) for edge in sorted(figure.wires))
    lines += ["  % Device symbols and labels"]
    for device in figure.devices:
        lines.append(f"  % {device.kind}")
        if device.kind == "port":
            lines.append(rf"  \draw[fill=white] {coordinate(device.at)} circle[radius={PORT_RADIUS_MM}mm];")
        for shape in SYMBOLS[device.kind].shapes:
            lines.append("  " + path(PathShape(tuple(device.transform(p) for p in shape.points), shape.fill)))
        for at, text, style, anchor in device.label_layout():
            if text:
                lines.append("  " + label(at, text, style, anchor))
    lines.append("  % Connected junctions and figure annotations")
    lines.extend(rf"  \fill {coordinate(p)} circle[radius={JUNCTION_RADIUS_MM}mm];" for p in sorted(figure.junctions))
    for note in figure.notes:
        lines.extend("  " + path(shape) for shape in arrow_shapes(note))
        if note.text:
            lines.append("  " + label(note.label_at, note.text, note.style, note.label_anchor))
    if not (figure.devices or figure.notes or figure.wires or figure.marked):
        lines.append(r"  \path (0,0) rectangle (1,1);")
    return "\n".join(lines + [r"\end{circuitikz}", r"\end{document}", ""])

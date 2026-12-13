from dataclasses import replace
import json
from pathlib import Path
import tempfile
import unittest

from figure_labels import LATEX, PLAIN, SIMPLE, label_tex, preview_runs
from figure_model import (GRID_MM, LABEL_GAP, PORT_RADIUS_MM, SYMBOLS, TRANSISTORS, Device, Figure, Note,
                          TransistorSize, export_tex, segment)


def connected(figure, start):
    seen = {start}
    pending = [start]
    while pending:
        point = pending.pop()
        for left, right in figure.wires:
            if point in (left, right):
                other = right if point == left else left
                if other not in seen:
                    seen.add(other)
                    pending.append(other)
    return seen


class EditorModelTest(unittest.TestCase):
    def test_every_symbol_label_clears_its_geometry_in_each_orientation(self):
        for kind, symbol in SYMBOLS.items():
            for rotation in range(4):
                for flipped in (False, True):
                    with self.subTest(kind=kind, rotation=rotation, flipped=flipped):
                        device = Device(kind, (1, 2), "V_BIAS", rotation=rotation, flipped=flipped)
                        y_top = min((device.transform(p)[1] for shape in symbol.shapes for p in shape.points),
                                    default=device.at[1] - PORT_RADIUS_MM / GRID_MM)
                        ((x, y), _, _, anchor), = device.label_layout()
                        if kind in TRANSISTORS and y_top - device.at[1] <= -1.5:
                            self.assertGreater(y, y_top + 0.5)
                            self.assertLess(y, device.at[1] - 1)
                        else:
                            self.assertAlmostEqual(y, y_top - LABEL_GAP)
                        self.assertTrue(anchor.startswith("s"))
                        for px, py in device.pins:
                            if py == y_top:
                                self.assertTrue((anchor == "sw" and x > px) or (anchor == "se" and x < px))

    def test_simple_labels_and_micro_units(self):
        self.assertEqual(preview_runs("V_BIAS", SIMPLE), [("V", 0), ("BIAS", 1)])
        self.assertEqual(label_tex("V_BIAS", SIMPLE), r"\(V_{\mathrm{BIAS}}\)")
        self.assertEqual(label_tex("V_BIAS", PLAIN), r"V\_BIAS")
        self.assertEqual(label_tex("V_OUT^2", SIMPLE), r"\(V_{\mathrm{OUT}}^{2}\)")
        for value in ("100uA", "100 uA", "100 μA", "100 µA", r"100 \muA"):
            with self.subTest(value=value):
                self.assertEqual(preview_runs(value, SIMPLE), [("100 µA", 0)])
                self.assertEqual(label_tex(value, SIMPLE), r"\(100\,\mu\mathrm{A}\)")
        for unit in (r"\muA", r"\mu\mathrm{A}"):
            self.assertEqual(preview_runs(r"I_{\mathrm{BIAS}}=100\," + unit, LATEX),
                             [("I", 0), ("BIAS", 1), (" = 100 μA", 0)])
        self.assertEqual(label_tex(r"100\,\muA", LATEX), r"\(100\,\mu\mathrm{A}\)")

    def test_legacy_sizing_stays_in_project_without_rendering(self):
        sizing = TransistorSize(width="10 um", length="180 nm", fingers="2")
        blank = Device("nmos", (0, 0), "M_1")
        device = replace(blank, sizing=sizing)
        self.assertEqual(blank.label_layout(), device.label_layout())
        bjt = Device("npn", (8, 0), "Q_1", sizing=TransistorSize(emitter_area="25 um^2"))
        figure = Figure(devices=[device, bjt])
        self.assertNotIn(r"W=10", export_tex(figure))
        self.assertNotIn(r"A_{\mathrm{E}}=25", export_tex(figure))
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "sizing.json"
            figure.save(file)
            self.assertEqual(Figure.load(file).devices[0].sizing, sizing)

    def test_four_pin_mosfets_have_broken_channels_and_opposite_body_arrows(self):
        for name, points_in in (("nmos4", True), ("pmos4", False)):
            with self.subTest(name=name):
                symbol = SYMBOLS[name]
                self.assertEqual(symbol.pins, ((-2, 0), (1, -2), (1, 2), (2, 0)))
                channel = sorted(shape.points for shape in symbol.shapes
                                 if len(shape.points) == 2 and all(x == 0.1 for x, _ in shape.points))
                self.assertEqual(len(channel), 3)
                self.assertLess(channel[0][-1][1], channel[1][0][1])
                self.assertLess(channel[1][-1][1], channel[2][0][1])
                arrow, = (shape for shape in symbol.shapes if shape.fill)
                self.assertEqual(arrow.points[1][0] < arrow.points[0][0], points_in)

    def test_snapshot_shares_items_and_keeps_edits_isolated(self):
        device = Device("resistor", (0, 0), "R_1")
        note = Note((-4, -1), "V_IN")
        wire = segment((-4, 0), device.pins[0])
        figure = Figure(devices=[device], notes=[note], wires={wire})
        saved = figure.snapshot()
        self.assertEqual(figure, saved)
        self.assertIs(figure.devices[0], saved.devices[0])
        self.assertIs(figure.notes[0], saved.notes[0])
        figure.devices[0] = replace(figure.devices[0], text="renamed")
        figure.notes.clear()
        figure.wires.clear()
        figure.marked.add((3, 4))
        self.assertEqual(saved, Figure(devices=[device], notes=[note], wires={wire}))

    def test_crossing_and_branch_are_distinct(self):
        figure = Figure()
        figure.add_wire([(-4, 0), (4, 0)])
        figure.add_wire([(0, -4), (0, 4)])
        self.assertEqual(figure.junctions, set())
        self.assertNotIn((0, -4), connected(figure, (-4, 0)))
        figure.add_wire([(2, 4), (2, 0)])
        self.assertEqual(figure.junctions, {(2, 0)})
        figure.toggle_junction((0, 0))
        self.assertIn((0, -4), connected(figure, (-4, 0)))
        figure.toggle_junction((0, 0))
        self.assertNotIn((0, -4), connected(figure, (-4, 0)))

    def test_each_symbol_pin_counts_as_a_branch_without_a_wire_stub(self):
        for kind in SYMBOLS:
            device = Device(kind, (0, 0))
            for pin in device.pins:
                with self.subTest(kind=kind, pin=pin):
                    x, y = pin
                    left, right = (x - 1, y), (x + 1, y)
                    figure = Figure()
                    figure.add_wire([left, right])
                    figure.add_device(device)
                    self.assertEqual(figure.wires, {segment(left, pin), segment(pin, right)})
                    self.assertEqual(figure.junctions, {pin})
                    figure.wires.remove(segment(left, pin))
                    self.assertEqual(figure.junctions, set())

    def test_saved_current_source_connection_exports_an_automatic_dot(self):
        figure = Figure(devices=[Device("current", (0, 2))])
        figure.add_wire([(-4, 0), (4, 0)])
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / "current-source.json"
            figure.save(file)
            restored = Figure.load(file)
        self.assertEqual(restored.marked, set())
        self.assertEqual(restored.junctions, {(0, 0)})
        self.assertIn(r"\fill (0.0000,0.0000) circle[radius=0.45mm];", export_tex(restored))

    def test_moving_device_and_wire_preserves_attachments(self):
        figure = Figure()
        resistor = Device("resistor", (0, 0), "R1")
        figure.add_device(resistor)
        figure.add_wire([(-6, 0), resistor.pins[0]])
        figure.add_wire([(6, 0), resistor.pins[1]])
        moved = replace(resistor, at=(1, 3))
        figure.replace_device(0, moved)
        self.assertIn(moved.pins[0], connected(figure, (-6, 0)))
        self.assertIn(moved.pins[1], connected(figure, (6, 0)))
        self.assertNotIn(moved.pins[1], connected(figure, (-6, 0)))
        wire = segment((-6, 0), (-1, 0))
        path = figure.wire_move_path(wire, (0, -2))
        figure.wires.remove(wire)
        figure.add_wire(path)
        self.assertEqual(path, [(-6, -2), (-1, -2), (-1, 0)])
        self.assertIn(moved.pins[0], connected(figure, (-6, -2)))

    def test_group_translation_keeps_internal_and_external_wiring(self):
        figure = Figure(devices=[Device("resistor", (0, 0)), Device("resistor", (8, 0)),
                                 Device("port", (13, 0))])
        shared = segment((2, 0), (6, 0))
        external = segment((10, 0), (13, 0))
        figure.wires.update((shared, external))
        moved = figure.translate_geometry({0, 1}, {shared}, (0, 4))
        self.assertEqual(moved, {segment((2, 4), (6, 4))})
        self.assertEqual([device.at for device in figure.devices], [(0, 4), (8, 4), (13, 0)])
        self.assertIn((10, 4), connected(figure, (13, 0)))
        self.assertNotIn(shared, figure.wires)

    def test_translated_wire_stretches_to_a_fixed_pin(self):
        figure = Figure(devices=[Device("port", (0, 0))])
        wire = segment((0, 0), (4, 0))
        figure.wires.add(wire)
        moved = figure.translate_geometry(set(), {wire}, (0, 3))
        self.assertEqual(moved, {segment((0, 3), (4, 3))})
        self.assertIn((4, 3), connected(figure, (0, 0)))

    def test_project_round_trip_and_tex(self):
        transistor = Device("nmos", (0, 0), "M_1", sizing=TransistorSize(width="10 um", visible=False))
        port = Device("port", (6, -2), "V_DRAIN")
        figure = Figure(devices=[transistor, port], notes=[Note((3, 5), "gain_50% & 2 µA", PLAIN)])
        figure.add_wire([transistor.pins[1], port.at])
        figure.add_wire([(3, -5), (3, -2)])
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "figure.json"
            figure.save(path)
            self.assertEqual(figure, Figure.load(path))
        tex = export_tex(figure)
        self.assertIn(r"\documentclass[10pt,border=2pt]{standalone}", tex)
        self.assertIn(r"gain\_50\% \& 2 \ensuremath{\mu}A", tex)
        self.assertIn(r"\(V_{\mathrm{DRAIN}}\)", tex)
        self.assertEqual(tex.count("circle[radius=0.45mm]"), 1)
        self.assertEqual(preview_runs(r"V_{\mathrm{DRAIN}}", LATEX), [("V", 0), ("DRAIN", 1)])
        self.assertNotIn(r"W=10", tex)

    def test_version_one_label_styles_load(self):
        old = {"version": 1, "wires": [], "junctions": [],
               "devices": [{"kind": "supply", "at": [0, 0], "text": "V_DD", "math": False,
                            "rotation": 0, "flipped": False, "label_shift": [0, 0]}],
               "notes": [{"at": [0, 1], "text": r"100\,\muA", "math": True, "arrow": False,
                          "rotation": 0, "flipped": False}]}
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "v1.json"
            path.write_text(json.dumps(old), encoding="utf-8")
            figure = Figure.load(path)
        self.assertEqual(figure.devices[0].style, PLAIN)
        self.assertEqual(figure.devices[0].sizing, TransistorSize())
        self.assertEqual(figure.notes[0].style, LATEX)
        self.assertIn(r"100\,\mu\mathrm{A}", export_tex(figure))

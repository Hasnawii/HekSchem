"""Desktop editor for publication-ready analog schematic figures."""

import argparse
from collections import Counter
from dataclasses import dataclass, replace
from math import ceil
from pathlib import Path
from queue import Empty, SimpleQueue
from threading import Thread
from tempfile import TemporaryDirectory
import tkinter as tk
from tkinter import filedialog, font, messagebox, simpledialog, ttk

from figure_labels import LATEX, PLAIN, SIMPLE, display_text, place_runs, preview_runs
from figure_model import (FONT_PT, GRID_MM, JUNCTION_RADIUS_MM, PORT_RADIUS_MM, SCRIPT_FONT_PT,
                          STROKE_PT, SYMBOLS, Device, Figure, Note, PathShape, Segment,
                          arrow_shapes, export_tex, on_segment, orthogonal)
from figure_pdf import compile_pdf
from figure_png import export_png


@dataclass(frozen=True)
class Palette:
    panel: str
    border: str
    tile: str
    hover: str
    text: str
    muted: str
    accent: str
    active: str
    canvas: str
    ink: str
    grid: str
    fine_grid: str


LIGHT = Palette("#ecebea", "#bebcba", "#faf9f8", "#dedddb", "#252321", "#575450",
                "#77490d", "#eadcc6", "#ffffff", "#202020", "#dedddb", "#eeeeed")
DARK = Palette("#2b2a29", "#4b4946", "#363432", "#46433f", "#f0eeeb", "#c1bbb3",
               "#efb36b", "#594330", "#21201f", "#edebe8", "#3d3b38", "#2e2d2b")
PRINT_INK = "#202020"
PRINT_PAPER = "#ffffff"
CTRL = 0x0004
Selection = tuple[str, int | Segment]
STROKE_PER_GRID = STROKE_PT * 25.4 / (GRID_MM * 72)
GROUPS = (
    ("Transistors", ("nmos", "pmos", "nmos4", "pmos4", "npn", "pnp")),
    ("Passives", ("resistor", "capacitor", "inductor", "diode")),
    ("Sources and terminals", ("current", "voltage", "ground", "supply", "port")),
    ("Amplifiers and blocks", ("opamp", "block")),
)
TERMINALS = {
    "nmos": ("gate", "drain", "source"), "pmos": ("gate", "drain", "source"),
    "nmos4": ("gate", "drain", "source", "bulk"), "pmos4": ("gate", "drain", "source", "bulk"),
    "npn": ("base", "collector", "emitter"), "pnp": ("base", "collector", "emitter"),
    "opamp": ("inverting input", "non-inverting input", "output"),
    "diode": ("anode", "cathode"), "voltage": ("positive", "negative"),
}


def selection_key(item: Selection) -> Selection:
    return ("device", item[1]) if item[0] == "device-label" else item


def combine_selection(current: set[Selection], hits: set[Selection], toggle=False) -> set[Selection]:
    targets = {}
    for item in hits:
        key = selection_key(item)
        if key not in targets or item[0] == "device":
            targets[key] = item
    if not toggle:
        return set(targets.values())
    previous = {selection_key(item): item for item in current}
    return {item for key, item in previous.items() if key not in targets} | {
        item for key, item in targets.items() if key not in previous}


def draw_path(canvas, shape, project, color, tags=(), width=1, dash=""):
    points = [value for point in shape.points for value in project(point)]
    if shape.fill:
        canvas.create_polygon(*points, fill=color, outline="", tags=tags)
    else:
        canvas.create_line(*points, fill=color, tags=tags, capstyle="round", joinstyle="round",
                           width=width, dash=dash)


def draw_symbol(canvas, kind, project, scale, color, *, tags=(), width=1, port_fill=""):
    if kind == "port":
        x, y = project((0, 0))
        radius = scale * PORT_RADIUS_MM / GRID_MM
        canvas.create_oval(x - radius, y - radius, x + radius, y + radius, outline=color,
                           fill=port_fill, width=width, tags=tags)
    for shape in SYMBOLS[kind].shapes:
        draw_path(canvas, shape, project, color, tags, width)


class SymbolTile(tk.Canvas):
    def __init__(self, parent, kind, typeface, command):
        symbol = SYMBOLS[kind]
        icon_width, icon_height = 34, 26
        height = max(icon_height, typeface.metrics("linespace")) + 4
        super().__init__(parent, width=icon_width + typeface.measure(symbol.name) + 12,
                         height=height, bd=0, cursor="hand2", takefocus=True, highlightthickness=1)
        self.command = command
        self.hovered = self.selected = False

        points = [point for shape in symbol.shapes for point in shape.points] or [(0, 0)]
        xs, ys = zip(*points)
        scale = min((icon_width - 8) / max(1.25, max(xs) - min(xs)),
                    (icon_height - 4) / max(1.25, max(ys) - min(ys)))
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2

        def project(point):
            return 1 + icon_width / 2 + (point[0] - cx) * scale, height / 2 + (point[1] - cy) * scale

        draw_symbol(self, kind, project, scale, LIGHT.ink, tags=("glyph",), width=1.25)
        self.create_text(icon_width + 5, height / 2, text=symbol.name, anchor="w", font=typeface, tags="name")
        self.bind("<Enter>", lambda event: self.set_hover(True))
        self.bind("<Leave>", lambda event: self.set_hover(False))
        self.bind("<ButtonRelease-1>", self.select_at)
        self.bind("<space>", self.invoke)
        self.bind("<Return>", self.invoke)
        self.apply_theme(LIGHT)

    def apply_theme(self, theme):
        self.theme = theme
        self.configure(highlightbackground=theme.border, highlightcolor=theme.accent)
        for item in self.find_withtag("glyph"):
            if self.type(item) == "oval":
                self.itemconfigure(item, outline=theme.ink)
            else:
                self.itemconfigure(item, fill=theme.ink)
        self.itemconfigure("name", fill=theme.text)
        self.update_background()

    def select_at(self, event):
        if 0 <= event.x < self.winfo_width() and 0 <= event.y < self.winfo_height():
            self.invoke()

    def invoke(self, event=None):
        self.command()
        return "break"

    def set_hover(self, hovered):
        self.hovered = hovered
        self.update_background()

    def set_selected(self, selected):
        if self.selected != selected:
            self.selected = selected
            self.update_background()

    def update_background(self):
        theme = self.theme
        self.configure(bg=theme.active if self.selected else theme.hover if self.hovered else theme.tile)


class LabelDialog(simpledialog.Dialog):
    STYLES = {"Simple": SIMPLE, "Plain text": PLAIN, "LaTeX": LATEX}
    HINTS = {SIMPLE: "Use V_BIAS for a subscript, V^2 for a superscript, or 100 uA for 100 µA.",
             PLAIN: "Letters, spaces, and punctuation are copied as typed.",
             LATEX: "Enter a LaTeX math fragment without surrounding math delimiters."}

    def __init__(self, parent, item, theme):
        self.item, self.theme = item, theme
        title = SYMBOLS[item.kind].name + " properties" if isinstance(item, Device) else "Edit figure label"
        super().__init__(parent, title)

    def body(self, master):
        self.configure(bg=self.theme.panel)
        master.configure(bg=self.theme.panel)
        master.grid_columnconfigure(1, weight=1)
        ttk.Label(master, text="Label", style="Panel.TLabel").grid(row=0, column=0, sticky="w", padx=(0, 12))
        self.entry = ttk.Entry(master, width=48, font=("Segoe UI", 11))
        self.entry.grid(row=0, column=1, sticky="ew", pady=3)
        self.entry.insert(0, self.item.text)
        self.entry.select_range(0, "end")
        ttk.Label(master, text="Format", style="Panel.TLabel").grid(row=1, column=0, sticky="w", padx=(0, 12))
        self.format = ttk.Combobox(master, values=tuple(self.STYLES), state="readonly", width=14)
        self.format.set(next(name for name, style in self.STYLES.items() if style == self.item.style))
        self.format.grid(row=1, column=1, sticky="w", pady=3)
        self.format_hint = tk.StringVar(master)
        self.format.bind("<<ComboboxSelected>>", lambda event: self.update_hint())
        ttk.Label(master, textvariable=self.format_hint, style="Muted.Panel.TLabel", wraplength=350, justify="left").grid(
            row=2, column=1, sticky="w", pady=(0, 6))
        self.update_hint()

        return self.entry

    def buttonbox(self):
        box = ttk.Frame(self, style="Panel.TFrame", padding=(8, 4, 8, 10))
        ttk.Button(box, text="OK", command=self.ok).pack(side="left", padx=4)
        ttk.Button(box, text="Cancel", command=self.cancel).pack(side="left", padx=4)
        box.pack()
        self.bind("<Return>", self.ok)
        self.bind("<Escape>", self.cancel)

    def update_hint(self):
        self.format_hint.set(self.HINTS[self.STYLES[self.format.get()]])

    def apply(self):
        self.result = replace(self.item, text=self.entry.get().strip(), style=self.STYLES[self.format.get()])


class Editor:
    def __init__(self, root, figure, file=None, engine=None):
        self.root, self.figure, self.file, self.engine = root, figure, file, engine
        self.saved = figure.snapshot()
        self.history, self.future = [], []
        self.mode = "select"
        self.placing = None
        self.placing_text = ""
        self.selection: set[Selection] = set()
        self.rotation = 0
        self.flipped = False
        self.route = []
        self.horizontal_first = True
        self.pointer = None
        self.drag = None
        self.marquee = None
        self.move_origin = None
        self.pan = None
        self.preview = False
        self.scale = 29.0
        self.origin = (400.0, 320.0)
        self.edit_view = None
        self.initial_fit = False
        self.viewport_size = (1, 1)
        self.grid_layout = None
        self.grid_phase = (0.0, 0.0)
        self.layer = "scene"
        self.overlay_task = None
        self.terminals = {}
        self.results = SimpleQueue()
        self.exporting = False
        self.tools, self.symbol_buttons = {}, {}
        self.status = tk.StringVar()
        self.status_task = None
        self.selected_text = tk.StringVar(value="No selection")
        self.active_tool = tk.StringVar()
        self.paper_on = tk.BooleanVar()
        self.dark_on = tk.BooleanVar(root, value=False)
        self.theme = LIGHT
        self.style = ttk.Style(root)
        self.native_theme = self.style.theme_use()
        self.theme_widgets = []
        self.selection_fields = ()
        self.label_fonts = {}

        root.geometry("1210x790")
        root.minsize(875, 670)
        root.protocol("WM_DELETE_WINDOW", self.close)
        self.build()
        self.bind()
        self.apply_theme()

    def color_widget(self, widget, **options):
        self.theme_widgets.append((widget, options))
        return widget

    def menu(self, parent):
        return self.color_widget(tk.Menu(parent, tearoff=False), bg="panel", fg="text",
                                 activebackground="hover", activeforeground="text", selectcolor="accent")

    def apply_theme(self):
        dark = self.dark_on.get()
        theme = self.theme = DARK if dark else LIGHT
        style = self.style
        style.theme_use("clam" if dark and "clam" in style.theme_names() else self.native_theme)
        if style.theme_use() == "clam":
            style.configure(".", background=theme.panel, foreground=theme.text, bordercolor=theme.border,
                            lightcolor=theme.border, darkcolor=theme.border, troughcolor=theme.canvas,
                            fieldbackground=theme.tile, insertcolor=theme.text, arrowcolor=theme.text,
                            selectbackground=theme.active, selectforeground=theme.text)
            for control in ("TButton", "TMenubutton", "Toolbutton"):
                style.map(control, background=[("selected", theme.active), ("active", theme.hover)],
                          foreground=[("disabled", theme.muted), ("!disabled", theme.text)])
            style.map("TCombobox", fieldbackground=[("readonly", theme.tile)])
        style.configure("Panel.TFrame", background=theme.panel)
        style.configure("Panel.TLabel", background=theme.panel, foreground=theme.text)
        style.configure("Muted.Panel.TLabel", background=theme.panel, foreground=theme.muted)
        style.configure("Selection.Treeview", background=theme.tile, fieldbackground=theme.tile, foreground=theme.text)
        self.root.configure(bg=theme.panel)
        for widget, options in self.theme_widgets:
            widget.configure(**{option: getattr(theme, color) for option, color in options.items()})
        for tile in self.symbol_buttons.values():
            tile.apply_theme(theme)
        self.property_table.tag_configure("alternate", background=theme.panel)
        self.refresh()

    def build(self):
        menu = self.menu(self.root)
        file_menu = self.menu(menu)
        for title, action, shortcut in (
            ("New", self.new, "Ctrl+N"), ("Open…", self.open, "Ctrl+O"),
            ("Save", self.save, "Ctrl+S"), ("Save As…", lambda: self.save(True), "Ctrl+Shift+S"),
            ("Export TeX…", self.export_source, ""), ("Export PDF…", self.export_pdf, ""),
            ("Export PNG…", self.export_image, ""),
        ):
            file_menu.add_command(label=title, command=action, accelerator=shortcut)
        menu.add_cascade(label="File", menu=file_menu)
        edit_menu = self.menu(menu)
        for title, action, shortcut in (
            ("Undo", self.undo, "Ctrl+Z"), ("Redo", self.redo, "Ctrl+Y"),
            ("Move", self.start_move, "M"), ("Rotate", lambda: self.transform(False), "Shift+R"),
            ("Flip Horizontally", lambda: self.transform(True), "Shift+F"),
            ("Edit properties…", self.edit_label, "Q"), ("Delete selection", self.delete, "Delete"),
        ):
            edit_menu.add_command(label=title, command=action, accelerator=shortcut)
        menu.add_cascade(label="Edit", menu=edit_menu)
        view_menu = self.menu(menu)
        view_menu.add_command(label="Fit figure", command=self.fit, accelerator="F")
        view_menu.add_command(label="85 mm paper preview", command=self.toggle_preview, accelerator="P")
        view_menu.add_separator()
        view_menu.add_checkbutton(label="Dark Mode", variable=self.dark_on, command=self.apply_theme)
        menu.add_cascade(label="View", menu=view_menu)
        self.root.configure(menu=menu)

        self.build_toolbar()
        ttk.Separator(self.root).pack(fill="x")

        body = self.color_widget(tk.Frame(self.root), bg="border")
        body.pack(fill="both", expand=True)
        sidebar = self.color_widget(tk.Frame(body, padx=12, pady=12), bg="panel")
        sidebar.pack(side="left", fill="y", padx=(0, 1))
        self.build_library(sidebar)
        self.build_inspector(body)

        self.canvas = tk.Canvas(body, bg=PRINT_PAPER, highlightthickness=0, takefocus=True)
        self.canvas.pack(side="left", fill="both", expand=True)

    def build_toolbar(self):
        toolbar = ttk.Frame(self.root, padding=(8, 5), style="Panel.TFrame")
        toolbar.pack(fill="x")
        self.mode_button(toolbar, "select", "Select").pack(side="left", padx=1)
        ttk.Separator(toolbar, orient="vertical").pack(side="left", fill="y", padx=7)
        self.undo_button = ttk.Button(toolbar, text="Undo", width=5, command=self.undo)
        self.redo_button = ttk.Button(toolbar, text="Redo", width=5, command=self.redo)
        self.flip_button = ttk.Button(toolbar, text="Flip", width=5, command=lambda: self.transform(True))
        for button in (self.undo_button, self.redo_button, self.flip_button):
            button.pack(side="left", padx=2)
        ttk.Separator(toolbar, orient="vertical").pack(side="left", fill="y", padx=7)
        ttk.Button(toolbar, text="Fit", width=4, command=self.fit).pack(side="left", padx=2)
        self.paper_button = ttk.Checkbutton(toolbar, text="Paper Preview", style="Toolbutton",
                                            variable=self.paper_on, command=self.toggle_preview)
        self.paper_button.pack(side="left", padx=2)

        self.export_button = ttk.Menubutton(toolbar, text="Export")
        export_menu = self.menu(self.export_button)
        for format_name, action in (("TeX…", self.export_source), ("PDF…", self.export_pdf), ("PNG Image…", self.export_image)):
            export_menu.add_command(label=format_name, command=action)
        self.export_button.configure(menu=export_menu)
        self.export_button.pack(side="right")
        ttk.Label(toolbar, textvariable=self.status, style="Muted.Panel.TLabel").pack(side="right", padx=8)

    def mode_button(self, parent, mode, text):
        widget = ttk.Radiobutton(parent, text=text, style="Toolbutton", variable=self.active_tool, value=mode,
                                 command=lambda: self.set_mode(mode))
        self.tools[mode] = widget
        return widget

    def disclosure(self, parent, title, primary=False):
        section = self.color_widget(tk.Frame(parent), bg="panel")
        section.pack(fill="x", pady=(0, 5))
        content = self.color_widget(tk.Frame(section), bg="panel")

        def toggle():
            if content.winfo_manager():
                content.pack_forget()
                button.configure(text=f"▸  {title}")
            else:
                content.pack(fill="x")
                button.configure(text=f"▾  {title}")

        button = self.color_widget(tk.Button(section, text=f"▾  {title}", command=toggle, anchor="w", padx=4, pady=3,
                                             bd=0, font=("Segoe UI Semibold", 12 if primary else 10)), bg="panel",
                                   fg="text" if primary else "muted", activebackground="hover", activeforeground="text")
        button.pack(fill="x")
        content.pack(fill="x")
        return content

    def build_library(self, sidebar):
        drawing = self.disclosure(sidebar, "Drawing Tools", primary=True)
        for mode, text in (("wire", "Wire"), ("label", "Label"), ("arrow", "Current Arrow")):
            self.mode_button(drawing, mode, text).pack(side="left", padx=(0, 3), pady=(0, 2))
        library = self.disclosure(sidebar, "Symbols", primary=True)
        typeface = font.Font(root=self.root, family="Segoe UI", size=9)
        self.symbol_font = typeface
        for heading, kinds in GROUPS:
            group = self.disclosure(library, heading)
            group.columnconfigure((0, 1), weight=1, uniform="symbols")
            for index, kind in enumerate(kinds):
                widget = SymbolTile(group, kind, typeface, lambda key=kind: self.place(key))
                widget.grid(row=index // 2, column=index % 2, sticky="ew", padx=(0, 2), pady=1)
                self.symbol_buttons[kind] = widget

    def build_inspector(self, body):
        panel = self.color_widget(tk.Frame(body, width=218, padx=10, pady=12), bg="panel")
        panel.pack(side="right", fill="y", padx=(1, 0))
        panel.pack_propagate(False)
        ttk.Label(panel, text="Selection", style="Panel.TLabel", font=("Segoe UI Semibold", 12)).pack(anchor="w", pady=(0, 9))
        properties = ttk.Frame(panel, style="Panel.TFrame")
        properties.pack(fill="x")
        properties.columnconfigure(0, weight=1)
        self.selection_message = ttk.Label(properties, textvariable=self.selected_text, style="Muted.Panel.TLabel",
                                           anchor="w", wraplength=190, justify="left")
        self.selection_message.grid(row=0, column=0, sticky="ew")
        self.property_table = ttk.Treeview(properties, style="Selection.Treeview", columns=("property", "value"), show="", height=6,
                                           selectmode="none", takefocus=False)
        self.property_table.column("property", width=105, minwidth=80, stretch=False)
        self.property_table.column("value", width=89, minwidth=40)
        self.property_table.grid(row=0, column=0, sticky="ew")
        self.property_table.grid_remove()
        self.edit_button = ttk.Button(panel, text="Edit Properties…", command=self.edit_label)
        self.edit_button.pack(anchor="w", pady=(10, 0))

    def bind(self):
        keys = {
            "Insert": self.pick_symbol, "w": self.start_wire, "m": self.start_move,
            "r": lambda: self.transform(False), "R": lambda: self.transform(False),
            "F": lambda: self.transform(True), "f": self.fit,
            "q": self.edit_label, "l": lambda: self.set_mode("label"),
            "p": self.toggle_preview, "j": self.junction, "Delete": self.delete,
            "Escape": self.escape, "Return": self.finish_wire,
            "space": self.switch_elbow, "Control-n": self.new, "Control-o": self.open,
            "Control-s": self.save, "Control-S": lambda: self.save(True),
            "Control-z": self.undo, "Control-y": self.redo,
        }
        def call(action):
            action()
            return "break"
        for key, action in keys.items():
            self.root.bind(f"<{key}>", lambda event, fn=action: call(fn))
        self.canvas.bind("<Button-1>", self.press)
        self.canvas.bind("<Double-Button-1>", self.double_click)
        self.canvas.bind("<ButtonRelease-1>", self.release)
        self.canvas.bind("<Motion>", self.motion)
        self.canvas.bind("<Leave>", self.leave)
        self.canvas.bind("<Button-2>", self.pan_start)
        self.canvas.bind("<B2-Motion>", self.pan_motion)
        self.canvas.bind("<ButtonRelease-2>", lambda event: setattr(self, "pan", None))
        self.canvas.bind("<Configure>", self.resize_canvas)
        self.canvas.bind("<MouseWheel>", lambda event: self.zoom(event, 1.15 if event.delta > 0 else 1 / 1.15))
        self.canvas.bind("<Button-4>", lambda event: self.zoom(event, 1.15))
        self.canvas.bind("<Button-5>", lambda event: self.zoom(event, 1 / 1.15))

    def add_history(self):
        self.history.append(self.figure.snapshot())
        del self.history[:-100]
        self.future.clear()

    def undo(self):
        if self.history:
            self.future.append(self.figure)
            self.figure = self.history.pop()
            self.reset_selection()

    def redo(self):
        if self.future:
            self.history.append(self.figure)
            self.figure = self.future.pop()
            self.reset_selection()

    def reset_selection(self):
        self.selection.clear()
        self.set_mode("select")
        if self.preview:
            self.fit()

    def set_mode(self, mode, *, placing=None):
        if self.preview and mode != "select":
            self.toggle_preview()
        self.mode = mode
        self.placing = placing
        self.placing_text = self.figure.next_label(placing) if placing else ""
        if mode not in ("select", "move"):
            self.selection.clear()
        self.route.clear()
        self.drag = None
        self.marquee = None
        self.move_origin = self.selection_origin() if mode == "move" and len(self.selection) > 1 else None
        self.rotation, self.flipped = 0, False
        self.canvas.focus_set()
        self.refresh()

    def escape(self):
        if self.mode == "select" and self.marquee is None and self.drag is None:
            self.selection.clear()
        self.set_mode("select")

    def place(self, kind):
        self.set_mode("place", placing=kind)

    def pick_symbol(self):
        picker = tk.Toplevel(self.root)
        picker.title("Insert symbol")
        picker.transient(self.root)
        picker.resizable(False, False)
        picker.configure(bg=self.theme.panel)
        kinds = list(SYMBOLS)
        choices = tk.Listbox(picker, width=30, height=len(kinds), font=("Segoe UI", 10), exportselection=False,
                             bg=self.theme.tile, fg=self.theme.text, selectbackground=self.theme.active,
                             selectforeground=self.theme.text, highlightbackground=self.theme.border)
        choices.pack(padx=12, pady=(12, 6))
        for kind in kinds:
            choices.insert("end", SYMBOLS[kind].name)
        choices.selection_set(0)
        choices.focus_set()

        def use(event=None):
            if choices.curselection():
                self.place(kinds[choices.curselection()[0]])
                picker.destroy()

        ttk.Button(picker, text="Place symbol", command=use).pack(pady=(0, 12))
        choices.bind("<Double-Button-1>", use)
        picker.bind("<Return>", use)
        picker.bind("<Escape>", lambda event: picker.destroy())
        picker.grab_set()

    def start_wire(self):
        if self.mode == "wire" and self.route:
            self.finish_wire()
            return
        self.set_mode("wire")
        if self.pointer is not None:
            self.route = [self.snap(*self.pointer)]
            self.draw_overlay()

    def wire_target(self, point):
        return point in self.figure.pins or point in self.figure.marked or any(
            on_segment(point, wire) for wire in self.figure.wires)

    def extend_wire(self, point):
        if not self.route:
            self.route = [point]
        elif point != self.route[-1]:
            self.route.extend(orthogonal(self.route[-1], point, self.horizontal_first)[1:])

    def finish_wire(self, point=None):
        if self.mode != "wire" or not self.route:
            return
        if point is not None:
            self.extend_wire(point)
        elif self.pointer is not None:
            self.extend_wire(self.snap(*self.pointer))
        if len(self.route) > 1:
            self.add_history()
            self.figure.add_wire(self.route)
        self.route.clear()
        self.refresh()

    def switch_elbow(self):
        if self.mode == "wire":
            self.horizontal_first = not self.horizontal_first
            self.draw_overlay()

    def junction(self):
        if self.preview or self.pointer is None or self.mode != "select":
            return
        point = self.snap(*self.pointer)
        if self.wire_target(point) and (point in self.figure.marked or point not in self.figure.junctions):
            self.add_history()
            self.figure.toggle_junction(point)
            self.selection.clear()
            self.refresh()

    def screen(self, p):
        return self.origin[0] + p[0] * self.scale, self.origin[1] + p[1] * self.scale

    def world(self, x, y):
        return (x - self.origin[0]) / self.scale, (y - self.origin[1]) / self.scale

    def snap(self, x, y):
        return tuple(round(n) for n in self.world(x, y))

    def resize_canvas(self, event):
        previous_width, previous_height = self.viewport_size
        self.viewport_size = (event.width, event.height)
        if not self.initial_fit or self.preview:
            self.initial_fit = True
            self.fit()
        else:
            self.origin = (self.origin[0] + (event.width - previous_width) / 2,
                           self.origin[1] + (event.height - previous_height) / 2)
            self.draw()

    def fit(self):
        left, top, right, bottom = self.figure.bounds()
        labels = [label for device in self.figure.devices for label in device.label_layout() if label[1]]
        labels += [(n.label_at, n.text, n.style, n.label_anchor) for n in self.figure.notes if n.text]
        for (x, y), text, style, anchor in labels:
            half_width = sum(run[3] for run in self.label_runs(text, style, 25)) / 50
            x0 = x if anchor.endswith("w") else x - (2 if anchor.endswith("e") else 1) * half_width
            x1 = x if anchor.endswith("e") else x + (2 if anchor.endswith("w") else 1) * half_width
            left, right = min(left, x0 - 1), max(right, x1 + 1)
            top, bottom = min(top, y - 2), max(bottom, y + 2)
        wide, high = self.canvas.winfo_width(), self.canvas.winfo_height()
        if self.preview:
            width = self.canvas.winfo_fpixels("1i") * 85 / 25.4
            self.scale = min(width / (right - left), (high - 65) / (bottom - top))
        else:
            self.scale = min(34, (wide - 100) / (right - left), (high - 70) / (bottom - top))
        self.scale = max(3, self.scale)
        self.origin = ((wide - self.scale * (left + right)) / 2,
                       (high - self.scale * (top + bottom)) / 2)
        self.draw()

    def zoom(self, event, factor):
        if self.preview:
            return
        scale = min(90, max(6, self.scale * factor))
        if scale == self.scale:
            return
        x, y = self.world(event.x, event.y)
        self.scale = scale
        self.origin = event.x - x * self.scale, event.y - y * self.scale
        self.draw()

    def pan_start(self, event):
        if not self.preview:
            self.pan = (event.x, event.y), self.origin

    def pan_motion(self, event):
        if self.pan:
            (x, y), (ox, oy) = self.pan
            previous_x, previous_y = self.origin
            self.origin = ox + event.x - x, oy + event.y - y
            self.pointer = (event.x, event.y)
            self.canvas.move("scene", self.origin[0] - previous_x, self.origin[1] - previous_y)
            self.draw_grid()
            self.request_overlay()

    def toggle_preview(self):
        if self.preview:
            self.preview = False
            self.scale, self.origin = self.edit_view
            self.refresh()
            return
        self.set_mode("select")
        self.edit_view = self.scale, self.origin
        self.preview = True
        self.refresh()
        self.fit()

    def font_for(self, scale, script=False):
        pixels = max(5, round((SCRIPT_FONT_PT if script else FONT_PT) * scale * 25.4 / (GRID_MM * 72)))
        if pixels not in self.label_fonts:
            self.label_fonts[pixels] = font.Font(root=self.root, family="Cambria", size=-pixels)
        return self.label_fonts[pixels]

    def draw_shape(self, shape, color, tag=(), width=None, dash=None):
        draw_path(self.canvas, shape, self.screen, color, (*tag, self.layer),
                  width or max(0.8, self.scale * STROKE_PER_GRID), dash or "")

    def draw_circle(self, point, radius, *, fill, outline="", tags=()):
        x, y = self.screen(point)
        self.canvas.create_oval(x - radius, y - radius, x + radius, y + radius, fill=fill,
                                outline=outline, width=max(0.8, self.scale * STROKE_PER_GRID), tags=(*tags, self.layer))

    def label_runs(self, text, style, scale):
        for value, shift in preview_runs(text, style):
            typeface = self.font_for(scale, bool(shift))
            yield value, shift, typeface, typeface.measure(value)

    def draw_label(self, point, text, style, color, tags=(), anchor="center"):
        if not text:
            return
        base_height = self.font_for(self.scale).metrics("linespace")
        runs = ((*run, run[2].metrics("linespace")) for run in self.label_runs(text, style, self.scale))
        for at, value, typeface in place_runs(runs, base_height, self.screen(point), anchor):
            self.canvas.create_text(*at, text=value, anchor="nw",
                                    font=typeface, fill=color, tags=(*tags, self.layer))

    def draw_device(self, device, index=None, ghost=False):
        tag = () if index is None else (f"device:{index}",)
        label_tag = () if index is None else (f"device-label:{index}",)
        ink = PRINT_INK if self.preview else self.theme.ink
        color = self.theme.accent if ghost or (not self.preview and ("device", index) in self.selection) else ink

        def project(point):
            return self.screen(device.transform(point))

        draw_symbol(self.canvas, device.kind, project, self.scale, color, tags=(*tag, self.layer),
                    width=max(0.8, self.scale * STROKE_PER_GRID),
                    port_fill=PRINT_PAPER if self.preview else self.theme.canvas)
        label_color = self.theme.accent if not self.preview and ("device-label", index) in self.selection else color
        for at, text, style, anchor in device.label_layout():
            self.draw_label(at, text, style, label_color, label_tag, anchor)

    def draw_grid(self):
        c = self.canvas
        spacing = self.scale
        w, h = c.winfo_width(), c.winfo_height()
        layout = (w, h, spacing, self.theme) if not self.preview else ()
        x, y = (axis % spacing for axis in self.origin)
        if layout != self.grid_layout:
            c.delete("grid")
            c.configure(bg=PRINT_PAPER if self.preview else self.theme.canvas)
            if layout:
                color = self.theme.grid if spacing >= 10 else self.theme.fine_grid
                margin = 2 * spacing
                # Each edge is shared, and every intersection is a snap point.
                for row in range(-2, ceil(h / spacing) + 2):
                    cy = y + row * spacing
                    c.create_line(-margin, cy, w + margin, cy, fill=color, width=1, tags="grid")
                for column in range(-2, ceil(w / spacing) + 2):
                    cx = x + column * spacing
                    c.create_line(cx, -margin, cx, h + margin, fill=color, width=1, tags="grid")
                c.tag_lower("grid")
            self.grid_layout = layout
        elif layout and (x, y) != self.grid_phase:
            c.move("grid", x - self.grid_phase[0], y - self.grid_phase[1])
        self.grid_phase = (x, y)

    def draw(self):
        c = self.canvas
        self.draw_grid()
        c.delete("scene")
        self.layer = "scene"
        ink = PRINT_INK if self.preview else self.theme.ink

        self.drawn_wires = sorted(self.figure.wires)
        for index, wire in enumerate(self.drawn_wires):
            color = self.theme.accent if not self.preview and ("wire", wire) in self.selection else ink
            self.draw_shape(PathShape(wire), color, (f"wire:{index}",))
        for index, device in enumerate(self.figure.devices):
            self.draw_device(device, index)
        for point in self.figure.junctions:
            self.draw_circle(point, self.scale * JUNCTION_RADIUS_MM / GRID_MM, fill=ink)
        for index, note in enumerate(self.figure.notes):
            tag = (f"note:{index}",)
            color = self.theme.accent if not self.preview and ("note", index) in self.selection else ink
            for shape in arrow_shapes(note):
                self.draw_shape(shape, color, tag)
            self.draw_label(note.label_at, note.text, note.style, color, tag, note.label_anchor)

        self.terminals = {}
        if not self.preview and self.mode == "wire":
            wired = {point for wire in self.figure.wires for point in wire} | self.figure.marked
            for point in self.figure.pins - wired:
                self.draw_circle(point, 3.0, fill=self.theme.canvas, outline=self.theme.accent)
            for device in self.figure.devices:
                name = display_text(device.text, device.style) or SYMBOLS[device.kind].name
                for point, terminal in zip(device.pins, TERMINALS.get(device.kind, ())):
                    self.terminals.setdefault(point, f"{name} · {terminal}")
        self.draw_overlay()

    def request_overlay(self):
        if self.overlay_task is None:
            self.overlay_task = self.canvas.after(16, self.overlay_frame)

    def overlay_frame(self):
        self.overlay_task = None
        self.draw_overlay()

    def draw_overlay(self):
        if self.overlay_task is not None:
            self.canvas.after_cancel(self.overlay_task)
            self.overlay_task = None
        self.canvas.delete("overlay")
        self.layer = "overlay"
        if self.preview or self.pointer is None:
            if self.mode == "wire":
                self.selected_text.set("No selection")
            return
        point = self.snap(*self.pointer)
        accent = self.theme.accent
        if self.mode == "wire":
            self.selected_text.set(self.terminals.get(point, "No selection"))
            if self.route:
                path = self.route + orthogonal(self.route[-1], point, self.horizontal_first)[1:]
                if len(path) > 1:
                    self.draw_shape(PathShape(tuple(path)), accent, dash=(4, 3))
            self.draw_circle(point, 4.5, fill="", outline=accent)
        elif self.mode == "place" and self.placing:
            self.draw_device(self.new_device(point), ghost=True)
        elif self.mode in ("label", "arrow"):
            self.draw_circle(point, 3, fill=accent)
        elif self.marquee is not None and self.box_dragged(self.pointer):
            self.canvas.create_rectangle(*self.box_bounds(self.pointer), outline=accent, dash=(4, 3), tags="overlay")
        elif self.mode == "move" and self.selection:
            self.draw_move_ghost(point)
        elif self.drag and self.selection and point != self.drag:
            self.draw_move_ghost(point)

    def canvas_ref(self, item):
        tags = self.canvas.gettags(item)
        if not tags or ":" not in tags[0]:
            return None
        kind, number = tags[0].split(":")
        index = int(number)
        return kind, self.drawn_wires[index] if kind == "wire" else index

    def hit(self, x, y):
        for item in reversed(self.canvas.find_overlapping(x - 5, y - 5, x + 5, y + 5)):
            if ref := self.canvas_ref(item):
                return ref
        for index in range(len(self.figure.devices) - 1, -1, -1):
            px, py = self.screen(self.figure.devices[index].at)
            if abs(px - x) <= self.scale * 0.6 and abs(py - y) <= self.scale * 0.6:
                return "device", index
        return None

    def box_dragged(self, point):
        start, _, _ = self.marquee
        return max(abs(point[0] - start[0]), abs(point[1] - start[1])) >= 4

    def box_bounds(self, point):
        (x, y), _, _ = self.marquee
        return min(x, point[0]), min(y, point[1]), max(x, point[0]), max(y, point[1])

    def enclosed_items(self, bounds):
        x0, y0, x1, y1 = bounds
        tags = {tags[0] for item in self.canvas.find_enclosed(*bounds)
                if (tags := self.canvas.gettags(item)) and ":" in tags[0]}
        items = set()
        for tag in tags:
            left, top, right, bottom = self.canvas.bbox(tag)
            if x0 <= left and y0 <= top and right <= x1 and bottom <= y1:
                items.add(self.canvas_ref(self.canvas.find_withtag(tag)[0]))
        return items

    def new_device(self, point):
        kind = self.placing
        return Device(kind, point, self.placing_text, rotation=self.rotation, flipped=self.flipped)

    def press(self, event):
        self.canvas.focus_set()
        self.pointer = (event.x, event.y)
        if self.preview:
            return
        point = self.snap(*self.pointer)
        if self.mode == "place" and self.placing:
            self.add_history()
            self.figure.add_device(self.new_device(point))
            self.selection = {("device", len(self.figure.devices) - 1)}
            self.set_mode("select")
            return
        elif self.mode == "wire":
            if self.route and point != self.route[-1] and self.wire_target(point):
                self.finish_wire(point)
            else:
                self.extend_wire(point)
                self.draw_overlay()
            return
        elif self.mode in ("label", "arrow"):
            note = Note(point, "", arrow=self.mode == "arrow")
            edited = LabelDialog(self.root, note, self.theme).result
            if edited is not None and (edited.text or note.arrow):
                self.add_history()
                self.figure.notes.append(edited)
                self.selection = {("note", len(self.figure.notes) - 1)}
            self.set_mode("select")
            return
        elif self.mode == "move":
            self.commit_move(point)
            self.set_mode("select")
            return
        target = self.hit(event.x, event.y)
        toggle = bool(event.state & CTRL)
        if toggle or target is None:
            self.drag = None
            self.marquee = (self.pointer, toggle, target)
            self.draw_overlay()
            return
        group_hit = len(self.selection) > 1 and any(selection_key(ref) == selection_key(target) for ref in self.selection)
        if target not in self.selection and not group_hit:
            self.selection = {target}
            self.refresh()
        self.drag = point

    def double_click(self, event):
        if self.preview:
            return
        if self.mode == "wire":
            self.finish_wire(self.snap(event.x, event.y))
        elif self.mode == "select":
            if event.state & CTRL:
                self.press(event)
            elif target := self.hit(event.x, event.y):
                self.selection = {target}
                self.refresh()
                self.edit_label()
            else:
                self.press(event)

    def release(self, event):
        self.pointer = (event.x, event.y)
        if self.marquee is not None:
            _, toggle, target = self.marquee
            if self.box_dragged(self.pointer):
                hits = self.enclosed_items(self.box_bounds(self.pointer))
            else:
                hits = {target} if toggle and target is not None else set()
            self.selection = combine_selection(self.selection, hits, toggle)
            self.marquee = None
            self.refresh()
            return
        point = self.snap(*self.pointer)
        if self.drag is not None:
            if point != self.drag:
                self.commit_move(point)
            self.drag = None
            self.refresh()

    def motion(self, event):
        previous = self.snap(*self.pointer) if self.pointer is not None else None
        self.pointer = (event.x, event.y)
        if self.marquee is not None or ((self.mode != "select" or self.drag is not None) and previous != self.snap(*self.pointer)):
            self.request_overlay()

    def leave(self, event):
        self.pointer = None
        self.draw_overlay()

    def single_selection(self):
        return next(iter(self.selection)) if len(self.selection) == 1 else None

    def selected(self):
        if ref := self.single_selection():
            role, index = ref
            if role in ("device", "device-label"):
                return self.figure.devices[index]
            if role == "note":
                return self.figure.notes[index]
        return None

    def start_move(self):
        if not self.selection and self.pointer is not None:
            if target := self.hit(*self.pointer):
                self.selection = {target}
        if self.selection:
            self.set_mode("move")

    def selection_origin(self):
        role, key = min(self.selection)
        if role == "wire":
            return tuple(round((a + b) / 2) for a, b in zip(*key))
        if role == "note":
            return self.figure.notes[key].at
        device = self.figure.devices[key]
        return tuple(round(value) for value in device.label_at) if role == "device-label" else device.at

    def moved_item(self, point):
        item = self.selected()
        role, _ = self.single_selection()
        if self.drag is not None:
            dx, dy = point[0] - self.drag[0], point[1] - self.drag[1]
        else:
            anchor = item.label_at if role == "device-label" else item.at
            dx, dy = point[0] - round(anchor[0]), point[1] - round(anchor[1])
        if role == "device-label":
            return replace(item, label_shift=(item.label_shift[0] + dx, item.label_shift[1] + dy))
        return replace(item, at=(item.at[0] + dx, item.at[1] + dy),
                       rotation=(item.rotation + self.rotation) % 4, flipped=item.flipped != self.flipped)

    def draw_move_ghost(self, point):
        if len(self.selection) > 1:
            dx, dy = self.group_delta(point)
            for role, key in sorted(self.selection):
                if role == "wire":
                    path = tuple((x + dx, y + dy) for x, y in key)
                    self.draw_shape(PathShape(path), self.theme.accent, dash=(4, 3))
                elif role == "note":
                    note = self.figure.notes[key]
                    self.draw_object_ghost(role, replace(note, at=(note.at[0] + dx, note.at[1] + dy)))
                else:
                    device = self.figure.devices[key]
                    self.draw_object_ghost(role, replace(device, at=(device.at[0] + dx, device.at[1] + dy)))
            return
        role, _ = self.single_selection()
        if role == "wire":
            self.draw_shape(PathShape(tuple(self.moved_wire(point))), self.theme.accent, dash=(4, 3))
        else:
            self.draw_object_ghost(role, self.moved_item(point))

    def draw_object_ghost(self, role, item):
        if role == "device-label":
            for at, text, style, anchor in item.label_layout():
                self.draw_label(at, text, style, self.theme.accent, anchor=anchor)
        elif isinstance(item, Device):
            self.draw_device(item, ghost=True)
        else:
            for shape in arrow_shapes(item):
                self.draw_shape(shape, self.theme.accent)
            self.draw_label(item.label_at, item.text, item.style, self.theme.accent, anchor=item.label_anchor)

    def commit_move(self, point):
        if len(self.selection) > 1:
            self.move_group(point)
            return
        role, key = self.single_selection()
        if role == "wire":
            wire = key
            path = self.moved_wire(point)
            if tuple(dict.fromkeys(path)) != wire:
                self.add_history()
                self.figure.wires.remove(wire)
                self.figure.add_wire(path)
                self.selection.clear()
            return
        item = self.moved_item(point)
        if item != self.selected():
            self.replace_selected(item)

    def group_delta(self, point):
        origin = self.drag if self.drag is not None else self.move_origin
        return point[0] - origin[0], point[1] - origin[1]

    def move_group(self, point):
        dx, dy = self.group_delta(point)
        if not (dx or dy):
            return
        self.add_history()
        devices = {key for role, key in self.selection if role == "device"}
        wires = {key for role, key in self.selection if role == "wire"}
        new_wires = self.figure.translate_geometry(devices, wires, (dx, dy)) if devices or wires else set()
        for role, key in self.selection:
            if role == "note":
                note = self.figure.notes[key]
                self.figure.notes[key] = replace(note, at=(note.at[0] + dx, note.at[1] + dy))
            elif role == "device-label":
                device = self.figure.devices[key]
                x, y = device.label_shift
                self.figure.devices[key] = replace(device, label_shift=(x + dx, y + dy))
        self.selection = {ref for ref in self.selection if ref[0] != "wire"} | {("wire", wire) for wire in new_wires}

    def moved_wire(self, point):
        _, wire = self.single_selection()
        reference = self.drag or tuple(round((a + b) / 2) for a, b in zip(*wire))
        delta = point[0] - reference[0], point[1] - reference[1]
        return self.figure.wire_move_path(wire, delta)

    def replace_selected(self, item):
        role, index = self.single_selection()
        self.add_history()
        if role == "note":
            self.figure.notes[index] = item
        else:
            self.figure.replace_device(index, item)
        self.refresh()

    def can_transform(self, item):
        if self.preview:
            return False
        if self.mode == "place":
            return self.placing is not None
        selected = self.single_selection()
        if self.mode == "move" and selected and selected[0] == "device-label":
            return False
        return isinstance(item, Device) or (isinstance(item, Note) and item.arrow)

    def transform(self, flip):
        item = self.selected()
        if not self.can_transform(item):
            return
        if self.mode in ("place", "move"):
            if flip:
                # Reflect the preview across the canvas's vertical axis at any rotation.
                base_rotation = item.rotation if item is not None else 0
                self.rotation = (-2 * base_rotation - self.rotation) % 4
                self.flipped = not self.flipped
            else:
                self.rotation = (self.rotation + 1) % 4
            self.draw_overlay()
            return
        if flip:
            self.replace_selected(replace(item, rotation=-item.rotation % 4, flipped=not item.flipped))
        else:
            self.replace_selected(replace(item, rotation=(item.rotation + 1) % 4))

    def edit_label(self):
        item = self.selected()
        if item is None or self.preview:
            return
        edited = LabelDialog(self.root, item, self.theme).result
        if edited is not None and edited != item:
            self.replace_selected(edited)
        self.canvas.focus_set()

    def delete(self):
        if not self.selection or self.preview:
            return
        self.add_history()
        wires = {key for role, key in self.selection if role == "wire"}
        self.figure.wires.difference_update(wires)
        for key in sorted((key for role, key in self.selection if role == "note"), reverse=True):
            self.figure.notes.pop(key)
        for role, key in self.selection:
            if role == "device-label":
                self.figure.devices[key] = replace(self.figure.devices[key], text="")
        for key in sorted((key for role, key in self.selection if role == "device"), reverse=True):
            self.figure.devices.pop(key)
        if wires:
            remaining = {point for edge in self.figure.wires for point in edge} | self.figure.pins
            self.figure.marked.difference_update({point for edge in wires for point in edge} - remaining)
        self.reset_selection()

    def refresh_inspector(self, item):
        fields = ()
        if not self.preview:
            if len(self.selection) > 1:
                counts = Counter(role for role, _ in self.selection)
                fields = (("Selected", str(len(self.selection))),) + tuple(
                    (label, str(counts[role])) for role, label in (("device", "Devices"), ("wire", "Wires"),
                                                                  ("device-label", "Device labels"), ("note", "Annotations"))
                    if counts[role])
            elif isinstance(item, Device):
                kind = SYMBOLS[item.kind].name.split(" · ", 1)[0]
                fields = (("Device type", kind), ("Device name", display_text(item.text, item.style) or "—"),
                          ("Number of pins", str(len(SYMBOLS[item.kind].pins))), ("Position", str(item.at)),
                          ("Rotation", f"{(item.rotation % 4) * 90}°"), ("Mirrored", "Yes" if item.flipped else "No"))
            elif isinstance(item, Note):
                fields = (("Object type", "Current arrow" if item.arrow else "Text label"),
                          ("Text", display_text(item.text, item.style) or "—"), ("Position", str(item.at)))
                if item.arrow:
                    fields += (("Rotation", f"{(item.rotation % 4) * 90}°"), ("Mirrored", "Yes" if item.flipped else "No"))
            elif (ref := self.single_selection()) and ref[0] == "wire":
                start, end = ref[1]
                fields = (("Object type", "Wire segment"), ("Start", str(start)), ("End", str(end)))

        self.edit_button.state(["!disabled" if item is not None and not self.preview else "disabled"])
        self.selected_text.set("No selection")
        if fields == self.selection_fields:
            return
        self.selection_fields = fields
        self.property_table.delete(*self.property_table.get_children())
        if fields:
            self.selection_message.grid_remove()
            self.property_table.configure(height=len(fields))
            for index, row in enumerate(fields):
                self.property_table.insert("", "end", values=row, tags=("alternate",) if index % 2 else ())
            self.property_table.grid()
        else:
            self.property_table.grid_remove()
            self.selection_message.grid()

    def refresh(self):
        self.active_tool.set(self.mode if self.mode in self.tools else "")
        self.paper_on.set(self.preview)
        self.undo_button.state(["!disabled" if self.history else "disabled"])
        self.redo_button.state(["!disabled" if self.future else "disabled"])
        for kind, widget in self.symbol_buttons.items():
            widget.set_selected(kind == self.placing)
        selected = self.selected()
        self.flip_button.state(["!disabled" if self.can_transform(selected) else "disabled"])
        self.refresh_inspector(selected)
        dirty = " *" if self.figure != self.saved else ""
        name = self.file.stem if self.file else self.name
        self.root.title(f"Analog Figures — {name}{dirty}")
        self.draw()

    @property
    def name(self):
        return getattr(self, "default_name", "Untitled figure")

    def show_status(self, text, *, persistent=False):
        if self.status_task is not None:
            self.root.after_cancel(self.status_task)
            self.status_task = None
        self.status.set(text)
        if text and not persistent:
            self.status_task = self.root.after(5000, self.clear_status)

    def clear_status(self):
        self.status_task = None
        self.status.set("")

    def confirm_replace(self):
        if self.figure == self.saved:
            return True
        answer = messagebox.askyesnocancel("Unsaved edits", "Save the current figure?", parent=self.root)
        return self.save() if answer else answer is False

    def set_figure(self, figure, file, name):
        self.figure, self.file, self.default_name = figure, file, name
        self.saved = figure.snapshot()
        self.history.clear()
        self.future.clear()
        self.reset_selection()
        self.fit()

    def new(self):
        if self.confirm_replace():
            self.set_figure(Figure(), None, "Untitled figure")

    def open(self):
        if not self.confirm_replace():
            return
        file = filedialog.askopenfilename(parent=self.root, title="Open figure", filetypes=[("Figure project", "*.json")])
        if file:
            try:
                path = Path(file)
                self.set_figure(Figure.load(path), path, path.stem)
            except (OSError, ValueError) as error:
                messagebox.showerror("Could not open figure", str(error), parent=self.root)

    def destination(self, extension, title, description):
        proposed = self.file.stem if self.file else self.name.lower().replace(" ", "-")
        file = filedialog.asksaveasfilename(parent=self.root, title=title, defaultextension=extension,
                                           initialfile=proposed + extension,
                                           filetypes=[(description, "*" + extension)])
        return Path(file) if file else None

    def save(self, force=False):
        file = (None if force else self.file) or self.destination(".json", "Save figure", "Figure project")
        if file is None:
            return False
        try:
            self.figure.save(file)
        except OSError as error:
            messagebox.showerror("Could not save figure", str(error), parent=self.root)
            return False
        self.file = file
        self.saved = self.figure.snapshot()
        self.refresh()
        self.show_status(f"Saved {file.name}")
        return True

    def export_source(self):
        if self.exporting:
            return
        file = self.destination(".tex", "Export standalone TeX", "LaTeX source")
        if file:
            try:
                file.write_text(export_tex(self.figure), encoding="utf-8", newline="\n")
                self.show_status(f"Exported {file.name}")
            except OSError as error:
                messagebox.showerror("Could not export TeX", str(error), parent=self.root)

    def export_pdf(self):
        self.export_rendered(".pdf", "Export vector PDF", "PDF file", self.render_pdf)

    def export_image(self):
        self.export_rendered(".png", "Export PNG image", "PNG image", export_png)

    def export_rendered(self, extension, title, description, render):
        if self.exporting:
            return
        file = self.destination(extension, title, description)
        if file:
            self.exporting = True
            self.export_button.state(["disabled"])
            self.show_status(f"Exporting {extension[1:].upper()}…", persistent=True)
            Thread(target=self.build_export, args=(file, extension, self.figure.snapshot(), render), daemon=True).start()
            self.root.after(100, self.check_export)

    def render_pdf(self, figure, file):
        tex = file.with_suffix(".tex")
        tex.write_text(export_tex(figure), encoding="utf-8", newline="\n")
        compile_pdf(tex, self.engine)

    def build_export(self, file, extension, figure, render):
        try:
            with TemporaryDirectory(dir=file.parent) as directory:
                output = Path(directory) / f"figure{extension}"
                render(figure, output)
                output.replace(file)
        except (OSError, RuntimeError, ValueError, OverflowError) as error:
            self.results.put((file, extension, str(error)[-2500:]))
        else:
            self.results.put((file, extension, None))

    def check_export(self):
        try:
            file, extension, error = self.results.get_nowait()
        except Empty:
            self.root.after(100, self.check_export)
            return
        self.exporting = False
        self.export_button.state(["!disabled"])
        if error:
            self.show_status("")
            messagebox.showerror(f"Could not export {extension[1:].upper()}", error, parent=self.root)
        else:
            self.show_status(f"Exported {file.name}")

    def close(self):
        if self.exporting:
            self.show_status("Wait for the export to finish before closing.", persistent=True)
        elif self.confirm_replace():
            self.root.destroy()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project", type=Path, nargs="?", help="open a saved figure project")
    parser.add_argument("--engine", choices=("pdflatex", "tectonic"), help="local PDF compiler")
    args = parser.parse_args()
    try:
        figure = Figure.load(args.project) if args.project else Figure()
    except (OSError, ValueError) as error:
        parser.exit(1, f"Could not open figure: {error}\n")
    root = tk.Tk()
    Editor(root, figure, args.project, args.engine)
    root.mainloop()


if __name__ == "__main__":
    main()

# HekSchem

HekSchem is an editor for drawing publication-ready circuit schematics. The browser and desktop editors share an editable JSON project format.

## Browser editor

The browser editor lives in `web/`. To open it locally, run this command from the project folder, then visit [the local editor](http://127.0.0.1:8765/).

```sh
python -m http.server 8765 --bind 127.0.0.1 --directory web
```

Start with a blank canvas, place symbols from the library, and wire their pins with **Wire**. The browser editor supports label editing, box selection, Ctrl-click selection, move, flip, rotate, undo, redo, and an 85 mm paper preview. **Open** reads desktop project files. **Save** downloads an editable JSON project. The **Export** menu downloads SVG, PNG, and standalone CircuiTikZ. All editing and exports run on your device.

The repository includes a GitHub Pages workflow that publishes `web/`. In the repository’s Pages settings, select **GitHub Actions** as the source and run **Publish HekSchem**.

## Desktop editor

Run this from the project folder:

```sh
python editor.py
```

The editor opens to a blank canvas. Use **File → New** to start a new figure or **File → Open** to load a saved project. Click a symbol drawing or its name in the left panel, or press **Insert** to choose from a list. Click **Symbols** to collapse the library, or click a family heading to fold that group. **Drawing Tools** contains Wire, Label, and Current Arrow.

| Action | Control |
| --- | --- |
| Place a device | **Insert** or pick a symbol in the sidebar, then click the grid |
| Draw a wire | Hover over a pin or grid point and press **W**, or choose **Drawing Tools → Wire** and click a start point. Click corners and finish on a pin or existing wire. Use **Space** to switch the elbow and **Enter** to finish at an open end |
| Toggle a manual junction at a crossing | In Select mode, hover over the crossing and press **J** |
| Select multiple objects | In **Select** mode, drag a box from empty space to select enclosed objects. **Ctrl+click** toggles one object. **Ctrl+drag** toggles enclosed objects and keeps the selection outside the box |
| Move a selection | Drag it or press **M**. A group moves as one edit and attached wires stretch with the move |
| Rotate or flip | **Shift+R** to rotate. Use **Flip** or **Shift+F** to reflect a device or current arrow horizontally |
| Add or edit a label | **L** then click to place a label. Double-click a device or label, or select it and press **Q**, to edit its properties |
| Navigate | Mouse wheel to zoom, middle-button drag to pan, **F** to fit, **P** for 85 mm paper preview |
| Switch themes | **View → Dark Mode**. Paper Preview and exports use a white background |
| Save or undo | **Ctrl+S** saves a JSON project. **Ctrl+Z** and **Ctrl+Y** undo and redo |

The placement, wiring, move, and transform shortcuts follow [Xschem's editor commands](https://xschem.sourceforge.io/stefan/xschem_man/commands.html). Devices snap to the square grid's intersections. Moving a device or label by one grid step moves it by one square. Branch junctions have filled dots, and interior crossings stay separate until you join them. The paper preview hides the grid and approximates the LaTeX lettering at a single-column width.

Select a device to see its type, name, pin count, position, and orientation in the **Selection** panel. Use **Edit Properties** to change its label. Selecting a wire shows its endpoints, and selecting a group shows its object counts.

### Labels

The default **Simple** label format accepts `V_BIAS` for a subscript, `V^2` for a superscript, and `I_BIAS = 100 uA` for a current label with `µA`. For a multi-word subscript, use braces as in `V_{input bias}`. Choose **Plain text** to keep the input literal or **LaTeX** for advanced math. Device labels can be dragged independently. Transistor labels start beside the upper lead, close to the body.

### Export a figure

Open **Export** and choose **TeX**, **PDF**, or **PNG Image**. TeX is editable standalone source. PDF uses `pdflatex` with `standalone` and `circuitikz` installed, or Tectonic, from `PATH`. To pick an engine explicitly, launch with `python editor.py --engine tectonic`.

PNG exports the cropped paper view at 600 dpi on white. It uses the same label rendering as the canvas, including simple subscripts and units. For full LaTeX typesetting, use PDF. PNG uses Pillow and runs without a LaTeX installation. Install Pillow if it is missing with `python -m pip install Pillow`.

## Smoke test

```sh
python -B -m unittest discover -s tests -v
node --test tests/web-model.test.mjs
```

The tests cover labels, junctions, selection, moves, project serialization, and figure export.

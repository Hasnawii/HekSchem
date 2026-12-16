# SchemHek

SchemHek is a browser-based circuit schematic editor for documentation. It starts with a blank canvas. Project files stay on your device, and the browser generates all figure exports.

## Open the editor

Anyone can open the editor in a modern browser. It works without an installation, a GitHub account, or a copy of this repository. [Launch SchemHek](https://hasnawii.github.io/SchemHek/)

## Draw and save

Place a symbol from the library, then use **Drawing tools → Wire** to connect its pins. A branch junction gets a filled dot. To join wires that cross, hover over the crossing in **Select** mode and press **J**.

To draw a shared supply rail, place two or more upright **Supply** symbols at the same height and wire their top caps together. The rail shows one label at the right. It shows repeated names once and separates distinct names with a slash. Remove the connecting wire to restore the individual caps and labels.

| Action | Control |
| --- | --- |
| Select multiple objects | Drag a box in **Select** mode. **Ctrl+click** toggles one object and **Ctrl+drag** toggles objects inside the box. |
| Move the selection | Drag it or press **M** and use the mouse or arrow keys. Each arrow key moves one grid square. Click or press **Enter** to place it. Press **Esc** to cancel. |
| Adjust the grid | Press **G** to halve the spacing or **Shift+G** to double it. The spacing ranges from 0.25 to 8, with 1 as the default. |
| Pan | Choose **Pan** and drag, hold **Space** while dragging in **Select** mode, or drag with the middle mouse button. On touchscreens, drag with two fingers. |
| Zoom | Scroll or pinch on the canvas. |
| Edit an object | Use **Selection** to edit its name, label format, position, or orientation. |
| Delete the selection | Click **Delete** in the toolbar or press **Backspace** or **Delete**. |
| Cut, copy, and paste | Use the toolbar buttons or press **Ctrl+X**, **Ctrl+C**, or **Ctrl+V**. |
| Undo and redo | **Ctrl+Z** and **Ctrl+Shift+Z** |

The **Keyboard shortcuts** button lists the remaining controls. On macOS, use **Command** for shortcuts that use **Ctrl**.

On phones, use the library button to choose a drawing tool or symbol. On narrow screens, select an object and tap **Properties** to edit it.

The toolbar stores cut and copied objects in the current editor tab, so Paste works even when system clipboard access is unavailable. Pasted copies get the next available device numbers. For example, copying `M_1` and `M_2` gives `M_3` and `M_4` if those numbers are free. Custom names and standalone labels keep their text.

The library groups transistors, passives, diodes, sources and terminals, switches, and amplifiers and blocks. It includes N- and P-channel JFETs, LEDs, Zener and Schottky diodes, polarized capacitors, potentiometers, transformers, single cells, two-cell batteries, AC voltage sources, and SPST and SPDT switches.

The default **Simple** label format accepts `V_BIAS` for a subscript, `V^2` for a superscript, and `I_BIAS = 100 uA` for a current label with µA. Use braces for multi-word scripts, as in `V_{input bias}`. **Plain text** keeps the input literal. **LaTeX** uses the same supported math syntax in the inspector, on the canvas, and in exports. Drag a device label to reposition it independently of its symbol.

Choose **Label font** in the toolbar to set the typeface for all schematic labels. The choice is stored in the project and also applies to labels added later. Liberation Serif matches the metrics of Times New Roman, and Liberation Sans matches the metrics of Arial. PDF and SVG embed the selected font, and PNG uses it for rendering. CircuiTikZ uses the corresponding LaTeX style, including New TX for Liberation Serif and Helvetica-style text for Liberation Sans.

**Save** asks for a filename and downloads an editable JSON project. **Open** reads saved version 1 and version 2 schematics locally in your browser. It checks the project format and rejects invalid or oversized files before replacing the current drawing.

## Export figures

Choose **Export → PDF vector figure** to download a cropped PDF with vector strokes and selectable labels. PDF and image export use the same label preview as the canvas. If a label needs characters outside the bundled PDF font, the browser opens its print dialog. Choose **Save as PDF** there. For full LaTeX typesetting, export CircuiTikZ and compile it in your LaTeX setup.

The **Export** menu also offers SVG, PNG, and standalone CircuiTikZ source. CircuiTikZ supports LaTeX math labels with Greek symbols, scripts, fractions, square roots, and common formatting commands such as `\mathrm` and `\text`. If an export flags a label, edit the expression or choose **Plain text** to print it as typed.

Use **Figure Preview** or press **P** to review the drawing on white with the grid and selection highlights hidden. The preview fits the drawing to the window, and you can zoom in to check details. Preview zoom affects only the view on screen.

## Development

Run `node --test` with Node.js 24. For browser tests, run `npm ci`, `npx playwright install --only-shell chromium`, and `npm run test:browser`. Run `node tests/tex/compile.mjs` with TeX Live to check CircuiTikZ compilation.

## License

SchemHek’s original code and documentation are available under the [MIT License](LICENSE). Bundled libraries and fonts are distributed under their own licenses.

### Third-party licenses

- **jsPDF 4.2.1** generates vector PDFs. The site includes the unmodified MIT-licensed browser bundle and its third-party notices. [jsPDF release](https://github.com/parallax/jsPDF/releases/tag/v4.2.1) · [MIT license](web/vendor/jsPDF-LICENSE.txt) · [Bundled notices](web/vendor/jsPDF-BUNDLED-LICENSES.txt)
- **DejaVu 2.37** provides the schematic label fonts. The site includes the unmodified Serif, Sans, and Sans Mono fonts with their upstream license and attribution. [DejaVu release](https://github.com/dejavu-fonts/dejavu-fonts/releases/tag/version_2_37) · [Font license](web/vendor/DejaVu-LICENSE.txt)
- **Liberation Fonts 2.1.5** provides Liberation Serif and Liberation Sans. The site includes the unmodified fonts under the SIL Open Font License. [Liberation release](https://github.com/liberationfonts/liberation-fonts/releases/tag/2.1.5) · [Font license](web/vendor/Liberation-OFL.txt)

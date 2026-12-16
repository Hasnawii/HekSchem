# SchemHek

Draw circuit schematics for documentation in your browser. Your drawings and exports stay on your device.

[Open SchemHek](https://hasnawii.github.io/SchemHek/)

Chromium is the tested browser for this release. See the [release notes](CHANGELOG.md) for current limits.

![Two-stage RC filter in SchemHek, with the first resistor selected and its label and position open for editing](docs/editor.png)

## Draw and save

1. Choose a symbol in the library and click the canvas to place it. Use **Wire** to connect pins. A dot marks a junction. Press **J** over a crossing to join or separate the wires.
2. Select a device to edit its label or position. **Simple** formats `V_OUT`, `V^2` and `100 uA`. **Plain text** keeps the exact characters. **LaTeX** supports math expressions such as `\frac{I}{2}`. Drag a label to move it independently.
3. Choose **Save** to name and download an editable JSON project. Use **Open** to resume work.

For local recovery, choose **Drafts → Autosave in this tab**. It starts off. After a reload, open **Drafts** and choose **Restore**. Saving the project or turning off autosave clears its draft. Use the JSON file to move between browsers or devices.

For a shared supply rail, wire the top bars of two upright **Supply** symbols at the same height. The rail displays each distinct label once.

## Export a figure

Use **Figure Preview** to check the drawing without the grid or selection highlights.

| Format | When to use it |
| --- | --- |
| PDF | A cropped vector figure with selectable labels, including styled math. For characters missing from the bundled fonts, choose **Save as PDF** in the print dialog. |
| SVG | Editable vector artwork with full embedded fonts. A labeled figure can be about 0.5–1 MB with a single DejaVu font. |
| SVGZ | The same SVG compressed without loss. Choose this when the receiving application supports `.svgz`. |
| PNG | A raster image for applications that need one. |
| CircuiTikZ | Standalone TeX source for LaTeX typesetting. Spacing can differ from the browser preview. Liberation Serif requires the New TX packages. |

## Contributing

See the [contributor guide](CONTRIBUTING.md) for tests and instructions for adding symbols.

## License

SchemHek's code and documentation use the [MIT License](LICENSE). Bundled dependencies retain their own licenses.

- [jsPDF 4.2.1](web/vendor/jsPDF-LICENSE.txt) and [bundled notices](web/vendor/jsPDF-BUNDLED-LICENSES.txt)
- [DejaVu 2.37](web/vendor/DejaVu-LICENSE.txt)
- [Liberation Fonts 2.1.5](web/vendor/Liberation-OFL.txt)
- [IBM Plex Sans](https://github.com/IBM/plex) for the [SchemHek brand artwork](brand/README.md) · [SIL Open Font License](brand/OFL.txt)
- SchemHek Script and SchemHek Double are renamed subsets of [Noto Sans Math 3.000](https://github.com/google/fonts/tree/main/ofl/notosansmath), with script and double-struck glyphs mapped to Latin letters. [SIL Open Font License](web/vendor/NotoSansMath-OFL.txt)

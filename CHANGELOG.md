# Changelog

## v0.1.0

The first public release of SchemHek, a browser-based editor for drawing circuit schematics for documentation.

[Open the live editor](https://hasnawii.github.io/SchemHek/)

- Draw and wire symbols on a snap grid. Label figures with simple notation, plain text, or a supported subset of LaTeX.
- Download editable JSON projects and enable optional draft recovery in the current browser.
- Export cropped vector PDF, SVG, losslessly compressed SVGZ, PNG, and standalone CircuiTikZ.

### Known limits

- **Symbol library.** This release includes 30 built-in symbols.
- **Browser coverage.** Chromium is the tested browser. Touch gestures were checked with Chromium's touch emulation. SVGZ export requires browser support for `CompressionStream`, and draft recovery requires browser storage.
- **SVG file size.** SVG embeds complete font files. A labeled figure with one DejaVu font can be about 0.5 MB with Serif or 1 MB with Sans. SVGZ compresses the same drawing and fonts without loss and requires compatible software.
- **LaTeX rendering.** Math spacing can differ between the browser preview and compiled CircuiTikZ. Compiling a Liberation Serif export requires the New TX packages `newtxtext` and `newtxmath` in your TeX installation.
- **PDF fonts.** Labels with characters outside the bundled fonts may open the browser's print dialog. Choose **Save as PDF** there.

# Contributing to SchemHek

Serve the [web](web/) directory with a static HTTP server to work on the editor. The source runs directly in a browser.

## Run the checks

Use Node.js 24. Install the browser test dependencies once.

```sh
npm ci
npx playwright install --only-shell chromium
```

- `npm test` checks the drawing model, project validation, labels and exports.
- `npm run test:browser` tests the editor in Chromium. CI runs the same tests against the versioned files produced by `npm run build`.
- `npm run test:tex` compiles a figure in each supported font with pdfLaTeX. The [CI workflow](.github/workflows/pages.yml) lists the TeX Live packages. With Tectonic, use `npm run test:tex -- --tectonic`.

## Add a symbol

1. Define a unique key in [symbols.js](web/symbols.js). Saved projects use this key, so keep it stable. Set the display name and either a numbering prefix or a default label.
2. Define pins and shape points in grid units relative to the placement point. Positive x goes right and positive y goes down. End each lead at its pin. Use the resistor as a simple example.
3. Add the key to exactly one entry in `symbolGroups`. The library, canvas and exports share the geometry.
4. Run the checks above. Verify the symbol with attached wires, rotate and flip it, then inspect label clearance in **Figure Preview**.

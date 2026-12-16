import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { exportFigure } from '../web/export.js';
import { schematicFonts } from '../web/fonts.js';
import { labelTex, parseLatex, previewRuns } from '../web/format.js';
import { addDevice, emptyFigure, newDevice, readFigure } from '../web/model.js';
import { exportTex } from '../web/tex.js';

test('simple and legacy LaTeX labels render microamp units', () => {
  assert.deepEqual(previewRuns('I_BIAS = 100 uA', 'simple'), [['I', 0], ['BIAS', 1], [' = 100\u202fµA', 0]]);
  assert.equal(labelTex('I_BIAS = 100 uA', 'simple'), String.raw`\(I_{\mathrm{BIAS}}=100\,\mu\mathrm{A}\)`);
  assert.equal(labelTex(String.raw`100\,\muA`, 'latex'), String.raw`\(100\,\mu\mathrm{A}\)`);
});

test('plain text, simple notation, and braced LaTeX have distinct label rules', () => {
  assert.deepEqual(previewRuns('C_1', 'plain'), [['C_1', 0]]);
  assert.deepEqual(previewRuns('C_1', 'simple'), [['C', 0], ['1', 1]]);
  const latex = parseLatex(String.raw`V_{\mathrm{OUT}}^2`);
  assert.deepEqual(latex.map(node => node.type), ['text', 'script', 'script']);
  assert.equal(latex[1].children[0].name, 'mathrm');
  assert.equal(labelTex('C_1', 'plain'), String.raw`C\_1`);
  assert.equal(labelTex('C_1', 'simple'), String.raw`\(C_{1}\)`);
});

test('LaTeX export serializes supported math and literal text', () => {
  const label = String.raw`V_{\mathrm{OUT}}^2+\frac{\alpha}{\sqrt{2}}+\text{a_b & 50%}`;
  assert.equal(labelTex(label, 'latex'),
    String.raw`\(V_{\mathrm{OUT}}^{2}+\frac{\alpha}{\sqrt{2}}+\text{a\_b \& 50\%}\)`);
  assert.equal(labelTex(String.raw`\beta_\alpha`, 'latex', 'sans'), String.raw`\(\mathsf{\beta_{\alpha}}\)`);
});

test('LaTeX export rejects unknown commands and malformed math without changing the project', () => {
  for (const [label, error] of [
    [String.raw`\extraLabelMacro{V}`, /unsupported/],
    [String.raw`V_{\mathrm{OUT}`, /Balance the braces/],
    ['V}', /Balance the braces/],
    [String.raw`\frac{1}`, /Use braces/],
    ['V^^2', /Add a value/],
    ['V_1_2', /one subscript/],
    ['V % note', /supported math symbols/],
    ['{'.repeat(33) + 'V' + '}'.repeat(33), /32 nested groups/],
  ]) assert.throws(() => labelTex(label, 'latex'), error, label);

  const figure = emptyFigure();
  addDevice(figure, { ...newDevice(figure, 'supply', [0, 0]), text: String.raw`\extraLabelMacro{V}`, style: 'latex' });
  const reopened = readFigure(JSON.stringify(figure));
  assert.throws(() => exportTex(reopened), /Check the label.*choose Plain text/);
  assert.deepEqual(reopened, figure);
});

test('the browser export entry point returns standalone CircuiTikZ', async () => {
  const figure = emptyFigure();
  addDevice(figure, newDevice(figure, 'capacitor', [0, 0]));
  const blob = await exportFigure(figure, 'tex', 'diagram.tex');
  assert.equal(blob.type, 'text/plain');
  assert.equal(await blob.text(), exportTex(figure));
});

test('schematic fonts round-trip, default old files to serif, and apply TeX families', () => {
  for (const font of Object.keys(schematicFonts)) {
    const figure = emptyFigure(font);
    addDevice(figure, newDevice(figure, 'led', [0, 0]));
    assert.equal(readFigure(JSON.stringify(figure)).font, font);
    const { texFamily, mathAlphabet, texPackages = [] } = schematicFonts[font];
    if (texFamily) assert(exportTex(figure).includes('\\' + texFamily + '\\fontsize'));
    if (mathAlphabet) assert(exportTex(figure).includes('\\(' + '\\' + mathAlphabet + '{D_'));
    for (const name of texPackages) assert(exportTex(figure).includes(`\\usepackage{${name}}`));
    assert.match(exportTex(emptyFigure(font)), /\\path \(0,0\) rectangle \(1,1\);/);
  }
  for (const version of [1, 2]) {
    const { devices, wires, notes, junctions } = emptyFigure();
    assert.equal(readFigure(JSON.stringify({ version, devices, wires, notes, junctions })).font, 'serif');
  }
  assert.equal(readFigure(JSON.stringify({ ...emptyFigure(), font: 'unknown' })).font, 'serif');
});

test('each PDF font covers the editor’s Greek letters, units, and math symbols', async () => {
  await import('../web/vendor/jspdf.umd.min.js');
  for (const { file, family } of Object.values(schematicFonts)) {
    const font = await readFile(new URL(`../web/vendor/${file}`, import.meta.url));
    const pdf = new globalThis.jspdf.jsPDF({ putOnlyUsedFonts: true });
    pdf.addFileToVFS(file, font.toString('base64'));
    pdf.addFont(file, family, 'normal');
    pdf.setFont(family);
    const glyphs = pdf.getFont().metadata;
    for (const character of 'αβγδΔεθλµμπρστφωΩ±×·→\u202f') {
      assert(glyphs.characterToGlyph(character.codePointAt(0)), `${family} is missing ${character}`);
    }
  }
});

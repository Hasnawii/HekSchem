import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { supplyHead, symbols, symbolGroups } from '../web/symbols.js';
import { schematicFonts } from '../web/fonts.js';
import { addDevice, addWire, connectionAt, copySelection, deleteSelection, emptyFigure, junctionPoints, maxLabelLength,
  maxProjectBytes, moveGroup, newDevice, pasteSelection, pins, readFigure, replaceDevice, snapConnection, snapToGrid,
  toggleJunction, transform } from '../web/model.js';
import { railLabel, supplyRails } from '../web/rails.js';
import { exportFigure } from '../web/export.js';
import { exportTex, labelTex, parseLatex, previewRuns } from '../web/format.js';

test('each symbol appears in exactly one library group', () => {
  assert.deepEqual(symbolGroups.flatMap(([, kinds]) => kinds).sort(), Object.keys(symbols).sort());
});

test('single cells and two-cell batteries use distinct symbols and share label numbering', () => {
  const plateWidths = kind => symbols[kind].shapes.flatMap(({ points: [[x1, y1], [x2, y2]] }) =>
    y1 === y2 ? [Math.abs(x2 - x1)] : []);
  const [long, short] = plateWidths('cell');
  assert(long > short && short > 0);
  assert.deepEqual(plateWidths('cell'), [long, short]);
  assert.deepEqual(plateWidths('battery'), [long, short, long, short]);
  const figure = emptyFigure();
  addDevice(figure, newDevice(figure, 'cell', [0, 0]));
  addDevice(figure, newDevice(figure, 'battery', [6, 0]));
  assert.deepEqual(readFigure(JSON.stringify(figure)), figure);
  assert.deepEqual(figure.devices.map(({ text }) => text), ['BT_1', 'BT_2']);
});

test('each device pin makes a junction when placed on an existing wire', () => {
  for (const kind of Object.keys(symbols)) {
    const device = newDevice(emptyFigure(), kind, [0, 0]);
    for (const [x, y] of pins(device)) {
      const figure = emptyFigure();
      addWire(figure, [[x - 1, y], [x + 1, y]]);
      addDevice(figure, device);
      assert.deepEqual(junctionPoints(figure), [[x, y]], kind);
      assert.match(exportTex(figure), /circle\[radius=0\.45mm\]/);
    }
  }
});

test('visible leads end at every wired pin', () => {
  for (const [kind, symbol] of Object.entries(symbols)) {
    if (kind === 'port') continue;
    for (const [x, y] of symbol.pins) {
      assert(symbol.shapes.some(({ points, fill }) => !fill &&
        [points[0], points.at(-1)].some(([px, py]) => px === x && py === y)), `${kind} pin ${x},${y}`);
    }
  }
});

test('a wire crossing becomes a junction only when joined', () => {
  const figure = emptyFigure();
  addWire(figure, [[-4, 0], [4, 0]]);
  addWire(figure, [[0, -4], [0, 4]]);
  assert.deepEqual(junctionPoints(figure), []);
  toggleJunction(figure, [0, 0]);
  assert.deepEqual(junctionPoints(figure), [[0, 0]]);
  toggleJunction(figure, [0, 0]);
  assert.deepEqual(junctionPoints(figure), []);
});

test('a straight wire joins aligned supply caps into one exported rail label', () => {
  const figure = emptyFigure();
  const supply = x => ({ ...newDevice(figure, 'supply', [x, 0]), text: 'V_DD' });
  for (const x of [0, 4, 8]) addDevice(figure, supply(x));
  assert.equal(supplyRails(figure).size, 0);
  assert.equal(exportTex(figure).match(/\\node\[/g).length, 3);
  const heads = figure.devices.map(device => transform(device, supplyHead));
  addWire(figure, [heads[0], heads[2]]);
  assert.deepEqual(figure.wires, [[heads[0], heads[1]], [heads[1], heads[2]]]);
  assert.deepEqual(junctionPoints(figure), [heads[1]]);
  const rails = supplyRails(figure);
  assert.equal(rails.size, 3);
  assert.equal(rails.get(0), rails.get(2));
  assert.equal(rails.get(2).labelIndex, 2);
  assert.deepEqual(railLabel(rails.get(2), [0, 0]), { at: [8.85, -.75], anchor: 'w' });
  const tex = exportTex(figure);
  assert.equal(tex.match(/\\node\[/g).length, 1);
  assert.match(tex, /anchor=west,inner sep=0pt\] at \(8\.8500,0\.7500\)/);
  assert.doesNotMatch(tex, /\(3\.5000,0\.7500\).*\(4\.5000,0\.7500\)/);
  assert.equal(exportTex(readFigure(JSON.stringify(figure))), tex);

  deleteSelection(figure, [{ kind: 'wire', index: 1 }]);
  assert.equal(supplyRails(figure).has(2), false);
  assert.equal(exportTex(figure).match(/\\node\[/g).length, 2);
});

test('a shared supply rail keeps distinct names and requires a wire across the caps', () => {
  const figure = emptyFigure();
  addDevice(figure, { ...newDevice(figure, 'supply', [0, 0]), text: 'V_DD' });
  addDevice(figure, { ...newDevice(figure, 'supply', [4, 0]), text: 'V_BIAS', style: 'plain' });
  addWire(figure, [[0, 0], [4, 0]]);
  assert.equal(supplyRails(figure).size, 0);
  addWire(figure, [[0, -.75], [4, -.75]]);
  const rail = supplyRails(figure).get(0);
  assert.deepEqual(rail.labels.map(({ text, style }) => [text, style]), [['V_DD', 'simple'], ['V_BIAS', 'plain']]);
  const tex = exportTex(figure);
  assert.equal(tex.match(/\\node\[/g).length, 1);
  assert(tex.includes(String.raw`\(V_{\mathrm{DD}}\) / V\_BIAS`));
});

test('fine grid coordinates survive wiring, movement and saving', () => {
  const figure = emptyFigure();
  const at = snapToGrid([.3, -.81], .25);
  assert.deepEqual(at, [.25, -.75]);
  assert.deepEqual(snapToGrid([2.7, -1.1], 2), [2, -2]);
  addDevice(figure, newDevice(figure, 'resistor', at));
  addWire(figure, [[2.25, -.75], [6, -.75]]);
  moveGroup(figure, [{ kind: 'device', index: 0 }], [.25, .25]);
  assert.deepEqual(figure.devices[0].at, [.5, -.5]);
  assert(connectionAt(figure, [2.5, -.5]));
  assert.deepEqual(readFigure(JSON.stringify(figure)), figure);
  figure.devices[0].at = [.2, -.5];
  assert.throws(() => readFigure(JSON.stringify(figure)), /Invalid grid point/);
});

test('wire snapping finds off-grid pins, supply caps, and wire interiors on a coarse grid', () => {
  const figure = emptyFigure();
  addDevice(figure, newDevice(figure, 'supply', [0, 0]));
  addDevice(figure, newDevice(figure, 'port', [3, 1.5]));
  addWire(figure, [[3, 1.5], [7, 1.5]]);
  assert.deepEqual(snapConnection(figure, [.48, -.75], 2, .25), [0, -.75]);
  assert.deepEqual(snapConnection(figure, [3.04, 1.5], 2, .25), [3, 1.5]);
  assert.deepEqual(snapConnection(figure, [4.6, 1.53], 2, .25), [4, 1.5]);
  assert.deepEqual(snapConnection(figure, [4.6, 2.3], 2, .25), [4, 2]);
});

test('moving a selected group stretches the lead to a stationary port', () => {
  const figure = emptyFigure();
  for (const [kind, x] of [['resistor', 0], ['resistor', 8], ['port', 13]]) {
    addDevice(figure, newDevice(figure, kind, [x, 0]));
  }
  addWire(figure, [[2, 0], [6, 0]]);
  addWire(figure, [[10, 0], [13, 0]]);
  const selection = [{ kind: 'device', index: 0 }, { kind: 'device', index: 1 }, { kind: 'wire', index: 0 }];
  const moved = moveGroup(figure, selection, [0, 4]);
  assert.deepEqual(figure.devices.map(d => d.at), [[0, 4], [8, 4], [13, 0]]);
  assert.deepEqual(figure.wires[moved.find(r => r.kind === 'wire').index], [[2, 4], [6, 4]]);
  assert(figure.wires.some(wire => wire.some(([x, y]) => x === 13 && y === 0)));
});

test('flipping a wired symbol keeps its lead attached and JSON round-trips', () => {
  const figure = emptyFigure();
  addDevice(figure, newDevice(figure, 'nmos', [0, 0]));
  addWire(figure, [[-6, 0], [-2, 0]]);
  replaceDevice(figure, 0, { ...figure.devices[0], flipped: true });
  assert.deepEqual(figure.wires, [[[-6, 0], [2, 0]]]);
  assert.deepEqual(readFigure(JSON.stringify(figure)), figure);
});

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

test('copy and paste keep a selected device, wires, annotation, and manual junction together', () => {
  const original = emptyFigure();
  addDevice(original, newDevice(original, 'resistor', [0, 0]));
  addDevice(original, newDevice(original, 'ground', [8, 4]));
  addWire(original, [[2, 0], [8, 0]]);
  addWire(original, [[5, -3], [5, 3]]);
  toggleJunction(original, [5, 0]);
  original.notes.push({ at: [3, -2], text: 'I_OUT', style: 'simple', arrow: true, rotation: 0, flipped: false });
  const selected = [{ kind: 'device', index: 0 }, { kind: 'note', index: 0 },
    ...original.wires.map((_, index) => ({ kind: 'wire', index }))];
  const copied = readFigure(JSON.stringify(copySelection(original, selected)));
  assert.deepEqual(copied.devices.map(device => device.kind), ['resistor']);
  assert.deepEqual(copied.junctions, [[5, 0]]);

  const target = emptyFigure();
  addDevice(target, newDevice(target, 'capacitor', [10, 10]));
  const pasted = pasteSelection(target, copied, [10, 10]);
  assert.deepEqual(target.devices[1].at, [11, 11]);
  assert.deepEqual(target.notes[0].at, [14, 9]);
  assert.equal(target.notes[0].arrow, true);
  assert.deepEqual(junctionPoints(target), [[16, 11]]);
  assert.equal(pasted.length, 6);
  assert(target.wires.some(wire => wire.some(([x, y]) => x === 13 && y === 11)));
  assert.deepEqual(original.devices[0].at, [0, 0]);
});

test('copying only a device label pastes an independent annotation', () => {
  const figure = emptyFigure();
  addDevice(figure, newDevice(figure, 'capacitor', [0, 0]));
  const copied = readFigure(JSON.stringify(copySelection(figure, [{ kind: 'device-label', index: 0 }])));
  assert.equal(copied.devices.length, 0);
  assert.deepEqual(pasteSelection(figure, copied, [4, 2]), [{ kind: 'note', index: 0 }]);
  assert.equal(figure.notes[0].text, 'C_1');
  assert.equal(figure.notes[0].arrow, false);
  assert.deepEqual(figure.notes[0].at, [4, 2]);
});

test('pasted copies get the next free reference numbers in the same family', () => {
  const figure = emptyFigure();
  addDevice(figure, { ...newDevice(figure, 'nmos', [0, 0]), text: 'M1', style: 'plain' });
  addDevice(figure, newDevice(figure, 'pmos4', [6, 0]));
  const copied = copySelection(figure, [{ kind: 'device', index: 0 }, { kind: 'device', index: 1 }]);

  pasteSelection(figure, copied, [0, 6]);
  assert.deepEqual(figure.devices.map(device => device.text), ['M1', 'M_2', 'M3', 'M_4']);
  assert.equal(figure.devices[2].style, 'plain');

  addDevice(figure, { ...newDevice(figure, 'nmos4', [0, 12]), text: 'M_{5}', style: 'latex' });
  pasteSelection(figure, copied, [0, 18]);
  assert.deepEqual(figure.devices.slice(-2).map(device => device.text), ['M6', 'M_7']);
  assert.deepEqual(copied.devices.map(device => device.text), ['M1', 'M_2']);
});

test('pasting cut devices and copied custom labels keeps their names', () => {
  const figure = emptyFigure();
  addDevice(figure, { ...newDevice(figure, 'voltage', [0, 0]), text: 'V_{IN}' });
  addDevice(figure, { ...newDevice(figure, 'resistor', [6, 0]), text: 'R_{4}', style: 'latex' });
  const selection = [{ kind: 'device', index: 0 }, { kind: 'device', index: 1 }];
  const copied = copySelection(figure, selection);
  const pasted = pasteSelection(figure, copied, [0, 6]);
  assert.deepEqual(figure.devices.slice(-2).map(device => device.text), ['V_{IN}', 'R_{1}']);

  const cut = copySelection(figure, pasted);
  deleteSelection(figure, pasted);
  pasteSelection(figure, cut, [0, 12], { renumber: false });
  assert.deepEqual(figure.devices.slice(-2).map(device => device.text), ['V_{IN}', 'R_{1}']);
});

test('deleting a group keeps live junctions and removes orphaned ones', () => {
  const figure = emptyFigure();
  addDevice(figure, newDevice(figure, 'port', [0, 0]));
  addWire(figure, [[0, 0], [4, 0]]);
  toggleJunction(figure, [0, 0]);
  toggleJunction(figure, [4, 0]);
  figure.notes.push({ at: [2, 2], text: 'Note' });

  deleteSelection(figure, [{ kind: 'device-label', index: 0 }, { kind: 'wire', index: 0 }, { kind: 'note', index: 0 }]);
  assert.equal(figure.devices[0].text, '');
  assert.deepEqual(figure.wires, []);
  assert.deepEqual(figure.notes, []);
  assert.deepEqual(junctionPoints(figure), [[0, 0]]);
});

test('project import validates collections and keeps legacy label formatting', () => {
  assert.throws(() => readFigure(JSON.stringify({ ...emptyFigure(), wires: {} })), /must contain lists/);
  assert.throws(() => readFigure(JSON.stringify({ ...emptyFigure(), wires: [[[0, 0], [1, 0], [2, 0]]] })),
    /Invalid wire segment/);
  const legacy = { ...emptyFigure(), version: 1 };
  legacy.notes.push({ at: [0, 0], text: 'V_{REF}', math: true, arrow: false, rotation: 0, flipped: false });
  const [note] = readFigure(JSON.stringify(legacy)).notes;
  assert.equal(note.style, 'latex');
  assert.equal(note.text, 'V_{REF}');
  assert(!Object.hasOwn(note, 'math'));
});

test('project import rejects unrelated, invalid and oversized JSON before use', () => {
  assert.throws(() => readFigure('{"device":"NMOS"}'), /Unsupported SchemHek project/);
  assert.throws(() => readFigure('{"version":2'), /not valid JSON/);
  assert.throws(() => readFigure(' '.repeat(maxProjectBytes + 1)), /5 MiB or smaller/);
  const figure = emptyFigure();
  const device = newDevice(figure, 'nmos', [0, 0]);
  figure.devices = [{ ...device, kind: ['nmos'] }];
  assert.throws(() => readFigure(JSON.stringify(figure)), /Invalid device/);
  figure.devices = [{ ...device, text: 'x'.repeat(maxLabelLength + 1) }];
  assert.throws(() => readFigure(JSON.stringify(figure)), /Invalid label/);
  figure.devices = Array(10001).fill(device);
  assert.throws(() => readFigure(JSON.stringify(figure)), /10,000-item limit/);
});

test('project import keeps schematic fields and drops unknown device data', () => {
  const figure = emptyFigure();
  const device = newDevice(figure, 'nmos', [0, 0]);
  figure.devices = [{ ...device, libraryMetadata: { spiceModel: 'example' } }];
  assert.deepEqual(readFigure(JSON.stringify(figure)).devices, [device]);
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

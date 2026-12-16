import assert from 'node:assert/strict';
import test from 'node:test';
import { supplyHead, symbols, symbolGroups } from '../web/symbols.js';
import { addDevice, addWire, connectionAt, copySelection, deleteSelection, emptyFigure, junctionPoints, maxLabelLength,
  maxProjectBytes, moveGroup, newDevice, pasteSelection, pins, readFigure, replaceDevice, snapConnection, snapToGrid,
  toggleJunction, transform } from '../web/model.js';
import { railLabel, supplyRails } from '../web/rails.js';
import { exportTex } from '../web/tex.js';

test('each symbol appears in exactly one library group', () => {
  assert.deepEqual(symbolGroups.flatMap(([, kinds]) => kinds).sort(), Object.keys(symbols).sort());
});

test('new P-type transistors place source or emitter above drain or collector', () => {
  const figure = emptyFigure();
  for (const kind of ['pmos', 'pmos4', 'pnp', 'pjfet']) {
    const device = newDevice(figure, kind, [0, 0]);
    const [input, drainOrCollector, sourceOrEmitter, bulk] = pins(device);
    assert.deepEqual(input, [-2, 0], kind);
    assert.deepEqual(drainOrCollector, [1, 2], kind);
    assert.deepEqual(sourceOrEmitter, [1, -2], kind);
    if (kind === 'pmos4') assert.deepEqual(bulk, [2, 0]);
    if (kind === 'pmos' || kind === 'pnp') {
      const arrow = symbols[kind].shapes.find(shape => shape.fill);
      assert(arrow.points.every(point => transform(device, point)[1] < 0), kind);
    }
  }
  for (const kind of ['nmos', 'nmos4', 'npn', 'njfet']) {
    assert.deepEqual(pins(newDevice(figure, kind, [0, 0]))[2], [1, 2], kind);
  }
});

test('existing P-type transistors retain their saved orientation and wire connections', () => {
  const figure = emptyFigure();
  const saved = { ...newDevice(figure, 'pmos', [0, 0]), rotation: 0, flipped: false };
  addDevice(figure, saved);
  addWire(figure, [[1, 2], [1, 4]]);
  const reopened = readFigure(JSON.stringify(figure));
  assert.deepEqual(reopened, figure);
  assert.deepEqual(pins(reopened.devices[0])[2], [1, 2]);
  assert(connectionAt(reopened, [1, 2]));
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

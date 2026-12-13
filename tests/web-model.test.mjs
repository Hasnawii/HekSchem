import assert from 'node:assert/strict';
import test from 'node:test';
import { symbols } from '../web/symbols.mjs';
import { addDevice, addWire, emptyFigure, junctionPoints, moveGroup, newDevice, pins, readFigure, replaceDevice, toggleJunction } from '../web/model.mjs';
import { exportTex, labelTex, previewRuns } from '../web/format.mjs';

test('each device pin makes a junction when placed on an existing wire', () => {
  for (const kind of Object.keys(symbols)) {
    const figure = emptyFigure();
    const device = newDevice(figure, kind, [0, 0]);
    const [x, y] = pins(device)[0];
    addWire(figure, [[x - 1, y], [x + 1, y]]);
    addDevice(figure, device);
    assert.deepEqual(junctionPoints(figure), [[x, y]], kind);
    assert.match(exportTex(figure), /circle\[radius=0\.45mm\]/);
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

import { supplyCapHalfWidth, supplyHead, symbols } from './symbols.js';
import { fontKey } from './fonts.js';

export const maxProjectBytes = 5 * 1024 * 1024;
export const maxLabelLength = 4096;
export const minimumGridStep = .25;
const maxProjectItems = 10000;

export const emptyFigure = font => ({ version: 2, font: fontKey(font), devices: [], wires: [], notes: [], junctions: [] });
export const pointKey = ([x, y]) => `${x},${y}`;
export const refKey = ({ kind, index }) => `${kind}:${index}`;
export const wireKey = ([a, b]) => `${pointKey(a)}:${pointKey(b)}`;
export const equal = (a, b) => a[0] === b[0] && a[1] === b[1];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
export const snapToGrid = (point, step) => point.map(value => Math.round(value / step) * step);
const compare = (a, b) => a[0] - b[0] || a[1] - b[1];
const segment = (a, b) => compare(a, b) <= 0 ? [a, b] : [b, a];
const modulo = (n, d) => (n % d + d) % d;

export function orient([x, y], rotation, flipped) {
  if (flipped) x = -x;
  for (let turn = 0; turn < modulo(rotation, 4); turn++) [x, y] = [y, -x];
  return [x, y];
}

// Compose the placement orientation with the symbol's default. Applying this
// twice also converts a saved orientation back to the editor's controls.
export function symbolOrientation(kind, rotation = 0, flipped = false) {
  if (symbols[kind]?.defaultVerticalFlip) return { rotation: modulo(rotation % 4 + 2, 4), flipped: !flipped };
  return { rotation, flipped };
}

export const transform = (item, point) => add(item.at, orient(point, item.rotation, item.flipped));
export const pins = device => symbols[device.kind].pins.map(p => transform(device, p));
function contacts(device) {
  // The cap and the foot of a supply terminal are connected by its stem.
  return device.kind === 'supply' ? [device.at, transform(device, supplyHead)] : pins(device);
}
const allContacts = figure => figure.devices.flatMap(contacts);

export function onSegment([x, y], [[ax, ay], [bx, by]]) {
  return (x === ax && x === bx && y >= Math.min(ay, by) && y <= Math.max(ay, by)) ||
    (y === ay && y === by && x >= Math.min(ax, bx) && x <= Math.max(ax, bx));
}

export function snapConnection(figure, point, step, radius) {
  const snapped = snapToGrid(point, step);
  let closest = null;
  let nearest = radius ** 2;
  for (const candidate of [...allContacts(figure), ...figure.junctions, ...figure.wires.flat()]) {
    const distance = (point[0] - candidate[0]) ** 2 + (point[1] - candidate[1]) ** 2;
    if (distance > nearest) continue;
    nearest = distance;
    closest = candidate;
  }
  if (closest) return closest;

  for (const device of figure.devices) {
    if (device.kind !== 'supply') continue;
    const head = transform(device, supplyHead);
    const along = device.rotation % 2 === 0 ? 0 : 1;
    const across = 1 - along;
    const offset = Math.max(0, Math.abs(point[along] - head[along]) - supplyCapHalfWidth);
    const distance = offset ** 2 + (point[across] - head[across]) ** 2;
    if (distance > nearest) continue;
    nearest = distance;
    closest = head;
  }
  if (closest) return closest;

  // Keep a wire's real coordinate across its axis when it lies off the active grid.
  let nearestWire = radius;
  for (const [a, b] of figure.wires) {
    const along = a[0] === b[0] ? 1 : 0;
    const across = 1 - along;
    const distance = Math.abs(point[across] - a[across]);
    if (point[along] < a[along] || point[along] > b[along] || distance > nearestWire) continue;
    nearestWire = distance;
    closest = [...snapped];
    closest[across] = a[across];
    closest[along] = Math.max(a[along], Math.min(b[along], snapped[along]));
  }
  return closest ?? snapped;
}

export function elbow(a, b, horizontal = true) {
  return a[0] === b[0] || a[1] === b[1] ? [a, b] : [a, horizontal ? [b[0], a[1]] : [a[0], b[1]], b];
}

function splitAt(figure, point) {
  figure.wires = figure.wires.flatMap(([a, b]) => !equal(point, a) && !equal(point, b) && onSegment(point, [a, b])
    ? [segment(a, point), segment(point, b)] : [[a, b]]);
}

export function addWire(figure, route) {
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i];
    if (equal(a, b)) continue;
    if (a[0] !== b[0] && a[1] !== b[1]) throw new Error('Wire segments must be horizontal or vertical.');
    const edge = segment(a, b);
    const vertices = [a, b, ...allContacts(figure), ...figure.junctions, ...figure.wires.flat()];
    const stops = [...new Map(vertices.filter(p => onSegment(p, edge)).map(p => [pointKey(p), p])).values()].sort(compare);
    for (const point of stops) splitAt(figure, point);
    const updated = new Map(figure.wires.map(wire => [wireKey(wire), wire]));
    for (let j = 1; j < stops.length; j++) {
      const wire = [stops[j - 1], stops[j]];
      updated.set(wireKey(wire), wire);
    }
    figure.wires = [...updated.values()];
  }
}

export function addDevice(figure, device) {
  figure.devices.push(device);
  for (const point of contacts(device)) splitAt(figure, point);
}

export function junctionPoints(figure) {
  const counts = new Map();
  for (const point of [...figure.wires.flat(), ...allContacts(figure)]) {
    const k = pointKey(point);
    const count = counts.get(k)?.count ?? 0;
    counts.set(k, { point, count: count + 1 });
  }
  const marked = new Map(figure.junctions.map(p => [pointKey(p), p]));
  for (const { point, count } of counts.values()) if (count >= 3) marked.set(pointKey(point), point);
  return [...marked.values()];
}

export function connectionAt(figure, point) {
  return allContacts(figure).some(p => equal(p, point)) || figure.junctions.some(p => equal(p, point)) ||
    figure.wires.some(wire => onSegment(point, wire));
}

export function toggleJunction(figure, point) {
  const marked = figure.junctions.findIndex(p => equal(p, point));
  if (marked < 0) {
    if (connectionAt(figure, point) && !junctionPoints(figure).some(p => equal(p, point))) {
      figure.junctions.push(point);
      splitAt(figure, point);
    }
    return;
  }
  figure.junctions.splice(marked, 1);
  if (allContacts(figure).some(p => equal(p, point))) return;
  const touching = figure.wires.filter(wire => wire.some(p => equal(p, point)));
  const neighbors = touching.map(([a, b]) => equal(a, point) ? b : a);
  const horizontal = neighbors.filter(p => p[1] === point[1]);
  const vertical = neighbors.filter(p => p[0] === point[0]);
  if (![2, 4].includes(touching.length) || ![0, 2].includes(horizontal.length) || ![0, 2].includes(vertical.length)) return;
  figure.wires = figure.wires.filter(wire => !touching.includes(wire));
  for (const axis of [horizontal, vertical]) if (axis.length) figure.wires.push(segment(...axis));
}

export function replaceDevice(figure, index, updated) {
  const before = contacts(figure.devices[index]);
  const after = contacts(updated);
  const moved = new Map(before.map((p, i) => [pointKey(p), after[i]]));
  const ends = new Map();
  for (const p of figure.wires.flat()) ends.set(pointKey(p), (ends.get(pointKey(p)) ?? 0) + 1);
  const stationaryPins = figure.devices.filter((_, i) => i !== index).flatMap(contacts);
  const fixed = new Set([...stationaryPins, ...figure.junctions].map(pointKey));
  for (const [k, degree] of ends) if (degree > 1) fixed.add(k);
  const reroute = [];
  figure.devices[index] = updated;
  figure.wires = figure.wires.filter(([a, b]) => {
    const from = fixed.has(pointKey(a)) ? a : moved.get(pointKey(a)) ?? a;
    const to = fixed.has(pointKey(b)) ? b : moved.get(pointKey(b)) ?? b;
    if (equal(from, a) && equal(to, b)) return true;
    reroute.push(elbow(from, to, (a[1] === b[1]) === equal(from, a)));
    return false;
  });
  before.forEach((p, i) => {
    if (!equal(p, after[i]) && fixed.has(pointKey(p))) reroute.push(elbow(p, after[i]));
  });
  for (const path of reroute) addWire(figure, path);
  for (const p of after) splitAt(figure, p);
}

export function moveGroup(figure, selection, delta) {
  const deviceIndices = new Set(selection.filter(r => r.kind === 'device').map(r => r.index));
  const wireIndices = new Set(selection.filter(r => r.kind === 'wire').map(r => r.index));
  const movingWires = figure.wires.filter((_, i) => wireIndices.has(i));
  const moving = new Map([...movingWires.flat(), ...[...deviceIndices].flatMap(i => contacts(figure.devices[i]))]
    .map(p => [pointKey(p), p]));
  const stationary = figure.wires.filter((_, i) => !wireIndices.has(i));
  const fixedPins = figure.devices.filter((_, i) => !deviceIndices.has(i)).flatMap(contacts);
  const stationaryEnds = new Set(stationary.flat().map(pointKey));
  const fixed = new Set([...fixedPins, ...figure.junctions.filter(p => stationaryEnds.has(pointKey(p)))].map(pointKey));
  const mapped = p => moving.has(pointKey(p)) && !fixed.has(pointKey(p)) ? add(p, delta) : p;
  figure.junctions = figure.junctions.map(mapped);
  for (const { kind, index } of selection) {
    if (kind === 'device') figure.devices[index].at = add(figure.devices[index].at, delta);
    if (kind === 'device-label') figure.devices[index].label_shift = add(figure.devices[index].label_shift, delta);
    if (kind === 'note') figure.notes[index].at = add(figure.notes[index].at, delta);
  }
  const elbows = [...moving].filter(([k]) => fixed.has(k)).map(([, p]) => elbow(p, add(p, delta)));
  figure.wires = stationary.filter(([a, b]) => {
    const from = mapped(a), to = mapped(b);
    if (equal(from, a) && equal(to, b)) return true;
    elbows.push(elbow(from, to, (a[1] === b[1]) === equal(from, a)));
    return false;
  });
  const targets = movingWires.map(wire => wire.map(p => add(p, delta)));
  for (const route of [...elbows, ...targets]) addWire(figure, route);
  for (const index of deviceIndices) for (const point of contacts(figure.devices[index])) splitAt(figure, point);
  return selection.filter(ref => ref.kind !== 'wire').concat(figure.wires.flatMap((wire, index) =>
    targets.some(target => wire.every(p => onSegment(p, target))) ? [{ kind: 'wire', index }] : []));
}

export function copySelection(figure, selection) {
  const fragment = emptyFigure(figure.font);
  const devices = new Set(selection.filter(ref => ref.kind === 'device').map(ref => ref.index));
  for (const { kind, index } of selection) {
    if (kind === 'device') fragment.devices.push(figure.devices[index]);
    else if (kind === 'wire') fragment.wires.push(figure.wires[index]);
    else if (kind === 'note') fragment.notes.push(figure.notes[index]);
    else if (kind === 'device-label' && !devices.has(index)) {
      const device = figure.devices[index];
      if (device.text) fragment.notes.push({ at: snapToGrid(deviceLabel(device).at, minimumGridStep), text: device.text,
        style: device.style, arrow: false, rotation: 0, flipped: false });
    }
  }
  fragment.junctions = figure.junctions.filter(point =>
    fragment.wires.filter(wire => wire.some(end => equal(end, point))).length > 1);
  return structuredClone(fragment);
}

export function deleteSelection(figure, selection) {
  const selected = new Set(selection.map(refKey));
  const removedEnds = new Set();
  figure.wires = figure.wires.filter((wire, index) => {
    if (!selected.has(`wire:${index}`)) return true;
    for (const point of wire) removedEnds.add(pointKey(point));
    return false;
  });
  figure.devices = figure.devices.flatMap((device, index) => {
    if (selected.has(`device:${index}`)) return [];
    return [selected.has(`device-label:${index}`) ? { ...device, text: '' } : device];
  });
  figure.notes = figure.notes.filter((_, index) => !selected.has(`note:${index}`));
  if (removedEnds.size) {
    const remainingEnds = new Set([...figure.wires.flat(), ...allContacts(figure)].map(pointKey));
    figure.junctions = figure.junctions.filter(point => {
      const key = pointKey(point);
      return !removedEnds.has(key) || remainingEnds.has(key);
    });
  }
}

export function pasteSelection(figure, fragment, at, { renumber = true, gridStep = 1 } = {}) {
  const anchor = fragment.devices[0]?.at ?? fragment.notes[0]?.at ?? fragment.wires[0]?.[0];
  if (!anchor) return [];
  const occupied = new Set([...figure.devices.map(device => device.at), ...figure.notes.map(note => note.at),
    ...figure.wires.flat()].map(pointKey));
  while (occupied.has(pointKey(at))) {
    const next = add(at, [gridStep, gridStep]);
    if (equal(next, at)) return [];
    at = next;
  }
  const delta = [at[0] - anchor[0], at[1] - anchor[1]];
  const offset = point => add(point, delta);
  const routes = fragment.wires.map(wire => wire.map(offset));
  const selected = [];
  const usedNames = new Set(figure.devices.map(device => device.text));

  for (const device of fragment.devices) {
    const text = renumber ? copiedDeviceName(device, usedNames) : device.text;
    usedNames.add(text);
    selected.push({ kind: 'device', index: figure.devices.length });
    addDevice(figure, { ...device, at: offset(device.at), text });
  }
  for (const note of fragment.notes) {
    selected.push({ kind: 'note', index: figure.notes.length });
    figure.notes.push({ ...note, at: offset(note.at) });
  }
  const marks = new Set(figure.junctions.map(pointKey));
  for (const point of fragment.junctions.map(offset)) {
    if (!marks.has(pointKey(point))) {
      figure.junctions.push(point);
      marks.add(pointKey(point));
      splitAt(figure, point);
    }
  }
  for (const route of routes) addWire(figure, route);
  return selected.concat(figure.wires.flatMap((wire, index) =>
    routes.some(route => wire.every(point => onSegment(point, route))) ? [{ kind: 'wire', index }] : []));
}

function nextDeviceNumber(prefix, used) {
  let i = 1;
  while ([prefix + i, `${prefix}_${i}`, `${prefix}_{${i}}`].some(label => used.has(label))) i++;
  return i;
}

function copiedDeviceName(device, used) {
  const { prefix } = symbols[device.kind];
  const suffix = device.text.slice(prefix.length);
  if (!prefix || !device.text.startsWith(prefix) || !/^(?:_?[1-9]\d*|_\{[1-9]\d*\})$/.test(suffix)) return device.text;
  return prefix + suffix.replace(/\d+/, String(nextDeviceNumber(prefix, used)));
}

export function newDevice(figure, kind, at, rotation = 0, flipped = false) {
  const { prefix, defaultLabel } = symbols[kind];
  const used = new Set(figure.devices.map(device => device.text));
  const text = prefix ? `${prefix}_${nextDeviceNumber(prefix, used)}` : defaultLabel;
  return { kind, at, text, style: 'simple', ...symbolOrientation(kind, rotation, flipped), label_shift: [0, 0] };
}

function validatePoint(value) {
  if (!Array.isArray(value) || value.length !== 2 || !value.every(isGridCoordinate)) throw new Error('Invalid grid point.');
  return value;
}

export function isGridCoordinate(value) {
  return typeof value === 'number' && (Number.isSafeInteger(value) || Number.isSafeInteger(value / minimumGridStep));
}

export function parseProjectJson(raw) {
  if (raw.length > maxProjectBytes) throw new Error('Project files must be 5 MiB or smaller.');
  try {
    return JSON.parse(raw.trimStart());
  } catch {
    throw new Error('This file is not valid JSON.');
  }
}

export function readFigure(raw) {
  return validateFigure(parseProjectJson(raw));
}

export function validateFigure(data) {
  if (!data || ![1, 2].includes(data.version)) throw new Error('Unsupported SchemHek project format.');
  const collections = [data.devices, data.wires, data.notes, data.junctions];
  if (!collections.every(Array.isArray)) {
    throw new Error('The project must contain lists of devices, wires, labels, and junctions.');
  }
  if (collections.reduce((total, items) => total + items.length, 0) > maxProjectItems) {
    throw new Error('This schematic exceeds the 10,000-item limit.');
  }
  const figure = emptyFigure(data.font);
  const label = item => {
    const { text, math, rotation, flipped, at } = item;
    const style = data.version === 1 ? (math ? 'latex' : 'plain') : item.style;
    if (typeof text !== 'string' || text.length > maxLabelLength || !['latex', 'plain', 'simple'].includes(style) ||
      !Number.isSafeInteger(rotation) || typeof flipped !== 'boolean') throw new Error('Invalid label or orientation.');
    return { at: validatePoint(at), text, style, rotation, flipped };
  };
  figure.devices = data.devices.map(item => {
    if (!item || typeof item.kind !== 'string') throw new Error('Invalid device.');
    if (!Object.hasOwn(symbols, item.kind)) throw new Error('The project contains an unknown symbol.');
    return { kind: item.kind, ...label(item), label_shift: validatePoint(item.label_shift) };
  });
  figure.notes = data.notes.map(item => {
    if (!item || typeof item.arrow !== 'boolean') throw new Error('Invalid annotation.');
    return { ...label(item), arrow: item.arrow };
  });
  figure.wires = data.wires.map(wire => {
    if (!Array.isArray(wire) || wire.length !== 2) throw new Error('Invalid wire segment.');
    const [a, b] = wire.map(validatePoint);
    if (equal(a, b) || (a[0] !== b[0] && a[1] !== b[1])) throw new Error('Invalid wire segment.');
    return segment(a, b);
  });
  figure.junctions = data.junctions.map(validatePoint);
  return figure;
}

export function deviceLabel(device) {
  const { kind, rotation, flipped } = device;
  const base = add(device.at, device.label_shift);
  if (kind === 'port') return { at: add(base, [0, -.492]), anchor: 's' };
  const points = symbols[kind].shapes.flatMap(shape => shape.points.map(p => orient(p, rotation, flipped)));
  const xs = points.map(p => p[0]);
  const midpoint = (Math.min(...xs) + Math.max(...xs)) / 2;
  const top = Math.min(...points.map(p => p[1]));
  const upper = symbols[kind].pins.map(p => orient(p, rotation, flipped)).filter(p => p[1] === top).map(p => p[0]);
  if (!upper.length) return { at: add(base, [midpoint, top - .34]), anchor: 's' };
  const left = Math.min(...upper), right = Math.max(...upper);
  const transistor = /^(nmos|pmos|npn|pnp|njfet|pjfet)/.test(kind);
  const y = top - .34 + (transistor && top <= -1.5 ? (rotation % 2 === 0 ? 1.2 : .95) : 0);
  return (left + right) / 2 < midpoint || (left === midpoint && flipped)
    ? { at: add(base, [left - .34, y]), anchor: 'se' }
    : { at: add(base, [right + .34, y]), anchor: 'sw' };
}

export function noteLabel(note) {
  if (!note.arrow) return { at: note.at, anchor: 'center' };
  const index = modulo(note.rotation + (note.flipped ? 2 : 0), 4);
  return { at: transform(note, [.64, 0]), anchor: ['w', 's', 'e', 'n'][index] };
}

export function arrowShapes(note) {
  if (!note.arrow) return [];
  const place = p => add(note.at, orient(p, note.rotation, false));
  return [{ points: [[0, -.65], [0, .37]].map(place) },
    { points: [[-.16, .24], [0, .66], [.16, .24]].map(place), fill: true }];
}

import { symbols } from './symbols.mjs';
import { add, addDevice, addWire, arrowShapes, connectionAt, deviceLabel, elbow, emptyFigure, equal,
  junctionPoints, moveGroup, newDevice, noteLabel, pins, readFigure, replaceDevice,
  toggleJunction, transform } from './model.mjs';
import { exportTex, previewRuns } from './format.mjs';

const $ = selector => document.querySelector(selector);
const stage = $('#canvas');
const art = $('#art');
const overlay = $('#overlay');
const workspace = $('#workspace');
const state = {
  figure: emptyFigure(), saved: JSON.stringify(emptyFigure()), name: 'Untitled schematic',
  mode: 'select', symbol: null, rotation: 0, flipped: false, selection: [], route: [], horizontal: true,
  past: [], future: [], zoom: 25, origin: [0, 0], pointer: null, gesture: null, preview: false, editView: null,
};
const groups = [
  ['Transistors', ['nmos', 'pmos', 'nmos4', 'pmos4', 'npn', 'pnp']],
  ['Passives', ['resistor', 'capacitor', 'inductor', 'diode']],
  ['Sources and terminals', ['current', 'voltage', 'ground', 'supply', 'port']],
  ['Amplifiers and blocks', ['opamp', 'block']],
];
let statusTimer;
let overlayFrame;

function svg(name, attributes = {}) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function html(name, text, className) {
  const element = document.createElement(name);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function drawPath(parent, points, color, fill = false, width = .078, dash = '') {
  const attributes = { points: points.map(p => p.join(',')).join(' '), fill: fill ? color : 'none',
    stroke: fill ? 'none' : color, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  if (dash) attributes['stroke-dasharray'] = dash;
  parent.append(svg(fill ? 'polygon' : 'polyline', attributes));
}

function circle(parent, [cx, cy], r, fill, outline = 'none', width = .078) {
  parent.append(svg('circle', { cx, cy, r, fill, stroke: outline, 'stroke-width': width }));
}

function symbolDrawing(parent, kind, place, color, paper, thumbnail = false) {
  const width = thumbnail ? .23 : .078;
  if (kind === 'port') circle(parent, place([0, 0]), thumbnail ? .43 : .152, paper, color, width);
  for (const shape of symbols[kind].shapes) drawPath(parent, shape.points.map(place), color, shape.fill, width);
}

function drawLabel(parent, item, { at: [x, y], anchor }, color) {
  if (!item.text) return;
  const text = svg('text', { x, y, fill: color, 'font-size': 1.27,
    'font-family': 'Cambria, Georgia, serif', 'xml:space': 'preserve',
    'text-anchor': anchor.endsWith('w') ? 'start' : anchor.endsWith('e') ? 'end' : 'middle',
    'dominant-baseline': anchor.startsWith('s') ? 'text-after-edge' : anchor.startsWith('n') ? 'hanging' : 'central' });
  for (const [value, shift] of previewRuns(item.text, item.style)) {
    const run = svg('tspan', shift ? { 'baseline-shift': shift > 0 ? 'sub' : 'super', 'font-size': .89 } : {});
    run.textContent = value;
    text.append(run);
  }
  parent.append(text);
}

const refKey = ref => `${ref.kind}:${ref.index}`;
const objectKey = ref => `${ref.kind === 'device-label' ? 'device' : ref.kind}:${ref.index}`;
const groupFor = (parent, kind, index, interactive) => {
  const group = svg('g', interactive ? { 'data-kind': kind, 'data-index': index } : {});
  parent.append(group);
  return group;
};

function renderFigure(parent, figure, { interactive = false, selected = [], print = false } = {}) {
  const ink = print ? '#222' : 'var(--ink)';
  const paper = print ? 'white' : 'var(--canvas)';
  const selectedKeys = new Set(selected.map(refKey));
  const colorFor = (kind, index) => selectedKeys.has(`${kind}:${index}`) ? 'var(--accent)' : ink;
  figure.wires.forEach((wire, i) => {
    const group = groupFor(parent, 'wire', i, interactive);
    if (interactive) drawPath(group, wire, 'transparent', false, .46);
    drawPath(group, wire, colorFor('wire', i));
  });
  figure.devices.forEach((device, i) => {
    const group = groupFor(parent, 'device', i, interactive);
    if (interactive) {
      // A small center target makes hollow symbols selectable without hitting a lead.
      group.append(svg('rect', { x: device.at[0] - .58, y: device.at[1] - .58, width: 1.16, height: 1.16, fill: 'transparent' }));
    }
    symbolDrawing(group, device.kind, point => transform(device, point), colorFor('device', i), paper);
    if (device.text) {
      const label = groupFor(parent, 'device-label', i, interactive);
      drawLabel(label, device, deviceLabel(device), selectedKeys.has(`device:${i}`) ? colorFor('device', i) : colorFor('device-label', i));
    }
  });
  for (const point of junctionPoints(figure)) circle(parent, point, .18, ink);
  figure.notes.forEach((note, i) => {
    const group = groupFor(parent, 'note', i, interactive);
    const color = colorFor('note', i);
    for (const shape of arrowShapes(note)) drawPath(group, shape.points, color, shape.fill);
    drawLabel(group, note, noteLabel(note), color);
  });
}

function buildLibrary() {
  const target = $('#symbol-groups');
  target.replaceChildren();
  const query = $('#symbol-search').value.trim().toLowerCase();
  for (const [name, kinds] of groups) {
    const shown = kinds.filter(kind => !query || `${kind} ${symbols[kind].name}`.toLowerCase().includes(query));
    if (!shown.length) continue;
    const section = html('details', undefined, 'symbol-family');
    section.open = true;
    section.append(html('summary', name));
    const tiles = html('div', undefined, 'symbol-tiles');
    for (const kind of shown) {
      const button = html('button', undefined, 'symbol');
      button.dataset.symbol = kind;
      button.title = symbols[kind].name;
      button.setAttribute('aria-pressed', String(state.mode === 'place' && kind === state.symbol));
      const image = svg('svg', { viewBox: '-2.5 -2.4 5 4.8', 'aria-hidden': 'true' });
      symbolDrawing(image, kind, point => point, 'currentColor', 'var(--surface)', true);
      button.append(image, html('span', symbols[kind].name));
      button.addEventListener('click', () => {
        setMode('place');
        state.symbol = kind;
        refresh();
      });
      tiles.append(button);
    }
    section.append(tiles);
    target.append(section);
  }
  if (!target.children.length) target.append(html('p', 'No matching symbols.', 'empty-selection'));
}

function showStatus(message) {
  $('#status').textContent = message;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { $('#status').textContent = ''; }, 4200);
}

function updateView() {
  const [x, y] = state.origin;
  $('#view').setAttribute('transform', `translate(${x} ${y}) scale(${state.zoom})`);
  const grid = $('#grid');
  grid.setAttribute('x', x % state.zoom);
  grid.setAttribute('y', y % state.zoom);
  grid.setAttribute('width', state.zoom);
  grid.setAttribute('height', state.zoom);
  $('#grid-lines').setAttribute('d', `M 0 ${state.zoom} V 0 H ${state.zoom}`);
  $('#grid-paper').style.display = state.preview ? 'none' : '';
  $('#drawing-area').classList.toggle('paper-preview', state.preview);
  $('#zoom-level').value = state.preview ? '85 mm' : `${Math.round(state.zoom / 25 * 100)}%`;
}

function screenPoint(event) {
  const { left, top } = stage.getBoundingClientRect();
  return [event.clientX - left, event.clientY - top];
}

function inWorld(point) {
  return [(point[0] - state.origin[0]) / state.zoom, (point[1] - state.origin[1]) / state.zoom];
}

const snap = point => inWorld(point).map(Math.round);

function zoomAt(factor, point) {
  if (state.preview) return;
  const at = inWorld(point);
  state.zoom = Math.min(95, Math.max(5, state.zoom * factor));
  state.origin = [point[0] - at[0] * state.zoom, point[1] - at[1] * state.zoom];
  updateView();
  scheduleOverlay();
}

function bounds() {
  const box = art.getBBox();
  if (!box.width && !box.height) return { x: -8, y: -5, width: 16, height: 10 };
  return { x: box.x - .35, y: box.y - .35, width: Math.max(.7, box.width + .7), height: Math.max(.7, box.height + .7) };
}

function fit() {
  const { width, height } = stage.getBoundingClientRect();
  const box = bounds();
  const sized = state.preview ? 85 * 96 / 25.4 / box.width : 30;
  state.zoom = Math.max(1, Math.min(sized, (width - 52) / box.width, (height - 54) / box.height));
  state.origin = [width / 2 - (box.x + box.width / 2) * state.zoom, height / 2 - (box.y + box.height / 2) * state.zoom];
  updateView();
}

function propertyRows(entries) {
  const list = html('dl', undefined, 'properties');
  for (const [label, value] of entries) list.append(html('dt', label), html('dd', String(value)));
  return list;
}

function showInspector() {
  const target = $('#selection-details');
  const selection = state.preview ? [] : state.selection;
  workspace.classList.toggle('has-selection', Boolean(selection.length));
  target.replaceChildren();
  if (!selection.length) {
    target.append(html('p', 'Select an object to see its properties.', 'empty-selection'));
    return;
  }
  if (selection.length > 1) {
    const labels = { device: 'Devices', 'device-label': 'Device labels', note: 'Annotations', wire: 'Wires' };
    const entries = [['Selected', selection.length]];
    for (const [kind, name] of Object.entries(labels)) {
      const count = selection.filter(ref => ref.kind === kind).length;
      if (count) entries.push([name, count]);
    }
    target.append(propertyRows(entries));
    return;
  }
  const { kind, index } = selection[0];
  if (kind === 'wire') {
    const [start, end] = state.figure.wires[index];
    target.append(propertyRows([['Object type', 'Wire segment'], ['Start', start.join(', ')], ['End', end.join(', ')]]));
    return;
  }
  const isNote = kind === 'note';
  const item = (isNote ? state.figure.notes : state.figure.devices)[index];
  const rows = isNote ? [['Object type', item.arrow ? 'Current arrow' : 'Label']] :
    [['Device type', symbols[item.kind].name], ['Device name', item.text || '—'], ['Number of pins', pins(item).length]];
  rows.push(['Position', item.at.join(', ')]);
  if (!isNote || item.arrow) rows.push(['Rotation', `${item.rotation * 90}°`], ['Mirrored', item.flipped ? 'Yes' : 'No']);
  target.append(propertyRows(rows));

  const form = html('form', undefined, 'property-form');
  const label = html('label', 'Label');
  const text = html('input');
  text.name = 'label';
  text.value = item.text;
  label.append(text);
  const format = html('label', 'Format');
  const style = html('select');
  for (const [value, name] of [['simple', 'Simple'], ['plain', 'Plain text'], ['latex', 'LaTeX']]) {
    const option = html('option', name);
    option.value = value;
    style.append(option);
  }
  style.value = item.style;
  format.append(style);
  const apply = html('button', 'Apply', 'button');
  apply.type = 'submit';
  form.append(label, format, html('p', 'Use V_BIAS for subscripts or 100 uA for microamps.', 'property-hint'), apply);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const updated = text.value.trim();
    if (updated === item.text && style.value === item.style) return;
    remember();
    item.text = updated;
    item.style = style.value;
    refresh();
  });
  target.append(form);
}

function refresh() {
  art.replaceChildren();
  renderFigure(art, state.figure, { interactive: !state.preview, selected: state.preview ? [] : state.selection, print: state.preview });
  stage.dataset.mode = state.preview ? 'preview' : state.mode;
  for (const button of document.querySelectorAll('button[data-mode]')) {
    button.setAttribute('aria-pressed', String(!state.preview && button.dataset.mode === state.mode));
  }
  for (const button of document.querySelectorAll('[data-symbol]')) {
    button.setAttribute('aria-pressed', String(state.mode === 'place' && button.dataset.symbol === state.symbol));
  }
  const ref = state.selection.length === 1 ? state.selection[0] : null;
  const canOrient = !state.preview && (state.mode === 'place' || ref?.kind === 'device' || ref?.kind === 'device-label' ||
    (ref?.kind === 'note' && state.figure.notes[ref.index]?.arrow));
  $('#rotate').disabled = $('#flip').disabled = !canOrient;
  $('#undo').disabled = !state.past.length;
  $('#redo').disabled = !state.future.length;
  $('#preview').setAttribute('aria-pressed', String(state.preview));
  $('#document-name').textContent = state.name;
  $('#dirty').hidden = JSON.stringify(state.figure) === state.saved;
  showInspector();
  updateView();
  scheduleOverlay();
}

function remember() {
  state.past.push(structuredClone(state.figure));
  if (state.past.length > 100) state.past.shift();
  state.future = [];
}

function undo(forward = false) {
  const from = forward ? state.future : state.past;
  const to = forward ? state.past : state.future;
  if (!from.length) return;
  to.push(state.figure);
  state.figure = from.pop();
  state.selection = [];
  setMode('select');
}

function setMode(mode) {
  if (state.preview && mode !== 'select') togglePreview();
  state.mode = mode;
  state.route = [];
  state.rotation = 0;
  state.flipped = false;
  if (mode !== 'select') state.selection = [];
  refresh();
}

function togglePreview() {
  if (state.preview) {
    state.preview = false;
    [state.zoom, state.origin] = state.editView;
    refresh();
  } else {
    state.editView = [state.zoom, state.origin];
    state.preview = true;
    state.mode = 'select';
    state.route = [];
    refresh();
    fit();
  }
}

function manipulate(flip) {
  if (state.preview) return;
  const orient = item => ({ ...item, rotation: (flip ? 4 - item.rotation : item.rotation + 1) % 4,
    flipped: flip ? !item.flipped : item.flipped });
  if (state.mode === 'place') {
    Object.assign(state, orient({ rotation: state.rotation, flipped: state.flipped }));
    scheduleOverlay();
    return;
  }
  if (state.selection.length !== 1) return;
  const { kind, index } = state.selection[0];
  if (kind === 'device' || kind === 'device-label') {
    remember();
    replaceDevice(state.figure, index, orient(state.figure.devices[index]));
  } else if (kind === 'note' && state.figure.notes[index].arrow) {
    remember();
    state.figure.notes[index] = orient(state.figure.notes[index]);
  }
  refresh();
}

function elementRef(element) {
  const group = element.closest?.('[data-kind]');
  return group ? { kind: group.dataset.kind, index: Number(group.dataset.index) } : null;
}

function combine(hits, toggle) {
  const next = new Map();
  for (const ref of hits) if (!next.has(objectKey(ref)) || ref.kind === 'device') next.set(objectKey(ref), ref);
  if (!toggle) return [...next.values()];
  const previous = new Map(state.selection.map(ref => [objectKey(ref), ref]));
  return [...previous].filter(([key]) => !next.has(key)).map(([, ref]) => ref)
    .concat([...next].filter(([key]) => !previous.has(key)).map(([, ref]) => ref));
}

function boxPoints(start, end) {
  const a = inWorld(start), b = inWorld(end);
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])];
}

function enclosing(start, end) {
  const [x, y, width, height] = boxPoints(start, end);
  return [...art.querySelectorAll('g[data-kind]')].flatMap(group => {
    const box = group.getBBox();
    return box.x >= x && box.y >= y && box.x + box.width <= x + width && box.y + box.height <= y + height
      ? [elementRef(group)] : [];
  });
}

function removeSelection() {
  if (!state.selection.length || state.preview) return;
  remember();
  const selected = new Set(state.selection.map(refKey));
  const oldWires = state.figure.wires.filter((_, i) => selected.has(`wire:${i}`));
  state.figure.wires = state.figure.wires.filter((_, i) => !selected.has(`wire:${i}`));
  state.figure.devices = state.figure.devices.flatMap((device, i) => selected.has(`device:${i}`) ? [] :
    [selected.has(`device-label:${i}`) ? { ...device, text: '' } : device]);
  state.figure.notes = state.figure.notes.filter((_, i) => !selected.has(`note:${i}`));
  const other = [...state.figure.wires.flat(), ...state.figure.devices.flatMap(pins)];
  state.figure.junctions = state.figure.junctions.filter(p => !oldWires.flat().some(end => equal(end, p)) ||
    other.some(end => equal(end, p)));
  state.selection = [];
  refresh();
}

function finishWire(end = state.pointer && snap(state.pointer)) {
  if (!state.route.length) return;
  const route = end ? state.route.concat(elbow(state.route.at(-1), end, state.horizontal).slice(1)) : state.route;
  if (route.some((p, i) => i && !equal(p, route[i - 1]))) {
    remember();
    addWire(state.figure, route);
  }
  state.route = [];
  refresh();
}

function clickTool(at) {
  if (state.mode === 'place' && state.symbol) {
    remember();
    addDevice(state.figure, newDevice(state.figure, state.symbol, at, state.rotation, state.flipped));
    state.selection = [{ kind: 'device', index: state.figure.devices.length - 1 }];
    setMode('select');
  } else if (state.mode === 'wire') {
    if (!state.route.length) state.route = [at];
    else if (!equal(at, state.route.at(-1)) && connectionAt(state.figure, at)) finishWire(at);
    else state.route.push(...elbow(state.route.at(-1), at, state.horizontal).slice(1));
    scheduleOverlay();
  } else if (state.mode === 'label' || state.mode === 'arrow') {
    remember();
    const arrow = state.mode === 'arrow';
    state.figure.notes.push({ at, text: arrow ? 'I_OUT' : 'Label', style: 'simple', arrow, rotation: 0, flipped: false });
    state.selection = [{ kind: 'note', index: state.figure.notes.length - 1 }];
    setMode('select');
    const input = $('.property-form input');
    input?.focus();
    input?.select();
  }
}

function gestureDelta(gesture, point) {
  const from = snap(gesture.start), to = snap(point);
  const delta = [to[0] - from[0], to[1] - from[1]];
  if (state.selection.length === 1 && state.selection[0].kind === 'wire') {
    const [a, b] = state.figure.wires[state.selection[0].index];
    return a[1] === b[1] ? [0, delta[1]] : [delta[0], 0];
  }
  return delta;
}

function scheduleOverlay() {
  if (!overlayFrame) overlayFrame = requestAnimationFrame(drawOverlay);
}

function drawOverlay() {
  overlayFrame = null;
  overlay.replaceChildren();
  if (state.preview || !state.pointer) return;
  const color = 'var(--accent)';
  const point = snap(state.pointer);
  const gesture = state.gesture;
  if (state.mode === 'wire') {
    if (state.route.length) drawPath(overlay, state.route.concat(elbow(state.route.at(-1), point, state.horizontal).slice(1)), color, false, .09, '.17 .14');
    circle(overlay, point, .18, 'none', color);
  } else if (state.mode === 'place' && state.symbol) {
    const device = newDevice(state.figure, state.symbol, point, state.rotation, state.flipped);
    symbolDrawing(overlay, device.kind, p => transform(device, p), color, 'var(--canvas)');
    drawLabel(overlay, device, deviceLabel(device), color);
  } else if (state.mode === 'label' || state.mode === 'arrow') {
    circle(overlay, point, .13, color);
  } else if (gesture?.type === 'box' && gesture.dragged) {
    const [x, y, width, height] = boxPoints(gesture.start, state.pointer);
    overlay.append(svg('rect', { x, y, width, height, fill: color, 'fill-opacity': .07, stroke: color,
      'stroke-width': .055, 'stroke-dasharray': '.16 .10' }));
  } else if (gesture?.type === 'move' && gesture.dragged) {
    const delta = gestureDelta(gesture, state.pointer);
    if (!delta.some(Boolean)) return;
    for (const { kind, index } of state.selection) {
      if (kind === 'wire') drawPath(overlay, state.figure.wires[index].map(p => add(p, delta)), color, false, .09, '.19 .12');
      else if (kind === 'note') {
        const note = { ...state.figure.notes[index], at: add(state.figure.notes[index].at, delta) };
        for (const shape of arrowShapes(note)) drawPath(overlay, shape.points, color, shape.fill);
        drawLabel(overlay, note, noteLabel(note), color);
      } else {
        const device = { ...state.figure.devices[index], at: add(state.figure.devices[index].at, delta) };
        if (kind === 'device') symbolDrawing(overlay, device.kind, p => transform(device, p), color, 'var(--canvas)');
        drawLabel(overlay, device, deviceLabel(device), color);
      }
    }
  }
}

stage.addEventListener('pointerdown', event => {
  if (event.button > 1) return;
  event.preventDefault();
  stage.focus({ preventScroll: true });
  const point = screenPoint(event);
  state.pointer = point;
  if (event.button === 1) {
    if (state.preview) return;
    state.gesture = { type: 'pan', start: point, origin: state.origin };
    stage.classList.add('panning');
  } else if (state.preview) return;
  else if (state.mode !== 'select') {
    clickTool(snap(point));
    return;
  } else {
    const hit = elementRef(event.target);
    const toggle = event.ctrlKey || event.metaKey;
    if (toggle || !hit) state.gesture = { type: 'box', start: point, toggle, hit, dragged: false };
    else {
      const already = state.selection.some(ref => refKey(ref) === refKey(hit) ||
        (state.selection.length > 1 && objectKey(ref) === objectKey(hit)));
      if (!already) state.selection = [hit];
      state.gesture = { type: 'move', start: point, dragged: false };
      refresh();
    }
  }
  stage.setPointerCapture(event.pointerId);
});

stage.addEventListener('pointermove', event => {
  const point = screenPoint(event);
  state.pointer = point;
  const gesture = state.gesture;
  if (gesture) {
    const delta = [point[0] - gesture.start[0], point[1] - gesture.start[1]];
    gesture.dragged ||= Math.max(...delta.map(Math.abs)) >= 4;
    if (gesture.type === 'pan') {
      state.origin = add(gesture.origin, delta);
      updateView();
    }
  }
  scheduleOverlay();
});

stage.addEventListener('pointerup', event => {
  const gesture = state.gesture;
  if (!gesture) return;
  state.gesture = null;
  const point = screenPoint(event);
  if (gesture.type === 'pan') stage.classList.remove('panning');
  if (gesture.type === 'box') {
    const hits = gesture.dragged ? enclosing(gesture.start, point) : gesture.hit ? [gesture.hit] : [];
    state.selection = combine(hits, gesture.toggle);
    refresh();
  } else if (gesture.type === 'move') {
    const delta = gestureDelta(gesture, point);
    if (gesture.dragged && delta.some(Boolean)) {
      remember();
      state.selection = moveGroup(state.figure, state.selection, delta);
      refresh();
    }
  }
  scheduleOverlay();
});

stage.addEventListener('pointercancel', () => { state.gesture = null; stage.classList.remove('panning'); scheduleOverlay(); });
stage.addEventListener('pointerleave', () => { if (!state.gesture) { state.pointer = null; scheduleOverlay(); } });
stage.addEventListener('dblclick', () => {
  if (state.mode === 'wire') finishWire();
  else { const field = $('.property-form input'); field?.focus(); field?.select(); }
});
stage.addEventListener('wheel', event => { event.preventDefault(); zoomAt(event.deltaY < 0 ? 1.13 : 1 / 1.13, screenPoint(event)); }, { passive: false });

function fileStem() {
  return state.name.replace(/\.json$/i, '').trim().replace(/[<>:"/\\|?*]/g, '-') || 'hekschem';
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = html('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function saveProject() {
  const filename = `${fileStem()}.json`;
  download(new Blob([JSON.stringify(state.figure, null, 2) + '\n'], { type: 'application/json' }), filename);
  state.saved = JSON.stringify(state.figure);
  refresh();
  showStatus(`Downloaded ${filename}`);
}

function canReplaceProject() {
  return JSON.stringify(state.figure) === state.saved || window.confirm('Discard your unsaved changes?');
}

function changeProject(figure, name) {
  state.figure = figure;
  state.saved = JSON.stringify(figure);
  state.name = name;
  state.past = [];
  state.future = [];
  state.preview = false;
  state.selection = [];
  setMode('select');
  fit();
}

function exportImage() {
  const box = bounds();
  const output = svg('svg', {
    viewBox: `${box.x} ${box.y} ${box.width} ${box.height}`, width: `${box.width * 2.5}mm`, height: `${box.height * 2.5}mm` });
  output.append(svg('rect', { ...box, fill: '#ffffff' }));
  renderFigure(output, state.figure, { print: true });
  return { output, box };
}

async function exportFile(kind) {
  $('#export-menu').open = false;
  const filename = `${fileStem()}.${kind}`;
  if (kind === 'tex') {
    download(new Blob([exportTex(state.figure)], { type: 'text/plain' }), filename);
  } else {
    const { output, box } = exportImage();
    const serialize = () => new Blob([new XMLSerializer().serializeToString(output)], { type: 'image/svg+xml;charset=utf-8' });
    if (kind === 'svg') download(serialize(), filename);
    else {
      const density = Math.min(600 * 2.5 / 25.4, 4096 / Math.max(box.width, box.height));
      const raster = document.createElement('canvas');
      raster.width = Math.max(1, Math.ceil(box.width * density));
      raster.height = Math.max(1, Math.ceil(box.height * density));
      output.setAttribute('width', raster.width);
      output.setAttribute('height', raster.height);
      const url = URL.createObjectURL(serialize());
      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        raster.getContext('2d').drawImage(image, 0, 0, raster.width, raster.height);
        const png = await new Promise(resolve => raster.toBlob(resolve, 'image/png'));
        if (!png) throw new Error('The browser could not create a PNG.');
        download(png, filename);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  }
  showStatus(`Downloaded ${filename}`);
}

$('#file-input').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    const figure = readFigure(await file.text());
    if (canReplaceProject()) { changeProject(figure, file.name.replace(/\.json$/i, '')); showStatus(`Opened ${file.name}`); }
  } catch (error) {
    showStatus(error.message || 'Could not open the project.');
  }
});

for (const button of document.querySelectorAll('button[data-mode]')) button.addEventListener('click', () => setMode(button.dataset.mode));
for (const button of document.querySelectorAll('[data-export]')) button.addEventListener('click', () =>
  exportFile(button.dataset.export).catch(error => showStatus(error.message || 'Export failed.')));
$('#symbol-search').addEventListener('input', buildLibrary);
$('#new-file').addEventListener('click', () => { if (canReplaceProject()) changeProject(emptyFigure(), 'Untitled schematic'); });
$('#open-file').addEventListener('click', () => $('#file-input').click());
$('#save-file').addEventListener('click', saveProject);
$('#undo').addEventListener('click', () => undo());
$('#redo').addEventListener('click', () => undo(true));
$('#rotate').addEventListener('click', () => manipulate(false));
$('#flip').addEventListener('click', () => manipulate(true));
$('#preview').addEventListener('click', togglePreview);
$('#fit').addEventListener('click', fit);
$('#zoom-in').addEventListener('click', () => zoomAt(1.2, [stage.clientWidth / 2, stage.clientHeight / 2]));
$('#zoom-out').addEventListener('click', () => zoomAt(1 / 1.2, [stage.clientWidth / 2, stage.clientHeight / 2]));
$('#library-toggle').addEventListener('click', () => {
  const hidden = workspace.classList.toggle('hide-library');
  $('#library-toggle').setAttribute('aria-pressed', String(!hidden));
  if (state.preview) fit();
});
$('#help').addEventListener('click', () => $('#help-dialog').showModal());
$('#theme').addEventListener('click', () => {
  const dark = document.body.classList.toggle('dark');
  $('#theme').setAttribute('aria-pressed', String(dark));
  $('#theme use').setAttribute('href', dark ? '#i-sun' : '#i-moon');
});

document.addEventListener('keydown', event => {
  if (event.target.matches?.('input, textarea, select') || $('#help-dialog').open) return;
  const key = event.key.toLowerCase();
  const control = event.ctrlKey || event.metaKey;
  if (control && ['s', 'o', 'z', 'y'].includes(key)) {
    event.preventDefault();
    if (key === 's') saveProject();
    else if (key === 'o') $('#file-input').click();
    else undo(key === 'y' || event.shiftKey);
  } else if (!control && key === 'escape') {
    if (state.mode === 'select') state.selection = [];
    state.gesture = null;
    setMode('select');
  } else if (!control && key === 'w') {
    if (state.mode === 'wire' && state.route.length) finishWire();
    else { setMode('wire'); if (state.pointer) state.route = [snap(state.pointer)]; }
  } else if (key === 'enter' && state.mode === 'wire' && state.route.length && event.target === stage) {
    event.preventDefault();
    finishWire();
  } else if (key === ' ' && state.mode === 'wire' && event.target === stage) {
    event.preventDefault(); state.horizontal = !state.horizontal; scheduleOverlay();
  } else if (!control && key === 'l') setMode('label');
  else if (!control && key === 'r') manipulate(false);
  else if (!control && key === 'f') event.shiftKey ? manipulate(true) : fit();
  else if (!control && key === 'p') togglePreview();
  else if (!control && key === 'j' && state.mode === 'select' && state.pointer && !state.preview) {
    const point = snap(state.pointer);
    if (connectionAt(state.figure, point)) { remember(); toggleJunction(state.figure, point); state.selection = []; refresh(); }
  } else if (!control && key === 'q') { $('.property-form input')?.focus(); }
  else if (key === 'delete') removeSelection();
});

window.addEventListener('resize', () => { if (state.preview) fit(); });
window.addEventListener('beforeunload', event => {
  if (JSON.stringify(state.figure) !== state.saved) {
    event.preventDefault();
    event.returnValue = '';
  }
});
buildLibrary();
refresh();
fit();

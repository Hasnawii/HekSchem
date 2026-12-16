import { html, svg } from './dom.js';
import { exportFigure } from './export.js?v=10';
import { fontStack, schematicFonts } from './fonts.js?v=7';
import { renderInspector } from './inspector.js?v=10';
import {
  add, addDevice, addWire, arrowShapes, connectionAt, copySelection, deleteSelection, deviceLabel, elbow, emptyFigure,
  equal, maxProjectBytes, minimumGridStep, moveGroup, newDevice, noteLabel, parseProjectJson, pasteSelection, readFigure,
  refKey, replaceDevice, snapConnection, snapToGrid, toggleJunction, transform, validateFigure,
} from './model.js?v=8';
import { supplyRails } from './rails.js?v=8';
import { circle, drawLabel, drawPath, drawRailLabel, drawingBounds, renderFigure, symbolDrawing, symbolThumbnail } from './render.js?v=10';
import { symbols, symbolGroups } from './symbols.js?v=8';

const $ = selector => document.querySelector(selector);
const stage = $('#canvas');
const art = $('#art');
const overlay = $('#overlay');
const workspace = $('#workspace');
const libraryToggle = $('#library-toggle');
const propertiesToggle = $('#properties-toggle');
const cutButton = $('#cut-selection');
const copyButton = $('#copy-selection');
const pasteButton = $('#paste-selection');
const compactLayout = window.matchMedia('(max-width: 1024px)');
const phoneLayout = window.matchMedia('(max-width: 660px)');
const saveDialog = $('#save-dialog');
const projectName = $('#project-name');
const fontPicker = $('#schematic-font');
const gridStepOutput = $('#grid-step');
const untitledName = 'Untitled schematic';
// Keep selections copied in older releases readable after the rename.
const clipboardType = 'hekschem-selection';
const maximumZoom = 95;
const maximumGridStep = 8;
const moveSteps = new Map([
  ['arrowleft', [-1, 0]], ['arrowright', [1, 0]], ['arrowup', [0, -1]], ['arrowdown', [0, 1]],
]);
const state = {
  figure: emptyFigure(), saved: JSON.stringify(emptyFigure()), name: '',
  mode: 'select', symbol: null, rotation: 0, flipped: false, selection: [], route: [], horizontal: true,
  past: [], future: [], zoom: 25, gridStep: 1, origin: [0, 0], pointer: null, gesture: null, preview: false, editView: null,
};
let statusTimer;
let overlayFrame;
let updateInspectorPreview;
let spaceHeld = false;
let editorClipboard = null;
const touches = new Map();
let touchView = null;

const objectKey = ref => `${ref.kind === 'device-label' ? 'device' : ref.kind}:${ref.index}`;
function buildLibrary() {
  const target = $('#symbol-groups');
  target.replaceChildren();
  const query = $('#symbol-search').value.trim().toLowerCase();
  for (const [name, kinds] of symbolGroups) {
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
      button.append(symbolThumbnail(kind), html('span', symbols[kind].name));
      button.addEventListener('click', () => setMode('place', kind));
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
  const size = state.zoom * state.gridStep;
  grid.setAttribute('x', x % size);
  grid.setAttribute('y', y % size);
  grid.setAttribute('width', size);
  grid.setAttribute('height', size);
  $('#grid-lines').setAttribute('d', `M 0 ${size} V 0 H ${size}`);
  $('#grid-paper').style.display = state.preview || size < 4 ? 'none' : '';
  $('#drawing-area').classList.toggle('figure-preview', state.preview);
  const gridStep = `Grid ${state.gridStep}`;
  if (gridStepOutput.value !== gridStep) gridStepOutput.value = gridStep;
  const zoomPercent = state.zoom / 25 * 100;
  $('#zoom-level').value = zoomPercent < 1 ? '<1%' : `${Math.round(zoomPercent)}%`;
}

function screenPoint(event) {
  const { left, top } = stage.getBoundingClientRect();
  return [event.clientX - left, event.clientY - top];
}

function inWorld(point) {
  return [(point[0] - state.origin[0]) / state.zoom, (point[1] - state.origin[1]) / state.zoom];
}

const snap = point => snapToGrid(inWorld(point), state.gridStep);
const wirePoint = point => snapConnection(state.figure, inWorld(point), state.gridStep, Math.min(8 / state.zoom, state.gridStep / 2));

function zoomAround(zoom, point, at, minimumZoom = Math.min(5, state.zoom)) {
  state.zoom = Math.min(maximumZoom, Math.max(minimumZoom, zoom));
  state.origin = [point[0] - at[0] * state.zoom, point[1] - at[1] * state.zoom];
  updateView();
  scheduleOverlay();
}

function zoomAt(factor, point) {
  zoomAround(state.zoom * factor, point, inWorld(point));
}

function fit() {
  const { width, height } = stage.getBoundingClientRect();
  const box = drawingBounds(art);
  const availableWidth = Math.max(1, width - 52);
  const availableHeight = Math.max(1, height - 54);
  state.zoom = Math.min(state.preview ? maximumZoom : 30, availableWidth / box.width, availableHeight / box.height);
  state.origin = [width / 2 - (box.x + box.width / 2) * state.zoom, height / 2 - (box.y + box.height / 2) * state.zoom];
  updateView();
}

function updateDirtyIndicator() {
  $('#dirty').hidden = JSON.stringify(state.figure) === state.saved;
}

function updateFont() {
  const family = fontStack(schematicFonts[state.figure.font]);
  art.setAttribute('font-family', family);
  overlay.setAttribute('font-family', family);
  workspace.style.setProperty('--schematic-font', family);
  fontPicker.value = state.figure.font;
}

function updateHistoryControls() {
  $('#undo').disabled = !state.past.length;
  $('#redo').disabled = !state.future.length;
  updateDirtyIndicator();
}

function updateClipboardControls() {
  cutButton.disabled = copyButton.disabled = state.preview || !state.selection.length;
  pasteButton.disabled = state.preview || !editorClipboard;
}

function setLibraryOpen(open) {
  workspace.classList.toggle('hide-library', !open);
  libraryToggle.setAttribute('aria-pressed', String(open));
  if (open && phoneLayout.matches) setPropertiesOpen(false);
}

function setPropertiesOpen(open) {
  workspace.classList.toggle('show-properties', open);
  propertiesToggle.setAttribute('aria-expanded', String(open));
  if (open && phoneLayout.matches) setLibraryOpen(false);
}

function focusSelectionLabel(select = false) {
  const input = $('#selection-details [name="label"]');
  if (!input) return;
  if (compactLayout.matches) setPropertiesOpen(true);
  input.focus();
  if (select) input.select();
}

function redrawArt() {
  art.replaceChildren();
  renderFigure(art, state.figure, { interactive: !state.preview, selected: state.preview ? [] : state.selection, print: state.preview });
}

function refresh() {
  redrawArt();
  const canvasMode = state.preview && state.mode !== 'pan' ? 'preview' : state.mode;
  stage.dataset.mode = canvasMode;
  for (const button of document.querySelectorAll('button[data-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === canvasMode));
  }
  for (const button of document.querySelectorAll('[data-symbol]')) {
    button.setAttribute('aria-pressed', String(state.mode === 'place' && button.dataset.symbol === state.symbol));
  }
  const ref = state.selection.length === 1 ? state.selection[0] : null;
  const canOrient = !state.preview && (state.mode === 'place' || ref?.kind === 'device' || ref?.kind === 'device-label' ||
    (ref?.kind === 'note' && state.figure.notes[ref.index]?.arrow));
  $('#rotate').disabled = $('#flip').disabled = !canOrient;
  updateHistoryControls();
  updateClipboardControls();
  updateFont();
  $('#preview').setAttribute('aria-pressed', String(state.preview));
  const selection = state.preview ? [] : state.selection;
  $('#delete-selection').disabled = !selection.length;
  workspace.classList.toggle('has-selection', Boolean(selection.length));
  if (!selection.length) setPropertiesOpen(false);
  updateInspectorPreview = renderInspector($('#selection-details'), state.figure, selection, editSelection);
  updateView();
  scheduleOverlay();
}

function editSelection({ kind, index }, updated, moved) {
  remember();
  if (kind === 'note') state.figure.notes[index] = updated;
  else if (moved) replaceDevice(state.figure, index, updated);
  else state.figure.devices[index] = updated;
  refresh();
  showStatus('Selection updated');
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

function setMode(mode, symbol = null) {
  cancelKeyboardMove();
  if (state.gesture?.type === 'tool-tap') state.gesture = null;
  releasePanKey();
  const drawingTool = mode !== 'select' && mode !== 'pan';
  if (state.preview && drawingTool) togglePreview();
  state.mode = mode;
  state.symbol = symbol;
  state.route = [];
  state.rotation = 0;
  state.flipped = false;
  if (drawingTool) {
    state.selection = [];
    if (phoneLayout.matches) setLibraryOpen(false);
  }
  refresh();
}

function togglePreview() {
  cancelKeyboardMove();
  releasePanKey();
  if (state.preview) {
    state.preview = false;
    [state.zoom, state.origin] = state.editView;
    refresh();
  } else {
    state.editView = [state.zoom, state.origin];
    state.preview = true;
    if (state.mode !== 'pan') state.mode = 'select';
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
  cancelKeyboardMove();
  remember();
  deleteSelection(state.figure, state.selection);
  state.selection = [];
  refresh();
}

function finishWire(end = state.pointer && wirePoint(state.pointer)) {
  if (!state.route.length) return;
  const route = end ? state.route.concat(elbow(state.route.at(-1), end, state.horizontal).slice(1)) : state.route;
  if (route.some((p, i) => i && !equal(p, route[i - 1]))) {
    remember();
    addWire(state.figure, route);
  }
  state.route = [];
  refresh();
}

function clickTool(point) {
  const at = state.mode === 'wire' ? wirePoint(point) : snap(point);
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
    focusSelectionLabel(true);
  }
}

function gestureDelta(gesture, point) {
  const [x, y] = inWorld(point);
  let delta = snapToGrid([x - gesture.from[0], y - gesture.from[1]], state.gridStep);
  if (gesture.keyboard) delta = add(delta, gesture.keyboardOffset);
  const selection = gesture.selection ?? state.selection;
  if (selection.length === 1 && selection[0].kind === 'wire') {
    const [a, b] = state.figure.wires[selection[0].index];
    return a[1] === b[1] ? [0, delta[1]] : [delta[0], 0];
  }
  return delta;
}

function startKeyboardMove() {
  if (state.preview || state.mode !== 'select' || !state.selection.length || state.gesture || touchView) return;
  const point = state.pointer ?? [stage.clientWidth / 2, stage.clientHeight / 2];
  state.pointer = point;
  state.gesture = { type: 'move', from: inWorld(point), dragged: true, keyboard: true, keyboardOffset: [0, 0] };
  stage.classList.add('moving');
  stage.focus({ preventScroll: true });
  showStatus('Arrow keys move. Enter or click places. Esc cancels.');
  scheduleOverlay();
}

function cancelKeyboardMove() {
  if (!state.gesture?.keyboard) return;
  state.gesture = null;
  stage.classList.remove('moving');
  showStatus('');
  scheduleOverlay();
}

function finishMove(gesture, point) {
  const delta = gestureDelta(gesture, point);
  const selection = gesture.selection ?? state.selection;
  if (gesture.dragged && delta.some(Boolean)) {
    remember();
    state.selection = moveGroup(state.figure, selection, delta);
  } else if (selection !== state.selection) state.selection = selection;
  else return;
  refresh();
}

function placeKeyboardMove(point) {
  const gesture = state.gesture;
  cancelKeyboardMove();
  finishMove(gesture, point);
}

function scheduleOverlay() {
  if (!overlayFrame) overlayFrame = requestAnimationFrame(drawOverlay);
}

function drawOverlay() {
  overlayFrame = null;
  overlay.replaceChildren();
  if (state.preview) return;
  const color = 'var(--selection-ink)';
  if (state.mode === 'wire') {
    const point = state.pointer ? wirePoint(state.pointer) : state.route.at(-1);
    if (!point) return;
    if (state.route.length) drawPath(overlay, state.route.concat(elbow(state.route.at(-1), point, state.horizontal).slice(1)), color, false, .09, '.17 .14');
    circle(overlay, point, .18, 'none', color);
    return;
  }
  if (!state.pointer) return;
  const point = snap(state.pointer);
  const gesture = state.gesture;
  if (state.mode === 'place' && state.symbol) {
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
    const selection = gesture.selection ?? state.selection;
    const rails = selection.some(ref => ref.kind === 'device-label' && state.figure.devices[ref.index].kind === 'supply')
      ? supplyRails(state.figure) : null;
    for (const { kind, index } of selection) {
      if (kind === 'wire') drawPath(overlay, state.figure.wires[index].map(p => add(p, delta)), color, false, .09, '.19 .12');
      else if (kind === 'note') {
        const note = { ...state.figure.notes[index], at: add(state.figure.notes[index].at, delta) };
        for (const shape of arrowShapes(note)) drawPath(overlay, shape.points, color, shape.fill);
        drawLabel(overlay, note, noteLabel(note), color);
      } else {
        const device = { ...state.figure.devices[index], at: add(state.figure.devices[index].at, delta) };
        if (kind === 'device') symbolDrawing(overlay, device.kind, p => transform(device, p), color, 'var(--canvas)');
        const rail = kind === 'device-label' && rails?.get(index);
        if (rail) drawRailLabel(overlay, rail, add(device.label_shift, delta), color);
        else drawLabel(overlay, device, deviceLabel(device), color);
      }
    }
  }
}

function touchPair() {
  const [[ax, ay], [bx, by]] = touches.values();
  return { center: [(ax + bx) / 2, (ay + by) / 2], distance: Math.max(1, Math.hypot(ax - bx, ay - by)) };
}

function beginTouchView() {
  cancelKeyboardMove();
  state.gesture = null;
  state.pointer = null;
  const { center, distance } = touchPair();
  touchView = { anchor: inWorld(center), zoom: state.zoom, distance };
  stage.classList.add('panning');
  scheduleOverlay();
}

function endTouch(event) {
  if (!touches.delete(event.pointerId)) return true;
  if (!touchView) return false;

  // A remaining finger belongs to this gesture until it lifts or another joins it.
  if (touches.size >= 2) beginTouchView();
  else stage.classList.remove('panning');
  if (!touches.size) touchView = null;
  return true;
}

stage.addEventListener('pointerdown', event => {
  const touch = event.pointerType === 'touch';
  if (event.button > 1 || (!touch && (event.isPrimary === false || touches.size))) return;
  event.preventDefault();
  stage.focus({ preventScroll: true });
  const point = screenPoint(event);
  if (touch) {
    touches.set(event.pointerId, point);
    stage.setPointerCapture(event.pointerId);
    if (touches.size === 2) beginTouchView();
    if (touchView) return;
  }
  state.pointer = point;
  if (state.gesture?.keyboard) {
    if (!touch && event.button === 0) placeKeyboardMove(point);
    return;
  }
  if (event.button === 1 || state.mode === 'pan' || (spaceHeld && state.mode === 'select')) {
    state.gesture = { type: 'pan', start: point, origin: state.origin };
    stage.classList.add('panning');
  } else if (state.preview) return;
  else if (state.mode !== 'select') {
    if (!touch) { clickTool(point); return; }
    state.gesture = { type: 'tool-tap', mode: state.mode, start: point, dragged: false };
  } else {
    const hit = elementRef(event.target);
    const toggle = event.ctrlKey || event.metaKey;
    if (toggle || !hit) state.gesture = { type: 'box', start: point, toggle, hit, dragged: false };
    else {
      const already = state.selection.some(ref => refKey(ref) === refKey(hit) ||
        (state.selection.length > 1 && objectKey(ref) === objectKey(hit)));
      const selection = already ? state.selection : [hit];
      state.gesture = { type: 'move', start: point, from: inWorld(point), dragged: false, selection };
      if (!touch) {
        state.selection = selection;
        refresh();
      }
    }
  }
  if (!touch) stage.setPointerCapture(event.pointerId);
});

stage.addEventListener('pointermove', event => {
  const point = screenPoint(event);
  if (event.pointerType === 'touch') {
    if (!touches.has(event.pointerId)) return;
    touches.set(event.pointerId, point);
    if (touchView) {
      if (touches.size >= 2) {
        const { center, distance } = touchPair();
        zoomAround(touchView.zoom * distance / touchView.distance, center, touchView.anchor, Math.min(5, touchView.zoom));
      }
      return;
    }
  } else if (touches.size) return;
  state.pointer = point;
  const gesture = state.gesture;
  if (gesture && !gesture.keyboard) {
    const delta = [point[0] - gesture.start[0], point[1] - gesture.start[1]];
    gesture.dragged ||= Math.max(...delta.map(Math.abs)) >= (gesture.type === 'tool-tap' ? 8 : 4);
    if (gesture.type === 'pan') {
      state.origin = add(gesture.origin, delta);
      updateView();
    }
  }
  scheduleOverlay();
});

stage.addEventListener('pointerup', event => {
  const touch = event.pointerType === 'touch';
  if (touch ? endTouch(event) : touches.size) return;
  const gesture = state.gesture;
  if (!gesture) return;
  const point = screenPoint(event);
  if (gesture.keyboard) {
    if (touch) placeKeyboardMove(point);
    return;
  }
  state.gesture = null;
  if (gesture.type === 'pan') stage.classList.remove('panning');
  if (gesture.type === 'box') {
    const hits = gesture.dragged ? enclosing(gesture.start, point) : gesture.hit ? [gesture.hit] : [];
    state.selection = combine(hits, gesture.toggle);
    refresh();
  } else if (gesture.type === 'move') finishMove(gesture, point);
  else if (gesture.type === 'tool-tap' && !gesture.dragged && state.mode === gesture.mode && !state.preview) {
    clickTool(point);
  }
  if (touch) state.pointer = null;
  scheduleOverlay();
});

function cancelPointer(event) {
  if (event.pointerType === 'touch' ? endTouch(event) : touches.size) return;
  cancelKeyboardMove();
  releasePanKey();
  state.gesture = null;
  state.pointer = null;
  stage.classList.remove('panning');
  scheduleOverlay();
}

stage.addEventListener('pointercancel', cancelPointer);
stage.addEventListener('lostpointercapture', event => {
  if (event.target === stage && event.pointerType === 'touch' && touches.has(event.pointerId)) cancelPointer(event);
});
stage.addEventListener('pointerleave', () => { if (!state.gesture) { state.pointer = null; scheduleOverlay(); } });
stage.addEventListener('dblclick', () => {
  if (touchView || spaceHeld || state.mode === 'pan') return;
  if (state.mode === 'wire') finishWire();
  else focusSelectionLabel(true);
});
stage.addEventListener('wheel', event => { event.preventDefault(); zoomAt(event.deltaY < 0 ? 1.13 : 1 / 1.13, screenPoint(event)); }, { passive: false });

function fileStem(name) {
  const cleaned = name.trim().replace(/(?:\.json)+$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').replace(/[. ]+$/, '');
  return /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(cleaned) ? '_' + cleaned : cleaned;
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

function openSaveDialog() {
  if (saveDialog.open) return;
  projectName.setCustomValidity('');
  projectName.value = state.name;
  saveDialog.showModal();
  projectName.select();
}

function saveProject(event) {
  event.preventDefault();
  const name = fileStem(projectName.value);
  if (!name) {
    projectName.setCustomValidity('Enter a file name.');
    projectName.reportValidity();
    return;
  }
  const filename = `${name}.json`;
  download(new Blob([JSON.stringify(state.figure, null, 2) + '\n'], { type: 'application/json' }), filename);
  state.name = name;
  state.saved = JSON.stringify(state.figure);
  saveDialog.close();
  updateDirtyIndicator();
  showStatus(`Downloaded ${filename}`);
}

async function exportFile(kind) {
  $('#export-menu').open = false;
  const filename = `${fileStem(state.name || untitledName) || 'schemhek'}.${kind}`;
  if (kind === 'pdf') showStatus('Preparing PDF…');
  const file = await exportFigure(state.figure, kind, filename);
  if (file) {
    download(file, filename);
    showStatus(`Downloaded ${filename}`);
  } else {
    showStatus('Choose Save as PDF in the print dialog.');
  }
}

function reportExportError(kind, error) {
  const message = error.message || 'Export failed.';
  if (kind === 'tex') {
    $('#tex-export-message').textContent = message;
    $('#tex-export-dialog').showModal();
  } else showStatus(message);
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

$('#file-input').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  if (file.size > maxProjectBytes) {
    showStatus('Project files must be 5 MiB or smaller.');
    return;
  }
  try {
    const figure = readFigure(await file.text());
    if (canReplaceProject()) { changeProject(figure, file.name.replace(/\.json$/i, '')); showStatus(`Opened ${file.name}`); }
  } catch (error) {
    showStatus(error.message || 'Could not open the project.');
  }
});

for (const button of document.querySelectorAll('button[data-mode]')) button.addEventListener('click', () => setMode(button.dataset.mode));
for (const button of document.querySelectorAll('[data-export]')) button.addEventListener('click', () => {
  const kind = button.dataset.export;
  exportFile(kind).catch(error => reportExportError(kind, error));
});
$('#symbol-search').addEventListener('input', buildLibrary);
$('#new-file').addEventListener('click', () => { if (canReplaceProject()) changeProject(emptyFigure(), ''); });
$('#open-file').addEventListener('click', () => $('#file-input').click());
$('#save-file').addEventListener('click', openSaveDialog);
$('#save-project-form').addEventListener('submit', saveProject);
$('#cancel-save').addEventListener('click', () => saveDialog.close());
projectName.addEventListener('input', () => projectName.setCustomValidity(''));
$('#undo').addEventListener('click', () => undo());
$('#redo').addEventListener('click', () => undo(true));
$('#delete-selection').addEventListener('click', removeSelection);
$('#rotate').addEventListener('click', () => manipulate(false));
$('#flip').addEventListener('click', () => manipulate(true));
$('#preview').addEventListener('click', togglePreview);
$('#fit').addEventListener('click', fit);
for (const [value, { family }] of Object.entries(schematicFonts)) {
  const option = html('option', family);
  option.value = value;
  fontPicker.append(option);
}
fontPicker.addEventListener('change', () => {
  remember();
  state.figure.font = fontPicker.value;
  updateFont();
  redrawArt();
  updateInspectorPreview?.();
  scheduleOverlay();
  updateHistoryControls();
  if (state.preview) fit();
});
document.fonts.addEventListener('loadingdone', () => {
  if (art.querySelector('[data-math-label]')) redrawArt();
  updateInspectorPreview?.();
  scheduleOverlay();
  if (state.preview) fit();
});
$('#zoom-in').addEventListener('click', () => zoomAt(1.2, [stage.clientWidth / 2, stage.clientHeight / 2]));
$('#zoom-out').addEventListener('click', () => zoomAt(1 / 1.2, [stage.clientWidth / 2, stage.clientHeight / 2]));
libraryToggle.addEventListener('click', () => {
  setLibraryOpen(workspace.classList.contains('hide-library'));
  if (state.preview && !phoneLayout.matches) fit();
});
propertiesToggle.addEventListener('click', () => setPropertiesOpen(!workspace.classList.contains('show-properties')));
phoneLayout.addEventListener('change', event => { setLibraryOpen(!event.matches); fit(); });
compactLayout.addEventListener('change', () => setPropertiesOpen(false));
$('#help').addEventListener('click', () => $('#help-dialog').showModal());
$('#theme').addEventListener('click', () => {
  const dark = document.body.classList.toggle('dark');
  $('#theme').setAttribute('aria-pressed', String(dark));
  $('#theme use').setAttribute('href', dark ? '#i-sun' : '#i-moon');
});

function editingText(target) {
  return target.closest?.('input, textarea, select, [contenteditable]');
}

function releasePanKey() {
  spaceHeld = false;
  stage.classList.remove('pan-ready');
}

const hasClipboardObjects = fragment => fragment.devices.length || fragment.wires.length || fragment.notes.length;

function copyObjects(cut, writeText) {
  const fragment = copySelection(state.figure, state.selection);
  if (!hasClipboardObjects(fragment)) return;
  editorClipboard = { fragment, renumber: !cut };
  writeText(JSON.stringify({ type: clipboardType, cut, ...fragment }));
  if (cut) removeSelection();
  else updateClipboardControls();
  showStatus(cut ? 'Selection cut' : 'Selection copied');
}

function pasteObjects(clipboard) {
  if (state.preview || !clipboard) return;
  const { fragment, renumber } = clipboard;
  const point = state.pointer ?? [stage.clientWidth / 2, stage.clientHeight / 2];
  remember();
  state.selection = pasteSelection(state.figure, fragment, snap(point), { renumber, gridStep: state.gridStep });
  editorClipboard = clipboard;
  setMode('select');
  showStatus('Selection pasted');
}

function writeSystemClipboard(text) {
  // The editor clipboard still works when the browser denies system clipboard access.
  navigator.clipboard?.writeText?.(text).catch(() => {});
}

cutButton.addEventListener('click', () => copyObjects(true, writeSystemClipboard));
copyButton.addEventListener('click', () => copyObjects(false, writeSystemClipboard));
pasteButton.addEventListener('click', () => pasteObjects(editorClipboard));

for (const eventName of ['copy', 'cut']) {
  document.addEventListener(eventName, event => {
    if (!event.clipboardData || state.preview || !state.selection.length || editingText(event.target) ||
      document.querySelector('dialog[open]') || document.getSelection()?.isCollapsed === false) return;
    copyObjects(eventName === 'cut', text => {
      event.clipboardData.setData('text/plain', text);
      event.preventDefault();
    });
  });
}

document.addEventListener('paste', event => {
  if (!event.clipboardData || state.preview || editingText(event.target) || document.querySelector('dialog[open]')) return;
  let fragment, renumber;
  try {
    const data = parseProjectJson(event.clipboardData.getData('text/plain'));
    if (data?.type !== clipboardType) return;
    fragment = validateFigure(data);
    renumber = data.cut !== true;
  } catch {
    return;
  }
  if (!hasClipboardObjects(fragment)) return;
  event.preventDefault();
  pasteObjects({ fragment, renumber });
});

document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]')) return;
  const key = event.key.toLowerCase();
  const control = event.ctrlKey || event.metaKey;
  const moveStep = moveSteps.get(key);
  if (control && key === 's') {
    event.preventDefault();
    openSaveDialog();
    return;
  }
  if (editingText(event.target)) return;
  if (control && ['o', 'z', 'y'].includes(key)) {
    event.preventDefault();
    if (key === 'o') $('#file-input').click();
    else undo(key === 'y' || event.shiftKey);
  } else if (!control && key === 'escape') {
    if (state.gesture?.keyboard) {
      cancelKeyboardMove();
      return;
    }
    if (state.mode === 'select') state.selection = [];
    state.gesture = null;
    stage.classList.remove('panning');
    setMode('select');
  } else if (!control && key === 'm') {
    startKeyboardMove();
  } else if (!control && !event.altKey && key === 'g' && !state.preview) {
    event.preventDefault();
    state.gridStep = Math.max(minimumGridStep, Math.min(maximumGridStep, state.gridStep * (event.shiftKey ? 2 : .5)));
    updateView();
    scheduleOverlay();
  } else if (!control && !event.altKey && moveStep && state.gesture?.keyboard) {
    event.preventDefault();
    state.gesture.keyboardOffset = add(state.gesture.keyboardOffset, moveStep.map(value => value * state.gridStep));
    scheduleOverlay();
  } else if (key === 'enter' && state.gesture?.keyboard) {
    event.preventDefault();
    placeKeyboardMove(state.pointer);
  } else if (!control && key === 'w') {
    if (state.mode === 'wire' && state.route.length) finishWire();
    else { setMode('wire'); if (state.pointer) state.route = [wirePoint(state.pointer)]; }
  } else if (key === 'enter' && state.mode === 'wire' && state.route.length && event.target === stage) {
    event.preventDefault();
    finishWire();
  } else if (!control && !event.altKey && key === ' ') {
    if (state.mode === 'wire' && event.target === stage) {
      event.preventDefault();
      if (!event.repeat) state.horizontal = !state.horizontal;
      scheduleOverlay();
    } else if (state.mode === 'select' && (!state.gesture || spaceHeld) &&
        (event.target === stage || event.target === document.body)) {
      event.preventDefault();
      spaceHeld = true;
      stage.classList.add('pan-ready');
    }
  } else if (!control && key === 'l') setMode('label');
  else if (!control && key === 'r') manipulate(false);
  else if (!control && key === 'f') event.shiftKey ? manipulate(true) : fit();
  else if (!control && key === 'p') togglePreview();
  else if (!control && key === 'j' && state.mode === 'select' && state.pointer && !state.preview) {
    const point = wirePoint(state.pointer);
    if (connectionAt(state.figure, point)) { remember(); toggleJunction(state.figure, point); state.selection = []; refresh(); }
  } else if (!control && key === 'q') focusSelectionLabel();
  else if (!control && !event.altKey && (key === 'delete' || key === 'backspace')) {
    event.preventDefault();
    removeSelection();
  }
});

window.addEventListener('keyup', event => { if (event.key === ' ') releasePanKey(); });
window.addEventListener('blur', releasePanKey);
stage.addEventListener('blur', releasePanKey);
window.addEventListener('resize', () => { if (state.preview) fit(); });
window.addEventListener('beforeunload', event => {
  if (JSON.stringify(state.figure) !== state.saved) {
    event.preventDefault();
    event.returnValue = '';
  }
});
setLibraryOpen(!phoneLayout.matches);
buildLibrary();
refresh();
fit();

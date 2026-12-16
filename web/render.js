import { svg } from './dom.js';
import { fontStack, schematicFonts } from './fonts.js';
import { parseLatex, previewRuns } from './format.js';
import { layoutMath } from './math-layout.js';
import { arrowShapes, deviceLabel, junctionPoints, noteLabel, orient, refKey, symbolOrientation, transform } from './model.js';
import { railLabel, railSymbolShapes, supplyRails } from './rails.js';
import { symbols } from './symbols.js';

const normalStroke = .078;
const selectedStroke = .13;
export const millimetresPerGridStep = 2.5;

export function drawPath(parent, points, color, fill = false, width = normalStroke, dash = '') {
  const attributes = { points: points.map(p => p.join(',')).join(' '), fill: fill ? color : 'none',
    stroke: fill ? 'none' : color, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
  if (dash) attributes['stroke-dasharray'] = dash;
  parent.append(svg(fill ? 'polygon' : 'polyline', attributes));
}

export function circle(parent, [cx, cy], r, fill, outline = 'none', width = normalStroke) {
  parent.append(svg('circle', { cx, cy, r, fill, stroke: outline, 'stroke-width': width }));
}

export function symbolDrawing(parent, kind, place, color, paper, {
  thumbnail = false, width = normalStroke, shapes = symbols[kind].shapes,
} = {}) {
  if (kind === 'port') circle(parent, place([0, 0]), thumbnail ? .43 : .152, paper, color, width);
  for (const shape of shapes) drawPath(parent, shape.points.map(place), color, shape.fill, width);
}

export function symbolThumbnail(kind) {
  const { rotation, flipped } = symbolOrientation(kind);
  const place = point => orient(point, rotation, flipped);
  const points = symbols[kind].shapes.flatMap(shape => shape.points.map(place));
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const left = Math.min(0, ...xs), right = Math.max(0, ...xs);
  const top = Math.min(0, ...ys), bottom = Math.max(0, ...ys);
  const width = Math.max(2.5, right - left + .8), height = Math.max(2.5, bottom - top + .8);
  const x = (left + right - width) / 2, y = (top + bottom - height) / 2;
  const image = svg('svg', { viewBox: [x, y, width, height].join(' '), 'aria-hidden': 'true' });
  symbolDrawing(image, kind, place, 'currentColor', 'none', { thumbnail: true });
  return image;
}

export function drawLabel(parent, item, placement, color) {
  if (!item.text) return;
  if (item.style === 'latex') drawMathLabel(parent, drawingNodes(item), placement, color);
  else drawLabelRuns(parent, previewRuns(item.text, item.style), placement, color);
}

export function drawRailLabel(parent, rail, labelShift, color) {
  const placement = railLabel(rail, labelShift);
  if (rail.labels.some(item => item.style === 'latex')) {
    const nodes = rail.labels.flatMap((item, i) => i ? [{ type: 'text', value: ' / ' }, ...drawingNodes(item)] : drawingNodes(item));
    drawMathLabel(parent, nodes, placement, color);
    return;
  }
  const runs = rail.labels.flatMap(({ text, style }, i) => i ? [[' / ', 0], ...previewRuns(text, style)] : previewRuns(text, style));
  drawLabelRuns(parent, runs, placement, color);
}

function drawingNodes(item) {
  if (item.style === 'latex') {
    try { return parseLatex(item.text); } catch { return [{ type: 'text', value: item.text }]; }
  }
  return previewRuns(item.text, item.style).map(([value, shift]) => {
    const text = { type: 'text', value };
    return shift ? { type: 'script', marker: shift > 0 ? '_' : '^', children: [text] } : text;
  });
}

export function drawMathLabel(parent, nodes, { at: [x, y], anchor }, color) {
  const family = parent.closest('[font-family]')?.getAttribute('font-family') ?? 'serif';
  const box = layoutMath(nodes, family);
  const left = x - (anchor.endsWith('w') ? 0 : anchor.endsWith('e') ? box.width : box.width / 2);
  const baseline = y - (anchor.startsWith('s') ? box.bottom : anchor.startsWith('n') ? box.top : (box.top + box.bottom) / 2);
  const text = svg('text', { fill: color, 'xml:space': 'preserve', 'data-math-label': '' });
  for (const { value, x, y, size, style } of box.glyphs) {
    const run = svg('tspan', { x: left + x, y: baseline + y, 'font-size': size });
    if (style.family) run.setAttribute('font-family', style.family);
    if (style.italic) run.setAttribute('font-style', 'italic');
    if (style.bold) run.setAttribute('font-weight', 'bold');
    run.textContent = value;
    text.append(run);
  }
  for (const { points, width } of box.strokes) {
    drawPath(parent, points.map(([x, y]) => [left + x, baseline + y]), color, false, width);
  }
  parent.append(text);
}

function drawLabelRuns(parent, runs, { at: [x, y], anchor }, color) {
  const above = runs.some(([, shift]) => shift < 0) ? 1.17 : .91;
  const below = runs.some(([, shift]) => shift > 0) ? .43 : .25;
  const baseline = y + (anchor.startsWith('s') ? -below : anchor.startsWith('n') ? above : (above - below) / 2);
  const text = svg('text', { x, y: baseline, fill: color, 'font-size': 1.27, 'xml:space': 'preserve',
    'text-anchor': anchor.endsWith('w') ? 'start' : anchor.endsWith('e') ? 'end' : 'middle' });
  let previousOffset = 0;
  for (const [value, shift] of runs) {
    const offset = shift > 0 ? .24 : shift < 0 ? -.43 : 0;
    const run = svg('tspan', { dy: offset - previousOffset, 'font-size': shift ? .94 : 1.27 });
    previousOffset = offset;
    run.textContent = value;
    text.append(run);
  }
  parent.append(text);
}

const groupFor = (parent, kind, index, interactive) => {
  const group = svg('g', interactive ? { 'data-kind': kind, 'data-index': index } : {});
  parent.append(group);
  return group;
};

export function renderFigure(parent, figure, { interactive = false, selected = [], print = false } = {}) {
  parent.setAttribute('font-family', fontStack(schematicFonts[figure.font]));
  const ink = print ? '#222' : 'var(--ink)';
  const paper = print ? 'white' : 'var(--canvas)';
  const selectedKeys = new Set(selected.map(refKey));
  const selectedFor = (kind, index) => selectedKeys.has(`${kind}:${index}`);
  const colorFor = (kind, index) => selectedFor(kind, index) ? 'var(--selection-ink)' : ink;
  const widthFor = (kind, index) => selectedFor(kind, index) ? selectedStroke : normalStroke;
  const rails = supplyRails(figure);
  figure.wires.forEach((wire, i) => {
    const group = groupFor(parent, 'wire', i, interactive);
    if (interactive) drawPath(group, wire, 'transparent', false, .46);
    drawPath(group, wire, colorFor('wire', i), false, widthFor('wire', i));
  });
  figure.devices.forEach((device, i) => {
    const rail = rails.get(i);
    const group = groupFor(parent, 'device', i, interactive);
    if (interactive) {
      // A small center target makes hollow symbols selectable without hitting a lead.
      group.append(svg('rect', { x: device.at[0] - .58, y: device.at[1] - .58, width: 1.16, height: 1.16, fill: 'transparent' }));
    }
    symbolDrawing(group, device.kind, point => transform(device, point), colorFor('device', i), paper,
      { width: widthFor('device', i), shapes: rail ? railSymbolShapes(device, rail) : undefined });
    if (rail ? rail.labelIndex === i : device.text) {
      const label = groupFor(parent, 'device-label', i, interactive);
      const color = colorFor(selectedFor('device', i) ? 'device' : 'device-label', i);
      if (rail) drawRailLabel(label, rail, device.label_shift, color);
      else drawLabel(label, device, deviceLabel(device), color);
    }
  });
  for (const point of junctionPoints(figure)) circle(parent, point, .18, ink);
  figure.notes.forEach((note, i) => {
    const group = groupFor(parent, 'note', i, interactive);
    const color = colorFor('note', i);
    for (const shape of arrowShapes(note)) drawPath(group, shape.points, color, shape.fill, widthFor('note', i));
    drawLabel(group, note, noteLabel(note), color);
  });
}

export function drawingBounds(drawing) {
  const box = drawing.getBBox();
  if (!box.width && !box.height) return { x: -8, y: -5, width: 16, height: 10 };
  return { x: box.x - .35, y: box.y - .35, width: Math.max(.7, box.width + .7), height: Math.max(.7, box.height + .7) };
}

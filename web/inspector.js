import { html, svg } from './dom.js';
import { fontStack, schematicFonts } from './fonts.js';
import { parseLatex, previewRuns } from './format.js';
import { equal, isGridCoordinate, maxLabelLength, minimumGridStep, symbolOrientation } from './model.js';
import { drawMathLabel, drawingBounds } from './render.js';
import { symbols } from './symbols.js';

const labelFormats = {
  simple: { name: 'Simple', hint: 'Use V_OUT for a subscript, V^2 for a superscript, or 100 uA for microamps.' },
  plain: { name: 'Plain text', hint: 'Displays exactly what you type. V_OUT keeps its underscore.' },
  latex: { name: 'LaTeX', hint: String.raw`Use math notation such as V_{\mathrm{OUT}} or \frac{I}{2}. Leave out the $ signs.` },
};

function propertyRows(entries) {
  const list = html('dl', undefined, 'properties');
  for (const [label, value] of entries) list.append(html('dt', label), html('dd', String(value)));
  return list;
}

function propertyField(title, control) {
  const label = html('label', title);
  label.append(control);
  return label;
}

function positionInput(axis, value) {
  const input = html('input');
  input.name = axis.toLowerCase();
  input.type = 'number';
  input.step = String(minimumGridStep);
  input.required = true;
  input.value = String(value);
  input.addEventListener('input', () => input.setCustomValidity(''));
  return input;
}

export function renderInspector(target, figure, selection, onEdit) {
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
    const [start, end] = figure.wires[index];
    target.append(propertyRows([['Object type', 'Wire segment'], ['Start', start.join(', ')], ['End', end.join(', ')]]));
    return;
  }
  const isNote = kind === 'note';
  const item = (isNote ? figure.notes : figure.devices)[index];
  const rows = isNote ? [['Object type', item.arrow ? 'Current arrow' : 'Label']] :
    [['Device type', symbols[item.kind].name], ['Number of pins', symbols[item.kind].pins.length]];
  target.append(propertyRows(rows));

  const form = html('form', undefined, 'property-form');
  const text = html('input');
  text.name = 'label';
  text.maxLength = maxLabelLength;
  text.autocomplete = 'off';
  text.value = item.text;
  const originalText = text.value;
  text.setAttribute('aria-describedby', 'label-format-hint');
  const style = html('select');
  style.name = 'format';
  style.setAttribute('aria-describedby', 'label-format-hint');
  for (const [value, { name }] of Object.entries(labelFormats)) {
    const option = html('option', name);
    option.value = value;
    style.append(option);
  }
  style.value = item.style;
  const hint = html('p', undefined, 'property-hint');
  hint.id = 'label-format-hint';
  const sample = html('div', undefined, 'label-sample');
  const preview = html('div', undefined, 'label-preview');
  preview.append(html('span', 'Preview'), sample);
  const updateSample = () => {
    hint.textContent = labelFormats[style.value].hint;
    if (style.value === 'latex' && text.value.trim()) {
      try {
        const parsed = parseLatex(text.value);
        const image = svg('svg', { role: 'img', 'aria-label': text.value });
        const drawing = svg('g', { 'font-family': fontStack(schematicFonts[figure.font]) });
        image.append(drawing);
        sample.replaceChildren(image);
        preview.hidden = false;
        drawMathLabel(drawing, parsed, { at: [0, 0], anchor: 'center' }, 'currentColor');
        const box = drawingBounds(drawing);
        image.setAttribute('viewBox', `${box.x} ${box.y} ${box.width} ${box.height}`);
        image.setAttribute('width', box.width * 17);
        image.setAttribute('height', box.height * 17);
        return;
      } catch (error) {
        hint.textContent = error.message;
      }
    }
    const runs = previewRuns(text.value, style.value);
    sample.replaceChildren(...runs.map(([value, shift]) => html(shift > 0 ? 'sub' : shift < 0 ? 'sup' : 'span', value)));
    preview.hidden = !runs.length;
  };
  style.addEventListener('change', updateSample);
  text.addEventListener('input', updateSample);
  form.append(propertyField(isNote ? 'Label' : 'Device name', text), propertyField('Format', style), hint, preview);

  const position = html('fieldset', undefined, 'property-position');
  const x = positionInput('X', item.at[0]), y = positionInput('Y', item.at[1]);
  position.append(html('legend', 'Position'), propertyField('X', x), propertyField('Y', y));
  form.append(position);
  const orientation = symbolOrientation(item.kind, item.rotation, item.flipped);
  const currentRotation = (orientation.rotation % 4 + 4) % 4;
  const rotation = html('select');
  rotation.name = 'rotation';
  for (let turn = 0; turn < 4; turn++) {
    const option = html('option', `${turn * 90}°`);
    option.value = String(turn);
    rotation.append(option);
  }
  rotation.value = String(currentRotation);
  const mirrored = html('input');
  mirrored.type = 'checkbox';
  mirrored.name = 'mirrored';
  mirrored.checked = orientation.flipped;
  if (!isNote || item.arrow) {
    const mirrorField = propertyField('Mirrored', mirrored);
    mirrorField.className = 'property-checkbox';
    form.append(propertyField('Rotation', rotation), mirrorField);
  }

  const apply = html('button', 'Apply changes', 'button');
  apply.name = 'apply';
  apply.type = 'submit';
  form.append(apply);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const invalidPosition = [x, y].find(input => !isGridCoordinate(input.valueAsNumber));
    if (invalidPosition) {
      invalidPosition.setCustomValidity('Enter a position within the supported range.');
      invalidPosition.reportValidity();
      return;
    }
    const at = [x.valueAsNumber, y.valueAsNumber];
    const turn = Number(rotation.value);
    const savedOrientation = symbolOrientation(item.kind, turn, mirrored.checked);
    const updated = { ...item, at, text: text.value === originalText ? item.text : text.value,
      style: style.value, rotation: turn === currentRotation ? item.rotation : savedOrientation.rotation,
      flipped: savedOrientation.flipped };
    const moved = !equal(updated.at, item.at) || updated.rotation !== item.rotation || updated.flipped !== item.flipped;
    if (!moved && updated.text === item.text && updated.style === item.style) return;
    const focused = document.activeElement.name;
    onEdit({ kind, index }, updated, moved);
    target.querySelector('form')?.elements.namedItem(focused)?.focus({ preventScroll: true });
  });
  target.append(form);
  updateSample();
  return updateSample;
}

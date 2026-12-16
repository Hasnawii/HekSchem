const operators = new Set([...'+−-=×÷±·<>≤≥≠≈∝→', 'log', 'ln', 'sin', 'cos', 'tan']);
const variants = new Map([
  ['text', { italic: false }], ['mathrm', { italic: false }], ['mathit', { italic: true }], ['mathbf', { bold: true }],
  ['mathsf', { family: 'sans-serif' }], ['mathtt', { family: 'monospace' }],
  ['mathcal', { alphabet: 'script' }], ['mathbb', { alphabet: 'double-struck' }],
]);
const scriptLetters = { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' };
const doubleStruckLetters = { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' };
let measurement;

function alphabetText(value, alphabet) {
  if (!alphabet) return value;
  const script = alphabet === 'script';
  const exceptions = script ? scriptLetters : doubleStruckLetters;
  return value.replace(/[A-Za-z]/g, letter => {
    const upper = letter >= 'A' && letter <= 'Z';
    const start = script ? (upper ? 0x1d49c : 0x1d4b6) : (upper ? 0x1d538 : 0x1d552);
    return exceptions[letter] ?? String.fromCodePoint(start + letter.charCodeAt(0) - (upper ? 65 : 97));
  });
}

function arrange(width, parts, strokes = []) {
  const box = { width, top: 0, bottom: 0, glyphs: [], strokes: [...strokes] };
  for (const { child, x, y } of parts) {
    box.top = Math.min(box.top, child.top + y);
    box.bottom = Math.max(box.bottom, child.bottom + y);
    for (const glyph of child.glyphs) box.glyphs.push({ ...glyph, x: glyph.x + x, y: glyph.y + y });
    for (const { points, width } of child.strokes) box.strokes.push({ points: points.map(([a, b]) => [a + x, b + y]), width });
  }
  for (const { points, width } of strokes) {
    for (const [, y] of points) {
      box.top = Math.min(box.top, y - width / 2);
      box.bottom = Math.max(box.bottom, y + width / 2);
    }
  }
  return box;
}

function glyphBox(value, size, style, family, padding = 0) {
  measurement ??= document.createElement('canvas').getContext('2d');
  value = alphabetText(value, style.alphabet);
  measurement.font = `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}100px ${style.family ?? family}`;
  const metrics = measurement.measureText(value);
  return { width: metrics.width * size / 100 + 2 * padding,
    top: -Math.max(.64, metrics.actualBoundingBoxAscent / 100) * size,
    bottom: Math.max(.12, metrics.actualBoundingBoxDescent / 100) * size,
    glyphs: [{ value, x: padding, y: 0, size, style }], strokes: [] };
}

export function layoutMath(nodes, family) {
  function command({ name, args }, size, style) {
    const variant = variants.get(name);
    if (variant) return sequence(args[0], size, { ...style, ...variant });
    const stroke = .055 * size;
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
      const factor = name === 'dfrac' ? .95 : .76;
      const upper = sequence(args[0], factor * size, style);
      const lower = sequence(args[1], factor * size, style);
      const width = Math.max(upper.width, lower.width) + .28 * size;
      const axis = -.23 * size, gap = .11 * size;
      return arrange(width, [
        { child: upper, x: (width - upper.width) / 2, y: axis - gap - upper.bottom },
        { child: lower, x: (width - lower.width) / 2, y: axis + gap - lower.top },
      ], [{ points: [[0, axis], [width, axis]], width: stroke }]);
    }

    const child = sequence(args[0], size, style);
    const top = child.top - .11 * size;
    if (name === 'sqrt') {
      const inset = .58 * size, width = inset + child.width + .08 * size;
      const points = [[.02 * size, -.1 * size], [.15 * size, -.16 * size], [.28 * size, child.bottom],
        [.51 * size, top], [width, top]];
      return arrange(width, [{ child, x: inset, y: 0 }], [{ points, width: stroke }]);
    }

    const width = Math.max(child.width, .36 * size), center = width / 2;
    const points = name === 'hat' ? [[center - .14 * size, top], [center, top - .13 * size], [center + .14 * size, top]]
      : name === 'vec' ? [[0, top], [width, top], [width - .15 * size, top - .11 * size]]
        : name === 'bar' ? [[center - .16 * size, top], [center + .16 * size, top]]
          : [[0, top], [width, top]];
    return arrange(width, [{ child, x: (width - child.width) / 2, y: 0 }], [{ points, width: stroke }]);
  }

  function sequence(nodes, size, style) {
    const parts = [];
    let advance = 0, scriptX = 0, baseTop = 0, baseBottom = 0, text = '';
    function append(child) {
      parts.push({ child, x: advance, y: 0 });
      advance += child.width;
      scriptX = advance;
      baseTop = child.top;
      baseBottom = child.bottom;
    }
    function flush() {
      if (text) append(glyphBox(text, size, style, family));
      text = '';
    }
    for (const node of nodes) {
      if (node.type === 'text' && !operators.has(node.value)) { text += node.value; continue; }
      if (node.type === 'space' && !node.width) continue;
      flush();
      if (node.type === 'text') append(glyphBox(node.value, size, style, family, .12 * size));
      else if (node.type === 'micro') append(glyphBox(`µ${node.unit}`, size, style, family));
      else if (node.type === 'space') { advance += node.width * size; scriptX = advance; }
      else if (node.type === 'command') append(command(node, size, style));
      else if (node.type === 'group') append(sequence(node.children, size, style));
      else if (node.type === 'script') {
        const child = sequence(node.children, .74 * size, style);
        const y = node.marker === '^' ? Math.min(-.42 * size, baseTop + .2 * size) : Math.max(.24 * size, baseBottom + .08 * size);
        parts.push({ child, x: scriptX, y });
        advance = Math.max(advance, scriptX + child.width);
      }
    }
    flush();
    return arrange(Math.max(0, advance), parts);
  }

  return sequence(nodes, 1.27, {});
}

import { mathFonts } from './fonts.js';

const relations = new Set('=<>≤≥≠≈∝→');
const binary = new Set('+−×÷±·');
const functions = new Set(['log', 'ln', 'sin', 'cos', 'tan']);
const variants = new Map([
  ['text', { italic: false }], ['mathrm', { italic: false }], ['mathit', { italic: true }], ['mathbf', { bold: true }],
  ...Object.entries(mathFonts).map(([name, font]) => [name, { family: font.family }]),
]);
let measurement;

function atomClass(node) {
  if (node.type !== 'text') return 'ordinary';
  const { value } = node;
  if (relations.has(value)) return 'relation';
  if (binary.has(value) || value === '-') return 'binary';
  if (functions.has(value)) return 'function';
  if (['(', '[', '{'].includes(value)) return 'open';
  if ([')', ']', '}'].includes(value)) return 'close';
  if (value === ',' || value === ';') return 'punctuation';
  return 'ordinary';
}

// TeX uses 18 math units per em and suppresses most glue in scripts.
function spaceBetween(left, right, script) {
  if (!left || left === 'open' || right === 'close' || right === 'punctuation') return 0;
  if (left === 'function' && right === 'ordinary') return 3;
  if (script) return 0;
  if (left === 'relation' || right === 'relation') return 5;
  if (left === 'binary' || right === 'binary') return 4;
  if (left === 'punctuation' || right === 'function') return 3;
  return 0;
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

function glyphBox(value, size, style, family) {
  measurement ??= document.createElement('canvas').getContext('2d');
  measurement.font = `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}100px ${style.family ?? family}`;
  const metrics = measurement.measureText(value);
  return { width: metrics.width * size / 100,
    top: -Math.max(.64, metrics.actualBoundingBoxAscent / 100) * size,
    bottom: Math.max(.12, metrics.actualBoundingBoxDescent / 100) * size,
    glyphs: [{ value, x: 0, y: 0, size, style }], strokes: [] };
}

export function layoutMath(nodes, family) {
  function command({ name, args }, size, style, script) {
    if (name === 'text') return glyphBox(args[0][0].value, size, { ...style, italic: false }, family);
    const variant = variants.get(name);
    if (variant) return sequence(args[0], size, { ...style, ...variant }, script);
    const stroke = .055 * size;
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac') {
      const factor = name === 'dfrac' ? 1 : .72;
      const upper = sequence(args[0], factor * size, style, factor < 1);
      const lower = sequence(args[1], factor * size, style, factor < 1);
      const width = Math.max(upper.width, lower.width) + .28 * size;
      const axis = -.23 * size, gap = .11 * size;
      return arrange(width, [
        { child: upper, x: (width - upper.width) / 2, y: axis - gap - upper.bottom },
        { child: lower, x: (width - lower.width) / 2, y: axis + gap - lower.top },
      ], [{ points: [[0, axis], [width, axis]], width: stroke }]);
    }

    const child = sequence(args[0], size, style, script);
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

  function sequence(nodes, size, style, script = false) {
    const parts = [];
    let advance = 0, text = '', previous;
    let base, upper, lower;
    function append(child) {
      base = { child, x: advance, y: 0 };
      parts.push(base);
      advance += child.width;
      upper = lower = null;
    }
    function flush() {
      if (!text) return;
      if (style.family === mathFonts.mathcal.family || style.family === mathFonts.mathbb.family) {
        // The two math alphabets cover letters. Keep digits and punctuation in the base font.
        for (const run of text.match(/[A-Za-z]+|[^A-Za-z]+/g)) {
          const face = /[A-Za-z]/.test(run) ? style : { ...style, family: undefined };
          append(glyphBox(run, size, face, family));
        }
      } else append(glyphBox(text, size, style, family));
      text = '';
    }
    function addScript(node) {
      const child = sequence(node.children, .72 * size, style, true);
      const x = base ? base.x + base.child.width : advance;
      const part = { child, x, y: 0 };
      if (node.marker === '^') {
        upper = part;
        upper.y = Math.min(-.42 * size, (base?.child.top ?? 0) + .26 * size);
      } else {
        lower = part;
        lower.y = Math.max(.2 * size, (base?.child.bottom ?? 0) + .04 * size);
      }
      if (upper && lower) {
        const gap = lower.y + lower.child.top - upper.y - upper.child.bottom;
        const extra = Math.max(0, .16 * size - gap);
        upper.y -= extra / 2;
        lower.y += extra / 2;
      }
      parts.push(part);
      advance = Math.max(advance, x + child.width + .04 * size);
    }

    const atoms = nodes.filter(node => node.type !== 'space' && node.type !== 'script').map(atomClass);
    let index = 0;
    for (const node of nodes) {
      if (node.type === 'space') {
        if (!node.width) continue;
        flush();
        advance += node.width * size;
        base = null;
        continue;
      }
      if (node.type === 'script') {
        flush();
        addScript(node);
        continue;
      }
      let kind = atoms[index++];
      if (kind === 'binary' && (!previous || ['open', 'binary', 'relation', 'punctuation', 'function'].includes(previous)
          || !atoms[index] || ['close', 'relation', 'punctuation'].includes(atoms[index]))) kind = 'ordinary';
      const gap = spaceBetween(previous, kind, script);
      previous = kind;
      if (gap) {
        flush();
        advance += gap * size / 18;
      }
      if (node.type === 'text') {
        text += node.value === '-' && node.tex === '-' ? '−' : node.value;
        continue;
      }
      flush();
      if (node.type === 'micro') append(glyphBox(`µ${node.unit}`, size, style, family));
      if (node.type === 'command') append(command(node, size, style, script));
      if (node.type === 'group') append(sequence(node.children, size, style, script));
    }
    flush();
    return arrange(Math.max(0, advance), parts);
  }

  return sequence(nodes, 1.27, {});
}

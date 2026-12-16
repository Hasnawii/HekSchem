import { arrowShapes, deviceLabel, junctionPoints, noteLabel, transform } from './model.js?v=8';
import { railLabel, railSymbolShapes, supplyRails } from './rails.js?v=8';
import { symbols } from './symbols.js?v=8';
import { fontKey, schematicFonts } from './fonts.js?v=7';

const mathSymbols = Object.fromEntries('alpha beta gamma delta Delta epsilon theta lambda mu pi rho sigma tau phi omega Omega pm times cdot rightarrow'
  .split(' ').map((name, i) => [name, [...'αβγδΔεθλμπρστφωΩ±×·→'][i]]));
const latexSymbols = { ...mathSymbols, varepsilon: 'ϵ', varphi: 'ϕ', vartheta: 'ϑ', partial: '∂', nabla: '∇', infty: '∞',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', propto: '∝', div: '÷', prime: '′',
  sum: '∑', int: '∫', log: 'log', ln: 'ln', sin: 'sin', cos: 'cos', tan: 'tan' };
const escapeText = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '&': '\\&', '%': '\\%',
  '$': '\\$', '#': '\\#', '_': '\\_', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}',
  'µ': '\\ensuremath{\\mu}', 'μ': '\\ensuremath{\\mu}', 'Ω': '\\ensuremath{\\Omega}' };
const greek = Object.fromEntries(Object.entries(mathSymbols).map(([name, value]) => [value, `\\${name}{}`]));
const units = '(Hz|[ACFHSVWmgsΩ])(?![A-Za-z])';
const compact = new RegExp(`\\\\mu${units}`, 'g');
const asciiMicro = new RegExp(`(?<=\\d)\\s*(?:u|[µμ]|\\\\mu\\s*)${units}`, 'g');

function normalizeSimple(text) {
  return text.replace(asciiMicro, '\u202fµ$1').replace(compact, 'µ$1');
}

function micro(unit, alphabet = 'mathrm') {
  if (unit === 'Ω') return '\\mu\\Omega{}';
  return unit ? `\\mu\\${alphabet}{${unit}}` : '\\mu{}';
}

function splitScripts(text, pattern) {
  const runs = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > end) runs.push([text.slice(end, match.index), 0]);
    const script = match[2] ?? match[3];
    if (script) runs.push([script, match[1] === '_' ? 1 : -1]);
    end = match.index + match[0].length;
  }
  if (end < text.length) runs.push([text.slice(end), 0]);
  return runs;
}

const simpleScripts = /([_^])(?:\{([^{}]+)\}|([\p{L}\p{N}]+))/gu;
const mathGroups = new Map([
  ['frac', 2], ['dfrac', 2], ['tfrac', 2], ['sqrt', 1], ['mathrm', 1], ['mathit', 1], ['mathbf', 1], ['mathsf', 1],
  ['mathtt', 1], ['mathcal', 1], ['mathbb', 1], ['overline', 1], ['hat', 1], ['bar', 1], ['vec', 1],
]);
const mathSpaces = new Map([[' ', .32], [',', .17], [';', .28], [':', .22], ['!', -.17]]);
const mathEscapes = new Set(['{', '}', '%', '$', '#', '_', '&']);
const mathLiteral = /^[A-Za-z0-9+\-*/=<>.,:;!?()\[\]|]$/;
const microCommand = new RegExp(`^mu${units}$`);
const whitespace = token => /^\s+$/.test(token ?? '');

const labelText = (value, tex = value) => ({ type: 'text', value, tex });

export function parseLatex(text) {
  // Only known commands and balanced groups can reach either renderer.
  const tokens = text.match(/\\(?:[A-Za-z]+|[^\r\n])|\s+|./gu) ?? [];
  let next = 0;
  let depth = 0;

  function skipSpaces() {
    while (whitespace(tokens[next])) next++;
  }

  function group(read = expression) {
    skipSpaces();
    if (tokens[next++] !== '{') throw new Error('Use braces around the argument of a LaTeX command.');
    if (++depth > 32) throw new Error('LaTeX labels support up to 32 nested groups.');
    const contents = read();
    if (tokens[next++] !== '}') throw new Error('Balance the braces in the LaTeX label.');
    depth--;
    return contents;
  }

  function textArgument() {
    let value = '', tex = '';
    while (next < tokens.length && tokens[next] !== '}') {
      const token = tokens[next++];
      if (whitespace(token)) { value += ' '; tex += ' '; }
      else if (token.startsWith('\\') && mathEscapes.has(token.slice(1))) {
        value += token.slice(1);
        tex += token;
      } else if (token.startsWith('\\') && mathSpaces.has(token.slice(1))) {
        if (token !== '\\!') value += ' ';
        tex += token;
      }
      else if (/^[\p{L}\p{N}\p{P}\p{S}]$/u.test(token) && token !== '\\' && token !== '{') {
        value += token;
        tex += escapeText[token] ?? token;
      } else throw new Error('Use literal text inside \\text{…}.');
    }
    return [labelText(value, tex)];
  }

  function atom() {
    const token = tokens[next];
    if (token === '{') return { type: 'group', children: group() };
    if (token === undefined || token === '}' || token === '_' || token === '^') {
      throw new Error('Add a value after the subscript or superscript marker.');
    }
    next++;
    if (mathLiteral.test(token)) return labelText(token);
    if (token === 'µ') return { type: 'micro', unit: '' };
    if (Object.hasOwn(greek, token)) return labelText(token, greek[token]);
    if (!token.startsWith('\\') || token.length === 1) {
      throw new Error('Use supported math symbols or put literal text in \\text{…}.');
    }
    const name = token.slice(1);
    const compactUnit = microCommand.exec(name);
    if (compactUnit) return { type: 'micro', unit: compactUnit[1] };
    if (Object.hasOwn(latexSymbols, name)) return labelText(latexSymbols[name], token);
    if (mathEscapes.has(name)) return labelText(name, token);
    if (mathSpaces.has(name)) return { type: 'space', width: mathSpaces.get(name), tex: token };
    if (name === 'text') return { type: 'command', name, args: [group(textArgument)] };
    const count = mathGroups.get(name);
    if (!count) throw new Error(`The LaTeX command ${token.slice(0, 32)} is unsupported.`);
    return { type: 'command', name, args: Array.from({ length: count }, () => group()) };
  }

  function expression() {
    const scripts = new Set();
    const result = [];
    while (next < tokens.length && tokens[next] !== '}') {
      const token = tokens[next];
      if (whitespace(token)) {
        next++;
        result.push({ type: 'space', width: 0, tex: ' ' });
      } else if (token === '_' || token === '^') {
        if (scripts.has(token)) throw new Error('Use one subscript and one superscript per math symbol.');
        scripts.add(token);
        next++;
        skipSpaces();
        result.push({ type: 'script', marker: token, children: tokens[next] === '{' ? group() : [atom()] });
      } else {
        scripts.clear();
        result.push(atom());
      }
    }
    return result;
  }

  const result = expression();
  if (next !== tokens.length) throw new Error('Balance the braces in the LaTeX label.');
  return result;
}

function mathTex(nodes, alphabet) {
  const group = children => `{${mathTex(children, alphabet)}}`;
  return nodes.map(node => {
    if (node.type === 'micro') return micro(node.unit, alphabet);
    if (node.type === 'group') return group(node.children);
    if (node.type === 'script') return node.marker + group(node.children);
    if (node.type === 'command') return `\\${node.name}` + node.args.map(group).join('');
    return node.tex;
  }).join('');
}

export function previewRuns(text, style) {
  if (style === 'simple') return splitScripts(normalizeSimple(text).replace(/\s*=\s*/g, ' = '), simpleScripts);
  return text ? [[text, 0]] : [];
}

export function labelTex(text, style, font) {
  if (style === 'plain') return [...text].map(c => escapeText[c] ?? c).join('');
  const { mathAlphabet } = schematicFonts[fontKey(font)];
  const upright = mathAlphabet || 'mathrm';
  const math = source => `\\(${mathAlphabet ? `\\${mathAlphabet}{${source}}` : source}\\)`;
  if (style === 'latex') return math(mathTex(parseLatex(text), upright));
  const seen = new Set();
  const parts = splitScripts(normalizeSimple(text).replace(/\s*=\s*/g, '='), simpleScripts).map(([value, shift]) => {
    const tokens = value.match(/[µμ](?:[A-Za-z]+|Ω)?|[A-Za-z]+|\s+|./g) ?? [];
    const output = tokens.map(token => {
      if (/^\s+$/.test(token)) return token.includes('\u202f') ? '\\,' : '\\ ';
      if (/^[µμ]/.test(token)) return micro(token.slice(1), upright);
      if (/^[A-Za-z]+$/.test(token) && (shift || token.length > 1)) return `\\${upright}{${token}}`;
      return [...token].map(c => greek[c] ?? escapeText[c] ?? c).join('');
    }).join('');
    if (!shift) {
      seen.clear();
      return output;
    }
    const duplicate = seen.has(shift);
    if (duplicate) seen.clear();
    seen.add(shift);
    return `${duplicate ? '{}' : ''}${shift === 1 ? '_' : '^'}{${output}}`;
  });
  return math(parts.join(''));
}

export function exportTex(figure) {
  const coord = ([x, y]) => `(${x.toFixed(4)},${(-y || 0).toFixed(4)})`;
  const path = ({ points, fill }) => `  \\${fill ? 'fill' : 'draw'} ${points.map(coord).join(' -- ')}${fill ? ' -- cycle' : ''};`;
  const anchors = { s: 'south', se: 'south east', sw: 'south west', e: 'east', w: 'west', n: 'north', center: 'center' };
  const { texFamily, texPackages = [] } = schematicFonts[fontKey(figure.font)];
  const label = ({ at, anchor }, items) => {
    const parts = items.map(({ text, style }) => {
      try {
        return labelTex(text, style, figure.font);
      } catch (error) {
        const excerpt = text.length > 40 ? `${text.slice(0, 40)}…` : text;
        throw new Error(`Check the label “${excerpt}”. ${error.message} Edit it or choose Plain text.`);
      }
    });
    return `  \\node[anchor=${anchors[anchor]},inner sep=0pt] at ${coord(at)} {${parts.join(' / ')}};`;
  };
  const lines = [String.raw`\documentclass[10pt,border=2pt]{standalone}`, String.raw`\usepackage{circuitikz}`,
    String.raw`\usepackage{amsmath,amssymb}`, ...texPackages.map(name => `\\usepackage{${name}}`),
    String.raw`\begin{document}`, String.raw`\begin{circuitikz}[x=2.5mm,y=2.5mm,line width=0.55pt,line cap=round,line join=round]`,
    (texFamily ? '\\' + texFamily : '') + String.raw`\fontsize{9}{11}\selectfont`, '  % Explicit wire segments'];
  const preambleLength = lines.length;
  for (const points of figure.wires) lines.push(path({ points }));
  const rails = supplyRails(figure);
  figure.devices.forEach((device, index) => {
    const rail = rails.get(index);
    lines.push(`  % ${device.kind}`);
    if (device.kind === 'port') lines.push(`  \\draw[fill=white] ${coord(device.at)} circle[radius=0.38mm];`);
    const shapes = rail ? railSymbolShapes(device, rail) : symbols[device.kind].shapes;
    for (const shape of shapes) lines.push(path({ ...shape, points: shape.points.map(p => transform(device, p)) }));
    if (rail?.labelIndex === index) lines.push(label(railLabel(rail, device.label_shift), rail.labels));
    else if (!rail && device.text) lines.push(label(deviceLabel(device), [device]));
  });
  for (const p of junctionPoints(figure)) lines.push(`  \\fill ${coord(p)} circle[radius=0.45mm];`);
  for (const note of figure.notes) {
    for (const shape of arrowShapes(note)) lines.push(path(shape));
    if (note.text) lines.push(label(noteLabel(note), [note]));
  }
  if (lines.length === preambleLength) lines.push(String.raw`  \path (0,0) rectangle (1,1);`);
  return lines.concat([String.raw`\end{circuitikz}`, String.raw`\end{document}`, '']).join('\n');
}

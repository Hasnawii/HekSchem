import { arrowShapes, deviceLabel, junctionPoints, noteLabel, transform } from './model.js?v=8';
import { railLabel, railSymbolShapes, supplyRails } from './rails.js?v=8';
import { symbols } from './symbols.js?v=8';
import { fontKey, schematicFonts } from './fonts.js?v=7';

const mathSymbols = Object.fromEntries('alpha beta gamma delta Delta epsilon theta lambda mu pi rho sigma tau phi omega Omega pm times cdot rightarrow'
  .split(' ').map((name, i) => [name, [...'αβγδΔεθλμπρστφωΩ±×·→'][i]]));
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

function normalizeLatex(text, alphabet) {
  return text.replace(compact, (_, unit) => micro(unit, alphabet)).replace(/[µμ]/g, () => '\\mu{}');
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
const mathAtoms = new Set([...Object.keys(mathSymbols), 'varepsilon', 'varphi', 'vartheta', 'partial', 'nabla', 'infty',
  'le', 'leq', 'ge', 'geq', 'ne', 'neq', 'approx', 'propto', 'div', 'prime', 'sum', 'int', 'log', 'ln', 'sin', 'cos', 'tan']);
const mathGroups = new Map([
  ['frac', 2], ['dfrac', 2], ['tfrac', 2], ['sqrt', 1], ['mathrm', 1], ['mathit', 1], ['mathbf', 1], ['mathsf', 1],
  ['mathtt', 1], ['mathcal', 1], ['mathbb', 1], ['overline', 1], ['hat', 1], ['bar', 1], ['vec', 1],
]);
const mathEscapes = new Set([' ', ',', ';', ':', '!', '{', '}', '%', '$', '#', '_', '&']);
const mathLiteral = /^[A-Za-z0-9+\-*/=<>.,:;!?()\[\]|]$/;
const microCommand = new RegExp(`^mu${units}$`);
const whitespace = token => /^\s+$/.test(token ?? '');

function latexMath(text, alphabet) {
  // Rebuild the fragment from a restricted math grammar before adding it to a TikZ node.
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
    return `{${contents}}`;
  }

  function textArgument() {
    let result = '';
    while (next < tokens.length && tokens[next] !== '}') {
      const token = tokens[next++];
      if (whitespace(token)) result += ' ';
      else if (token.startsWith('\\') && mathEscapes.has(token.slice(1))) result += token;
      else if (/^[\p{L}\p{N}\p{P}\p{S}]$/u.test(token) && token !== '\\' && token !== '{') {
        result += escapeText[token] ?? token;
      } else throw new Error('Use literal text inside \\text{…}.');
    }
    return result;
  }

  function atom() {
    const token = tokens[next];
    if (token === '{') return group();
    if (token === undefined || token === '}' || token === '_' || token === '^') {
      throw new Error('Add a value after the subscript or superscript marker.');
    }
    next++;
    if (mathLiteral.test(token)) return token;
    if (token === 'µ') return micro();
    if (Object.hasOwn(greek, token)) return greek[token];
    if (!token.startsWith('\\') || token.length === 1) {
      throw new Error('Use supported math symbols or put literal text in \\text{…}.');
    }
    const name = token.slice(1);
    const compactUnit = microCommand.exec(name);
    if (compactUnit) return micro(compactUnit[1], alphabet);
    if (mathAtoms.has(name) || mathEscapes.has(name)) return token;
    if (name === 'text') return token + group(textArgument);
    const args = mathGroups.get(name);
    if (!args) throw new Error(`The LaTeX command ${token.slice(0, 32)} is unsupported.`);
    let result = token;
    for (let i = 0; i < args; i++) result += group();
    return result;
  }

  function expression() {
    const scripts = new Set();
    let result = '';
    while (next < tokens.length && tokens[next] !== '}') {
      const token = tokens[next];
      if (whitespace(token)) {
        next++;
        result += ' ';
      } else if (token === '_' || token === '^') {
        if (scripts.has(token)) throw new Error('Use one subscript and one superscript per math symbol.');
        scripts.add(token);
        next++;
        skipSpaces();
        result += token + (tokens[next] === '{' ? group() : `{${atom()}}`);
      } else {
        scripts.clear();
        result += atom();
      }
    }
    return result;
  }

  const result = expression();
  if (next !== tokens.length) throw new Error('Balance the braces in the LaTeX label.');
  return result;
}

export function previewRuns(text, style) {
  if (style === 'plain') return text ? [[text, 0]] : [];
  if (style === 'simple') return splitScripts(normalizeSimple(text).replace(/\s*=\s*/g, ' = '), simpleScripts);
  const normalized = normalizeLatex(text).replace(/\\([A-Za-z]+)/g, (all, name) => mathSymbols[name] ?? all)
    .replace(/\\(?:mathrm|text|mathit|mathbf)\{([^{}]*)\}/g, '$1').replace(/\\[,;: ]/g, ' ')
    .replace(/\s*=\s*/g, ' = ');
  return splitScripts(normalized, /([_^])(?:\{([^{}]*)\}|([^{}]))/g)
    .map(([value, shift]) => [value.replace(/[{}]/g, ''), shift]);
}

export function labelTex(text, style, font) {
  if (style === 'plain') return [...text].map(c => escapeText[c] ?? c).join('');
  const { mathAlphabet } = schematicFonts[fontKey(font)];
  const upright = mathAlphabet || 'mathrm';
  const math = source => `\\(${mathAlphabet ? `\\${mathAlphabet}{${source}}` : source}\\)`;
  if (style === 'latex') return math(latexMath(text, upright));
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

import { fontKey, schematicFonts } from './fonts.js';
import { labelTex } from './format.js';
import { arrowShapes, deviceLabel, junctionPoints, noteLabel, transform } from './model.js';
import { railLabel, railSymbolShapes, supplyRails } from './rails.js';
import { symbols } from './symbols.js';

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

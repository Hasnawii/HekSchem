import { svg } from './dom.js';
import { drawingFonts, embeddedFontStyle, mathFonts, schematicFonts } from './fonts.js';
import { exportTex } from './tex.js';
import { drawingBounds, millimetresPerGridStep, renderFigure } from './render.js';

const svgBlob = image => new Blob([new XMLSerializer().serializeToString(image)], {
  type: 'image/svg+xml;charset=utf-8',
});

async function makeSvg(drawing, font) {
  const output = svg('svg', { 'aria-hidden': 'true' });
  output.append(drawing);
  const fonts = await drawingFonts(drawing, font);

  output.style.cssText = 'position:absolute;left:-10000px;width:1px;height:1px';
  document.body.append(output);
  let box;
  try {
    box = drawingBounds(drawing);
  } finally {
    output.remove();
  }

  output.removeAttribute('aria-hidden');
  output.removeAttribute('style');
  output.setAttribute('viewBox', `${box.x} ${box.y} ${box.width} ${box.height}`);
  output.setAttribute('width', `${box.width * millimetresPerGridStep}mm`);
  output.setAttribute('height', `${box.height * millimetresPerGridStep}mm`);
  output.prepend(svg('rect', { ...box, fill: 'white' }));
  if (fonts.length) {
    const style = svg('style');
    style.textContent = fonts.map(({ font, data }) => embeddedFontStyle(font, data)).join('\n');
    output.prepend(style);
  }
  return { output, box };
}

async function makePng(output, { width, height }) {
  const pixelsPerGridStep = 600 * millimetresPerGridStep / 25.4;
  const density = Math.min(pixelsPerGridStep, 4096 / Math.max(width, height));
  const raster = document.createElement('canvas');
  raster.width = Math.max(1, Math.ceil(width * density));
  raster.height = Math.max(1, Math.ceil(height * density));
  output.setAttribute('width', raster.width);
  output.setAttribute('height', raster.height);

  const url = URL.createObjectURL(svgBlob(output));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    raster.getContext('2d').drawImage(image, 0, 0, raster.width, raster.height);
    const png = await new Promise(resolve => raster.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('The browser could not create a PNG.');
    return png;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportFigure(figure, kind, filename) {
  if (kind === 'tex') return new Blob([exportTex(figure)], { type: 'text/plain' });
  if (!['pdf', 'svg', 'svgz', 'png'].includes(kind)) throw new Error('Unknown export format.');

  const font = schematicFonts[figure.font];
  const math = [...figure.devices, ...figure.notes].filter(item => item.style === 'latex' && item.text);
  if (math.length) {
    const used = new Set([font]);
    for (const [command, face] of Object.entries(mathFonts)) {
      if (math.some(item => item.text.includes('\\' + command))) used.add(face);
    }
    await Promise.all([...used].map(face => document.fonts.load(`16px "${face.family}"`)));
  }
  const drawing = svg('g');
  renderFigure(drawing, figure, { print: true });
  if (kind === 'pdf') {
    const { exportPdf } = await import('./pdf.js');
    return exportPdf(drawing, filename, font);
  }

  const { output, box } = await makeSvg(drawing, font);
  if (kind === 'png') return makePng(output, box);
  const svgFile = svgBlob(output);
  if (kind === 'svg') return svgFile;
  const compressed = svgFile.stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(compressed, { headers: { 'Content-Type': 'application/gzip' } }).blob();
}

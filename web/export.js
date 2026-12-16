import { svg } from './dom.js';
import { embeddedFontStyle, encodedFont, schematicFonts } from './fonts.js?v=7';
import { exportTex } from './format.js?v=10';
import { drawingBounds, millimetresPerGridStep, renderFigure } from './render.js?v=10';

const svgBlob = image => new Blob([new XMLSerializer().serializeToString(image)], {
  type: 'image/svg+xml;charset=utf-8',
});

async function makeSvg(drawing, font) {
  const output = svg('svg', { 'aria-hidden': 'true' });
  output.append(drawing);
  const data = drawing.querySelector('text') ? await encodedFont(font) : null;
  if (data) await document.fonts.load(`16px "${font.family}"`);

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
  if (data) {
    const style = svg('style');
    style.textContent = embeddedFontStyle(font, data);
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
  if (!['pdf', 'svg', 'png'].includes(kind)) throw new Error('Unknown export format.');

  const font = schematicFonts[figure.font];
  if ([...figure.devices, ...figure.notes].some(item => item.style === 'latex' && item.text)) {
    await document.fonts.load(`16px "${font.family}"`);
  }
  const drawing = svg('g');
  renderFigure(drawing, figure, { print: true });
  if (kind === 'pdf') {
    const { exportPdf } = await import('./pdf.js?v=10');
    return exportPdf(drawing, filename, font);
  }

  const { output, box } = await makeSvg(drawing, font);
  return kind === 'svg' ? svgBlob(output) : makePng(output, box);
}

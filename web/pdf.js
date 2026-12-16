import { svg } from './dom.js';
import { drawingFonts, embeddedFontStyle, spanFont } from './fonts.js';
import { drawingBounds, millimetresPerGridStep } from './render.js';

const pointsPerMillimetre = 72 / 25.4;

function paperSize(drawing) {
  const box = drawingBounds(drawing);
  const scale = Math.min(millimetresPerGridStep, 5000 / Math.max(box.width, box.height));
  return { box, scale, width: box.width * scale, height: box.height * scale };
}

function addFont(pdf, font, data) {
  pdf.addFileToVFS(font.file, data);
  pdf.addFont(font.file, font.family, 'normal');
  pdf.setFont(font.family);
}

function paintShape(pdf, shape, offset, scale) {
  const fill = shape.getAttribute('fill');
  const filled = fill !== 'none';
  const stroked = shape.getAttribute('stroke') !== 'none';
  if (filled) pdf.setFillColor(fill === 'white' ? 255 : 34);
  if (stroked) pdf.setLineWidth(Number(shape.getAttribute('stroke-width')) * scale);

  if (shape.localName === 'circle') {
    const [x, y] = offset(Number(shape.getAttribute('cx')), Number(shape.getAttribute('cy')));
    const radius = Number(shape.getAttribute('r')) * scale;
    pdf.circle(x, y, radius, filled && stroked ? 'FD' : filled ? 'F' : 'S');
    return;
  }
  const path = shape.getAttribute('points').split(' ').map((pair, index) => ({
    op: index ? 'l' : 'm', c: offset(...pair.split(',').map(Number)),
  }));
  if (shape.localName === 'polygon') path.push({ op: 'h' });
  pdf.path(path);
  if (filled) pdf.fill();
  else pdf.stroke();
}

function paintLabel(pdf, label, offset, scale, font) {
  for (const span of label.children) {
    const value = span.textContent.replace(/[\r\n]/g, ' ');
    if (!value || !span.getNumberOfChars()) continue;
    const { x, y } = span.getStartPositionOfChar(0);
    const size = Number(span.getAttribute('font-size')) * scale;
    pdf.setFont(spanFont(span, font).family);
    pdf.setFontSize(size * pointsPerMillimetre);
    const width = pdf.getTextWidth(value);
    const horizontalScale = width ? span.getComputedTextLength() * scale / width : 1;
    const bold = span.getAttribute('font-weight') === 'bold';
    const italic = span.getAttribute('font-style') === 'italic';
    const options = { horizontalScale, renderingMode: bold ? 'fillThenStroke' : 'fill' };
    if (bold) pdf.setLineWidth(size * .035);
    // Match browser-synthesized italics with a shear about the text baseline.
    if (italic) {
      pdf.advancedAPI(() => {
        pdf.setCurrentTransformationMatrix(new pdf.Matrix(1, 0, -.21, 1, ...offset(x, y)));
        pdf.text(value, 0, 0, options);
      });
    } else pdf.text(value, ...offset(x, y), options);
  }
}

async function printPdf(drawing, filename, fonts) {
  const { box, width, height } = paperSize(drawing);
  const sheet = svg('svg', { viewBox: [box.x, box.y, box.width, box.height].join(' '),
    width: `${width}mm`, height: `${height}mm` });
  sheet.append(drawing.cloneNode(true));

  const frame = document.createElement('iframe');
  frame.title = 'PDF print preview';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:absolute;width:0;height:0;border:0';
  document.body.append(frame);
  const page = frame.contentDocument;
  const css = page.createElement('style');
  css.textContent = `${fonts.map(({ font, data }) => embeddedFontStyle(font, data)).join('\n')}
    @page { size: ${width}mm ${height}mm; margin: 0; }
    body { margin: 0; background: white; } svg { display: block; }`;
  page.title = filename.replace(/\.pdf$/i, '');
  page.head.append(css);
  page.body.append(sheet);
  await page.fonts.ready;
  frame.contentWindow.addEventListener('afterprint', () => frame.remove(), { once: true });
  frame.contentWindow.print();
}

export async function exportPdf(drawing, filename, font) {
  const [fonts] = await Promise.all([
    drawingFonts(drawing, font),
    import('./vendor/jspdf.umd.min.js'),
  ]);
  const surface = svg('svg', { 'aria-hidden': 'true' });
  surface.style.cssText = 'position:absolute;left:-10000px;width:1px;height:1px';
  surface.append(drawing);
  document.body.append(surface);

  try {
    const { box, scale, width, height } = paperSize(drawing);
    const { jsPDF } = globalThis.jspdf;
    const pdf = new jsPDF({ unit: 'mm', format: [width, height], orientation: width > height ? 'landscape' : 'portrait',
      compress: true, putOnlyUsedFonts: true });
    for (const { font: face, data } of fonts) addFont(pdf, face, data);
    for (const span of drawing.querySelectorAll('tspan')) {
      pdf.setFont(spanFont(span, font).family);
      const glyphs = pdf.getFont().metadata;
      if ([...span.textContent].some(character => !/\s/.test(character) &&
          (character.length > 1 || !glyphs.characterToGlyph(character.codePointAt(0))))) {
        await printPdf(drawing, filename, fonts);
        return null;
      }
    }

    const offset = (x, y) => [(x - box.x) * scale, (y - box.y) * scale];
    pdf.setDocumentProperties({ title: filename.replace(/\.pdf$/i, '') });
    pdf.setLineCap('round');
    pdf.setLineJoin('round');
    pdf.setDrawColor(34);
    pdf.setTextColor(34);
    pdf.setFillColor(255);
    pdf.rect(0, 0, width, height, 'F');
    for (const shape of drawing.querySelectorAll('polyline, polygon, circle, text')) {
      if (shape.localName === 'text') paintLabel(pdf, shape, offset, scale, font);
      else paintShape(pdf, shape, offset, scale);
    }
    return pdf.output('blob');
  } finally {
    surface.remove();
  }
}

export const defaultFont = 'serif';

export const schematicFonts = {
  serif: { family: 'DejaVu Serif', file: 'DejaVuSerif.ttf', fallback: 'Cambria, Georgia, serif',
    texFamily: '', mathAlphabet: '' },
  sans: { family: 'DejaVu Sans', file: 'DejaVuSans.ttf', fallback: 'Arial, sans-serif',
    texFamily: 'sffamily', mathAlphabet: 'mathsf' },
  mono: { family: 'DejaVu Sans Mono', file: 'DejaVuSansMono.ttf', fallback: 'monospace',
    texFamily: 'ttfamily', mathAlphabet: 'mathtt' },
  'liberation-serif': { family: 'Liberation Serif', file: 'LiberationSerif-Regular.ttf',
    fallback: '"Times New Roman", serif', texFamily: '', mathAlphabet: '', texPackages: ['newtxtext', 'newtxmath'] },
  'liberation-sans': { family: 'Liberation Sans', file: 'LiberationSans-Regular.ttf',
    fallback: 'Arial, sans-serif', texFamily: 'sffamily', mathAlphabet: 'mathsf', texPackages: ['helvet'] },
};

export const fontKey = key => typeof key === 'string' && Object.hasOwn(schematicFonts, key) ? key : defaultFont;
export const fontStack = font => `"${font.family}", ${font.fallback}`;

export const mathFonts = {
  mathsf: schematicFonts.sans,
  mathtt: schematicFonts.mono,
  mathcal: { family: 'SchemHek Script', file: 'SchemHekScript.ttf' },
  mathbb: { family: 'SchemHek Double', file: 'SchemHekDouble.ttf' },
};

export function spanFont(span, base) {
  const family = span.getAttribute('font-family');
  return Object.values(mathFonts).find(font => font.family === family) ?? base;
}

export async function drawingFonts(drawing, base) {
  const fonts = new Set([...drawing.querySelectorAll('tspan')].map(span => spanFont(span, base)));
  return Promise.all([...fonts].map(async font => {
    const [data] = await Promise.all([encodedFont(font), document.fonts.load(`16px "${font.family}"`)]);
    return { font, data };
  }));
}

export async function encodedFont(font) {
  const response = await fetch(new URL(`./vendor/${font.file}`, import.meta.url));
  if (!response.ok) throw new Error('Could not load the schematic font.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = '';
  for (let start = 0; start < bytes.length; start += 8192) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
  }
  return btoa(binary);
}

export const embeddedFontStyle = (font, data) =>
  `@font-face { font-family: "${font.family}"; src: url(data:font/ttf;base64,${data}) format("truetype"); }`;

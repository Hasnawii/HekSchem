export const defaultFont = 'serif';

export const schematicFonts = {
  serif: { name: 'Serif', family: 'DejaVu Serif', file: 'DejaVuSerif.ttf', fallback: 'Cambria, Georgia, serif',
    texFamily: '', mathAlphabet: '' },
  sans: { name: 'Sans serif', family: 'DejaVu Sans', file: 'DejaVuSans.ttf', fallback: 'Arial, sans-serif',
    texFamily: 'sffamily', mathAlphabet: 'mathsf' },
  mono: { name: 'Monospace', family: 'DejaVu Sans Mono', file: 'DejaVuSansMono.ttf', fallback: 'monospace',
    texFamily: 'ttfamily', mathAlphabet: 'mathtt' },
};

export const fontKey = key => typeof key === 'string' && Object.hasOwn(schematicFonts, key) ? key : defaultFont;
export const fontStack = font => `"${font.family}", ${font.fallback}`;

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

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { schematicFonts } from '../../web/fonts.js';
import { addDevice, addWire, emptyFigure, newDevice } from '../../web/model.js';
import { exportTex } from '../../web/tex.js';

const directory = await mkdtemp(join(tmpdir(), 'schemhek-tex-'));
const useTectonic = process.argv.includes('--tectonic');
const note = (at, text, style) => ({ at, text, style, arrow: false, rotation: 0, flipped: false });

function sampleFigure(font) {
  const figure = emptyFigure(font);
  addDevice(figure, newDevice(figure, 'resistor', [0, 0]));
  addDevice(figure, newDevice(figure, 'capacitor', [6, 0]));
  addWire(figure, [[2, 0], [4, 0]]);
  figure.notes.push(note([3, 2], 'I_BIAS = 100 uA', 'simple'));
  figure.notes.push(note([3, 5], String.raw`\frac{I}{2}\leq\sqrt{V}+\hat{v}+\mathbb{R}`, 'latex'));
  figure.notes.push(note([3, 8], String.raw`V_{\mathrm{OUT}}^2+\text{gain 50%}`, 'latex'));
  figure.notes.push(note([3, 11], String.raw`\mathit{V}+\mathbf{B}+\mathsf{S}+\mathtt{T}+\mathcal{L}+\mathbb{R}`, 'latex'));

  addDevice(figure, { ...newDevice(figure, 'supply', [0, -4]), text: 'V_DD' });
  addDevice(figure, { ...newDevice(figure, 'supply', [6, -4]), text: 'V_BIAS', style: 'plain' });
  addWire(figure, [[0, -4.75], [6, -4.75]]);
  return figure;
}

try {
  for (const name of Object.keys(schematicFonts)) {
    const source = `${name}.tex`;
    await writeFile(join(directory, source), exportTex(sampleFigure(name)));
    const args = useTectonic ? ['--untrusted', '--keep-logs', source]
      : ['-no-shell-escape', '-halt-on-error', '-interaction=nonstopmode', source];
    const compilation = spawnSync(useTectonic ? 'tectonic' : 'pdflatex', args, {
      cwd: directory, encoding: 'utf8', timeout: 90000,
    });
    if (compilation.error) throw compilation.error;
    assert.equal(compilation.status, 0, `${source} failed to compile.\n${compilation.stdout.slice(-2500)}\n${compilation.stderr}`);
    const pdf = await readFile(join(directory, `${name}.pdf`));
    assert(pdf.subarray(0, 5).equals(Buffer.from('%PDF-')) && pdf.length > 1000, `${source} must produce a PDF`);
    const log = await readFile(join(directory, `${name}.log`), 'utf8');
    assert.doesNotMatch(log, /Missing character:/);
    process.stdout.write(`Compiled ${source}\n`);
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}

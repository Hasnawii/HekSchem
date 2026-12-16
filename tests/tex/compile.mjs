import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportTex } from '../../web/format.js';
import { addDevice, addWire, emptyFigure, newDevice } from '../../web/model.js';

const directory = await mkdtemp(join(tmpdir(), 'schemhek-tex-'));
const useTectonic = process.argv.includes('--tectonic');
const note = (at, text, style) => ({ at, text, style, arrow: false, rotation: 0, flipped: false });

try {
  const math = emptyFigure();
  math.notes.push(note([0, 0], String.raw`\frac{I}{2}\leq\sqrt{V}+\hat{v}+\mathbb{R}`, 'latex'));
  math.notes.push(note([0, 3], String.raw`V_{\mathrm{OUT}}^2+\text{gain 50%}`, 'latex'));

  const circuit = emptyFigure('sans');
  addDevice(circuit, newDevice(circuit, 'resistor', [0, 0]));
  addDevice(circuit, newDevice(circuit, 'capacitor', [6, 0]));
  addWire(circuit, [[2, 0], [4, 0]]);
  circuit.notes.push(note([3, 2], 'I_BIAS = 100 uA', 'simple'));

  const rail = emptyFigure('liberation-sans');
  addDevice(rail, { ...newDevice(rail, 'supply', [0, 0]), text: 'V_DD' });
  addDevice(rail, { ...newDevice(rail, 'supply', [6, 0]), text: 'V_BIAS', style: 'plain' });
  addWire(rail, [[0, -.75], [6, -.75]]);

  for (const [name, figure] of [['math', math], ['circuit', circuit], ['supply-rail', rail]]) {
    const source = `${name}.tex`;
    await writeFile(join(directory, source), exportTex(figure));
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

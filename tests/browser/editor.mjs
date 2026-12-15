import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, relative, resolve } from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { emptyFigure, newDevice } from '../../web/model.js';

const root = fileURLToPath(new URL('../../web/', import.meta.url));
const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.ttf': 'font/ttf',
};
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  const file = resolve(root, pathname === '/' ? 'index.html' : `.${pathname}`);
  try {
    const type = contentTypes[extname(file)];
    if (!type || relative(root, file).startsWith('..')) throw new Error('Unknown test asset');
    const bytes = await readFile(file);
    response.writeHead(200, { 'Content-Type': type }).end(bytes);
  } catch {
    response.writeHead(404).end();
  }
});

let browser;
let page;
let errors;

before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
});
beforeEach(async () => {
  page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(5000);
  errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
});
afterEach(async () => {
  await page?.close();
  assert.deepEqual(errors, []);
});

function screenPoint(x, y) {
  return page.locator('#view').evaluate((view, [x, y]) => {
    const point = new DOMPoint(x, y).matrixTransform(view.getScreenCTM());
    return [point.x, point.y];
  }, [x, y]);
}

async function clickAt(x, y) {
  await page.mouse.click(...await screenPoint(x, y));
}

async function place(kind, x, y) {
  await page.locator(`[data-symbol="${kind}"]`).click();
  await clickAt(x, y);
}

async function downloadFrom(control, filename) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), control.click()]);
  assert.equal(download.suggestedFilename(), filename);
  return download.path();
}

async function exportControl(format) {
  await page.getByText('Export', { exact: true }).click();
  return page.locator(`[data-export="${format}"]`);
}

test('draws, saves, reopens and exports a schematic in the browser', async () => {
  await place('resistor', -2, 0);
  await place('capacitor', 4, 0);
  await page.locator('button[data-mode="wire"]').click();
  await clickAt(0, 0);
  await clickAt(2, 0);
  await page.locator('#canvas').press('Escape');
  await page.locator('button[data-mode="label"]').click();
  await clickAt(1, 2);
  await page.locator('[name="label"]').fill('I_BIAS = 100 uA');
  await page.getByRole('button', { name: 'Apply changes' }).click();

  await page.getByRole('button', { name: 'Save project' }).click();
  await page.getByRole('textbox', { name: 'File name' }).fill('Browser test');
  const json = await downloadFrom(page.getByRole('button', { name: 'Save', exact: true }), 'Browser test.json');
  assert.deepEqual(JSON.parse(await readFile(json, 'utf8')).wires, [[[0, 0], [2, 0]]]);
  await page.getByRole('button', { name: 'New schematic' }).click();
  await page.locator('#file-input').setInputFiles({ name: 'Browser test.json', mimeType: 'application/json', buffer: await readFile(json) });
  await page.getByText('Opened Browser test.json', { exact: true }).waitFor();
  assert.deepEqual(await page.locator('#art text').allTextContents(), ['R1', 'C1', 'IBIAS = 100 µA']);

  const exported = {};
  for (const format of ['tex', 'svg', 'png', 'pdf']) {
    exported[format] = await readFile(await downloadFrom(await exportControl(format), `Browser test.${format}`));
  }
  assert.match(exported.tex.toString(), /\\begin\{circuitikz\}[\s\S]*\\mu\\mathrm\{A\}/);
  assert.match(exported.svg.toString(), /data:font\/ttf[\s\S]*<polyline[\s\S]*µA/);
  assert.equal(exported.png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert(exported.png.readUInt32BE(16) > 0 && exported.png.readUInt32BE(20) > 0);
  assert.match(exported.pdf.toString('latin1'), /^%PDF-[\s\S]*\/FontFile2\b/);
  assert.doesNotMatch(exported.pdf.toString('latin1'), /\/Subtype\s*\/Image\b/);
});

test('Space drags the view, switches wire elbows, and Backspace respects text editing', async () => {
  await place('resistor', 0, 0);
  const canvas = page.locator('#canvas');
  const start = await screenPoint(0, 0);
  const end = [start[0] + 60, start[1] - 42];

  await page.keyboard.down('Space');
  await page.mouse.move(...start);
  await page.mouse.down();
  await page.mouse.move(...end, { steps: 4 });
  await page.keyboard.up('Space');
  await page.mouse.up();
  assert.deepEqual(await screenPoint(0, 0), end);
  assert.equal(await page.locator('[name="x"]').inputValue(), '0');
  assert.equal(await page.locator('[name="y"]').inputValue(), '0');

  const label = page.locator('[name="label"]');
  await label.fill('R_12');
  await label.press('End');
  await label.press('Backspace');
  assert.equal(await label.inputValue(), 'R_1');
  assert.equal(await page.locator('#art [data-kind="device"]').count(), 1);
  await canvas.press('Backspace');
  assert.equal(await page.locator('#art [data-kind="device"]').count(), 0);
  await canvas.press('Control+z');
  assert.equal(await page.locator('#art [data-kind="device"]').count(), 1);

  await page.locator('button[data-mode="wire"]').click();
  await clickAt(-3, 2);
  await page.mouse.move(...await screenPoint(-1, 4));
  await canvas.press('Space');
  await canvas.press('Enter');
  const wires = await page.locator('#art [data-kind="wire"] polyline:not([stroke="transparent"])')
    .evaluateAll(paths => paths.map(path => path.getAttribute('points')));
  assert.deepEqual(wires, ['-3,2 -3,4', '-3,4 -1,4']);
});

test('the toolbar Pan button drags the canvas in the editor and Figure Preview', async () => {
  await place('resistor', 0, 0);
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  const select = page.getByRole('button', { name: 'Select', exact: true });
  const pan = page.getByRole('button', { name: 'Pan', exact: true });
  const preview = page.getByRole('button', { name: 'Figure Preview', exact: true });
  const canvas = page.locator('#canvas');
  assert.equal(await select.evaluate(button => button.nextElementSibling.textContent.trim()), 'Pan');

  async function dragCanvas() {
    const start = await screenPoint(0, 0);
    const end = [start[0] + 84, start[1] - 48];
    await page.mouse.move(...start);
    await page.mouse.down();
    await page.mouse.move(...end, { steps: 4 });
    await page.mouse.up();
    const actual = await screenPoint(0, 0);
    assert(Math.hypot(actual[0] - end[0], actual[1] - end[1]) < .5, `Expected canvas origin near ${end}, got ${actual}`);
    return actual;
  }

  await pan.click();
  assert.equal(await pan.getAttribute('aria-pressed'), 'true');
  assert.equal(await select.getAttribute('aria-pressed'), 'false');
  const editorOrigin = await dragCanvas();
  assert.equal(await page.locator('[name="x"]').inputValue(), '0');
  assert.equal(await page.locator('[name="y"]').inputValue(), '0');

  await select.click();
  await preview.click();
  await pan.click();
  assert.equal(await preview.getAttribute('aria-pressed'), 'true');
  assert.equal(await pan.getAttribute('aria-pressed'), 'true');
  await dragCanvas();
  await preview.click();
  assert.deepEqual(await screenPoint(0, 0), editorOrigin);

  await canvas.press('Escape');
  assert.equal(await select.getAttribute('aria-pressed'), 'true');
  assert.equal(await pan.getAttribute('aria-pressed'), 'false');
  await page.mouse.move(...editorOrigin);
  await page.mouse.down();
  await page.mouse.move(...await screenPoint(1, 0), { steps: 4 });
  await page.mouse.up();
  assert.equal(await page.locator('[name="x"]').inputValue(), '1');
  assert.deepEqual(await screenPoint(0, 0), editorOrigin);
});

test('CircuiTikZ flags an unsupported imported label and accepts the edited project', async () => {
  const figure = emptyFigure();
  const unsupported = String.raw`\extraLabelMacro{V}`;
  figure.devices.push({ ...newDevice(figure, 'resistor', [0, 0]), text: unsupported, style: 'latex' });
  figure.notes.push({ at: [0, 3], text: String.raw`V_{\mathrm{OUT}}+\frac{\alpha}{2}`,
    style: 'latex', arrow: false, rotation: 0, flipped: false });
  await page.locator('#file-input').setInputFiles({ name: 'Labels.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(figure)) });
  await page.getByText('Opened Labels.json', { exact: true }).waitFor();

  const downloads = [];
  page.on('download', download => downloads.push(download));
  await (await exportControl('tex')).click();
  const dialog = page.getByRole('dialog', { name: 'CircuiTikZ export' });
  await dialog.waitFor();
  assert.match(await dialog.textContent(), /unsupported.*choose Plain text/);
  assert.equal(downloads.length, 0);
  await dialog.getByRole('button', { name: 'OK' }).click();

  await clickAt(0, 0);
  await page.getByLabel('Format').selectOption('plain');
  await page.getByRole('button', { name: 'Apply changes' }).click();
  const path = await downloadFrom(await exportControl('tex'), 'Labels.tex');
  const tex = await readFile(path, 'utf8');
  assert(!tex.includes(unsupported));
  assert(tex.includes(String.raw`\textbackslash{}extraLabelMacro\{V\}`));
  assert(tex.includes(String.raw`\(V_{\mathrm{OUT}}+\frac{\alpha}{2}\)`));
});

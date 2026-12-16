import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, relative, resolve } from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { emptyFigure, newDevice } from '../../web/model.js';

const site = process.env.SCHEMHEK_SITE === 'dist' ? '../../dist/' : '../../web/';
const root = fileURLToPath(new URL(site, import.meta.url));
const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml', '.png': 'image/png',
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
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  page = await context.newPage();
  page.setDefaultTimeout(5000);
  errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
});
afterEach(async () => {
  await page?.context().close();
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

async function emulateTouch(width, height) {
  await page.setViewportSize({ width, height });
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.reload();
  const touch = (type, points = []) => session.send('Input.dispatchTouchEvent', {
    type, touchPoints: points.map(([x, y], id) => ({ x, y, id })),
  });
  async function tapAt(point) {
    await touch('touchStart', [point]);
    await touch('touchEnd');
  }
  async function tapControl(control) {
    const box = await control.boundingBox();
    assert(box && box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height);
    await tapAt([box.x + box.width / 2, box.y + box.height / 2]);
  }
  return { touch, tapAt, tapControl };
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
  for (const format of ['tex', 'svg', 'svgz', 'png', 'pdf']) {
    exported[format] = await readFile(await downloadFrom(await exportControl(format), `Browser test.${format}`));
  }
  assert.match(exported.tex.toString(), /\\begin\{circuitikz\}[\s\S]*\\mu\\mathrm\{A\}/);
  assert.match(exported.svg.toString(), /data:font\/ttf[\s\S]*<polyline[\s\S]*µA/);
  assert.deepEqual(gunzipSync(exported.svgz), exported.svg);
  assert(exported.svgz.length < exported.svg.length);
  assert.equal(exported.png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert(exported.png.readUInt32BE(16) > 0 && exported.png.readUInt32BE(20) > 0);
  assert.match(exported.pdf.toString('latin1'), /^%PDF-[\s\S]*\/FontFile2\b/);
  assert.doesNotMatch(exported.pdf.toString('latin1'), /\/Subtype\s*\/Image\b/);
  if (process.env.SCHEMHEK_SITE === 'dist') {
    const assets = await page.evaluate(() => performance.getEntriesByType('resource')
      .map(entry => new URL(entry.name))
      .filter(url => /\.(js|css)$/.test(url.pathname))
      .map(url => url.searchParams.get('v')));
    assert.match(assets[0], /^[a-f0-9]{16}$/);
    assert.equal(new Set(assets).size, 1, 'Every module and stylesheet should use the same build revision');
  }
});

test('cancelling a new project keeps edits and undo restores the saved state', async () => {
  const dirty = page.getByLabel('Unsaved changes');
  await place('resistor', 0, 0);
  assert(await dirty.isVisible());
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'New schematic' }).click();
  assert.equal(await page.locator('#art [data-kind="device"]').count(), 1);
  assert(await dirty.isVisible());
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  assert.equal(await dirty.isVisible(), false);
  await page.keyboard.press('Control+s');
  await page.getByRole('textbox', { name: 'File name' }).waitFor();
});

test('the outlined wordmark follows the editor theme and the browser icons load', async () => {
  const wordmark = page.getByRole('img', { name: 'SchemHek', exact: true });
  const colors = () => wordmark.locator('path').evaluateAll(paths => paths.map(path => getComputedStyle(path).fill));
  assert.deepEqual(await colors(), ['rgb(32, 32, 32)', 'rgb(0, 104, 84)']);

  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByRole('button', { name: 'Dark mode' }).click();
  assert.deepEqual(await colors(), ['rgb(237, 235, 232)', 'rgb(114, 227, 200)']);
  const logoBox = await wordmark.boundingBox();
  const draftBox = await page.getByRole('button', { name: 'Drafts', exact: true }).boundingBox();
  const themeBox = await page.getByRole('button', { name: 'Dark mode' }).boundingBox();
  assert(logoBox.height >= 18 && logoBox.width >= 72);
  assert(logoBox.x + logoBox.width < draftBox.x && draftBox.x + draftBox.width < themeBox.x);

  const icons = await page.locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll(links => links.map(link => link.href));
  assert.equal(icons.length, 3);
  for (const url of icons) {
    const result = await page.request.get(url);
    assert.equal(result.status(), 200, url);
    assert.match(result.headers()['content-type'], /^image\//);
  }
});

test('sharing the editor points to the deployed brand image', async () => {
  const openGraph = property => page.locator(`meta[property="og:${property}"]`).getAttribute('content');
  const editor = new URL(await openGraph('url'));
  const image = new URL(await openGraph('image'));
  assert.equal(editor.protocol, 'https:');
  assert.equal(image.origin, editor.origin);
  assert(image.pathname.startsWith(editor.pathname));
  assert.equal(await page.locator('meta[name="twitter:card"]').getAttribute('content'), 'summary_large_image');

  if (process.env.SCHEMHEK_SITE === 'dist') {
    const path = image.pathname.slice(editor.pathname.length);
    const response = await page.request.get(new URL(path, page.url()).href);
    assert.equal(response.status(), 200);
    assert.match(response.headers()['content-type'], /^image\/png\b/);
    const png = await response.body();
    assert.deepEqual(png, await readFile(new URL('../../brand/github-social-preview.png', import.meta.url)));
    assert.equal(png.readUInt32BE(16), Number(await openGraph('image:width')));
    assert.equal(png.readUInt32BE(20), Number(await openGraph('image:height')));
  }
});

test('PMOS and PNP place upright and use that orientation as zero in the inspector', async () => {
  const arrowYs = async polygon => (await polygon.getAttribute('points'))
    .split(' ').map(pair => Number(pair.split(',')[1]));
  const library = page.getByRole('complementary', { name: 'Library', exact: true });
  for (const [kind, x] of [['pmos', -4], ['pnp', 4]]) {
    const symbol = library.locator(`[data-symbol="${kind}"]`);
    const libraryArrow = await arrowYs(symbol.locator('polygon'));
    assert(libraryArrow.every(y => y < 0), kind);

    await symbol.click();
    await page.mouse.move(...await screenPoint(x, 0));
    const ghost = page.locator('#overlay polygon');
    await ghost.waitFor();
    assert.deepEqual(await arrowYs(ghost), libraryArrow, kind);
    await clickAt(x, 0);
    const placedArrow = page.locator('#art [data-kind="device"]').last().locator('polygon');
    assert.deepEqual(await arrowYs(placedArrow), libraryArrow, kind);
    const rotation = page.locator('[name="rotation"]');
    assert.equal(await rotation.inputValue(), '0');
    assert.equal(await page.getByLabel('Mirrored', { exact: true }).isChecked(), false);

    await rotation.selectOption('2');
    await page.getByRole('button', { name: 'Apply changes' }).click();
    assert((await arrowYs(placedArrow)).every(y => y > 0), kind);
  }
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

test('tablet pinch and two-finger pan adjust the view while taps still draw', async () => {
  const { touch, tapAt } = await emulateTouch(1024, 768);
  const device = page.locator('#art [data-kind="device"]');
  const resistor = page.locator('[data-symbol="resistor"]');
  const pair = ([x, y], halfGap) => [[x - halfGap, y], [x + halfGap, y]];
  const zoom = () => page.locator('#view').evaluate(view => view.getScreenCTM().a);
  async function waitForView([x, y], [screenX, screenY], scale) {
    await page.waitForFunction(({ x, y, screenX, screenY, scale }) => {
      const transform = document.querySelector('#view').getScreenCTM();
      const point = new DOMPoint(x, y).matrixTransform(transform);
      return Math.hypot(point.x - screenX, point.y - screenY) < .5 && Math.abs(transform.a - scale) < .05;
    }, { x, y, screenX, screenY, scale });
  }
  async function tap(x, y) {
    await tapAt(await screenPoint(x, y));
  }

  await resistor.click();
  const initialZoom = await zoom();
  const center = await screenPoint(1, -1);
  const movedCenter = [center[0] + 48, center[1] - 30];
  await touch('touchStart', pair(center, 56).slice(0, 1));
  assert.equal(await device.count(), 0);
  await touch('touchStart', pair(center, 56));
  await touch('touchMove', pair(center, 84));
  await waitForView([1, -1], center, initialZoom * 1.5);
  await touch('touchMove', pair(movedCenter, 84));
  await waitForView([1, -1], movedCenter, initialZoom * 1.5);
  await touch('touchMove', pair(movedCenter, 42));
  await waitForView([1, -1], movedCenter, initialZoom * .75);
  await touch('touchEnd');
  await waitForView([1, -1], movedCenter, initialZoom * .75);
  assert.equal(await device.count(), 0);

  await touch('touchStart', [await screenPoint(-2, 0)]);
  await touch('touchCancel');
  assert.equal(await device.count(), 0);
  await tap(-2, 0);
  assert.equal(await device.count(), 1);
  await page.locator('[data-symbol="capacitor"]').click();
  await tap(4, 0);
  assert.equal(await device.count(), 2);
  const [rx, ry] = await screenPoint(-2, 0);
  await touch('touchStart', [[rx, ry]]);
  await touch('touchStart', [[rx, ry], [rx + 60, ry]]);
  await touch('touchEnd');
  assert.equal(await page.locator('[name="x"]').inputValue(), '4');

  await page.locator('button[data-mode="wire"]').click();
  const wireCenter = await screenPoint(-1, -3);
  const translatedWireCenter = [wireCenter[0] - 42, wireCenter[1] + 32];
  const wireZoom = await zoom();
  await touch('touchStart', pair(wireCenter, 36));
  await touch('touchMove', pair(translatedWireCenter, 36));
  await waitForView([-1, -3], translatedWireCenter, wireZoom);
  await touch('touchEnd');
  assert.equal(await page.locator('#overlay polyline').count(), 0);
  await tap(0, 0);
  await page.locator('#overlay polyline').waitFor({ state: 'attached' });
  await tap(2, 0);
  const wires = page.locator('#art [data-kind="wire"] polyline:not([stroke="transparent"])');
  assert.deepEqual(await wires.evaluateAll(paths => paths.map(path => path.getAttribute('points'))), ['0,0 2,0']);

  const preview = page.getByRole('button', { name: 'Figure Preview' });
  await page.evaluate(async () => { await document.fonts.ready; });
  const editorCenter = await screenPoint(0, 0);
  await preview.click();
  const previewCenter = await screenPoint(0, 0);
  const shifted = [previewCenter[0] + 30, previewCenter[1] + 22];
  const previewZoom = await zoom();
  await touch('touchStart', pair(previewCenter, 50));
  await touch('touchMove', pair(shifted, 40));
  await waitForView([0, 0], shifted, previewZoom * .8);
  await touch('touchEnd');
  assert.equal(await preview.getAttribute('aria-pressed'), 'true');
  await preview.click();
  await waitForView([0, 0], editorCenter, wireZoom);
});

for (const [type, width, height] of [['phone', 390, 844], ['portrait tablet', 820, 1050], ['landscape tablet', 1024, 768]]) {
  test(`${type} toolbar deletes the touch selection and Undo restores it`, async () => {
    const { tapAt, tapControl } = await emulateTouch(width, height);
    const toolbar = page.getByRole('navigation', { name: 'Editor toolbar' });
    const deleteButton = toolbar.getByRole('button', { name: 'Delete', exact: true });
    const library = page.locator('#library');
    const libraryToggle = toolbar.getByRole('button', { name: 'Toggle library' });
    const preview = toolbar.getByRole('button', { name: 'Figure Preview', exact: true });
    const properties = page.getByRole('button', { name: 'Properties', exact: true });
    const inspector = page.locator('#selection-properties');
    const devices = page.locator('#art [data-kind="device"]');

    async function placeFromLibrary(kind, x) {
      if (type === 'phone') await tapControl(libraryToggle);
      const symbol = library.locator(`[data-symbol="${kind}"]`);
      await symbol.scrollIntoViewIfNeeded();
      await tapControl(symbol);
      assert.equal(await library.isVisible(), type !== 'phone');
      await tapAt(await screenPoint(x, 0));
    }

    assert.equal(await deleteButton.isEnabled(), false);
    assert((await deleteButton.boundingBox()).height >= 44);
    assert.equal(await toolbar.evaluate(element => element.scrollWidth <= element.clientWidth), true);
    assert.equal(await library.isVisible(), type !== 'phone');
    const canvas = page.locator('#canvas');
    assert((await canvas.boundingBox()).width >= width * .7);
    await placeFromLibrary('resistor', -2);
    await placeFromLibrary('capacitor', 4);
    await tapAt(await screenPoint(-2, 0));
    assert.equal(await deleteButton.isEnabled(), true);
    assert.equal(await inspector.isVisible(), false);
    await tapControl(properties);
    assert.equal(await inspector.isVisible(), true);
    assert.equal(await inspector.locator('[name="label"]').inputValue(), 'R_1');
    await tapControl(properties);

    await tapControl(preview);
    assert.equal(await deleteButton.isEnabled(), false);
    await tapControl(preview);
    await tapControl(deleteButton);
    assert.equal(await devices.count(), 1);
    assert.deepEqual(await page.locator('#art text').allTextContents(), ['C1']);
    assert.equal(await deleteButton.isEnabled(), false);

    await tapControl(toolbar.getByRole('button', { name: 'Undo', exact: true }));
    assert.equal(await devices.count(), 2);

    if (type === 'phone') {
      await page.setViewportSize({ width: 320, height: 720 });
      assert.equal(await toolbar.evaluate(element => element.scrollWidth <= element.clientWidth), true);
      const button = await deleteButton.boundingBox();
      assert(button && button.x >= 0 && button.x + button.width <= 320);
    }
  });
}

test('tablet clipboard buttons renumber copies and preserve cut device names', async () => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      async writeText() { throw new DOMException('Clipboard access denied', 'NotAllowedError'); },
    } });
  });
  const { tapAt, tapControl } = await emulateTouch(820, 1050);
  const toolbar = page.getByRole('navigation', { name: 'Editor toolbar' });
  const cut = toolbar.getByRole('button', { name: 'Cut', exact: true });
  const copy = toolbar.getByRole('button', { name: 'Copy', exact: true });
  const paste = toolbar.getByRole('button', { name: 'Paste', exact: true });
  for (const button of [cut, copy, paste]) {
    assert.equal(await button.isEnabled(), false);
    assert((await button.boundingBox()).height >= 44);
  }

  const nmos = page.locator('[data-symbol="nmos"]');
  for (const x of [-4, 3]) {
    await tapControl(nmos);
    await tapAt(await screenPoint(x, -1));
  }
  const names = () => page.locator('#art [data-kind="device-label"] text').allTextContents();
  assert.deepEqual(await names(), ['M1', 'M2']);

  for (const [x, expected] of [[-4, ['M1', 'M2', 'M3']], [3, ['M1', 'M2', 'M3', 'M4']]]) {
    await tapAt(await screenPoint(x, -1));
    assert.equal(await copy.isEnabled(), true);
    await tapControl(copy);
    await page.getByText('Selection copied', { exact: true }).waitFor();
    assert.equal(await paste.isEnabled(), true);
    await tapControl(paste);
    await page.getByText('Selection pasted', { exact: true }).waitFor();
    assert.deepEqual(await names(), expected);
  }
  await tapControl(cut);
  await page.getByText('Selection cut', { exact: true }).waitFor();
  assert.deepEqual(await names(), ['M1', 'M2', 'M3']);
  assert.equal(await cut.isEnabled(), false);
  await tapControl(paste);
  await page.getByText('Selection pasted', { exact: true }).waitFor();
  assert.deepEqual(await names(), ['M1', 'M2', 'M3', 'M4']);

  await tapControl(toolbar.getByRole('button', { name: 'Figure Preview', exact: true }));
  for (const button of [cut, copy, paste]) assert.equal(await button.isEnabled(), false);
});

test('LaTeX label geometry appears in the inspector, canvas, and figure exports', async () => {
  await page.locator('button[data-mode="label"]').click();
  await clickAt(0, 0);
  await page.getByLabel('Format').selectOption('latex');
  const formula = String.raw`\frac{I}{2}\leq\sqrt{V}+\hat{v}`;
  await page.locator('[name="label"]').fill(formula);
  const sample = page.locator('.label-sample svg');
  assert.equal(await sample.locator('polyline').count(), 3);
  assert.equal(await sample.locator('text').textContent(), 'I2≤V+v');
  await page.getByRole('button', { name: 'Apply changes' }).click();

  const annotation = page.locator('#art [data-kind="note"]');
  assert.equal(await annotation.locator('polyline').count(), 3);
  const values = await annotation.locator('tspan').evaluateAll(spans => spans.map(span => [span.textContent, Number(span.getAttribute('y'))]));
  assert.deepEqual(values.map(([text]) => text), ['I', '2', '≤', 'V', '+', 'v']);
  assert(values[0][1] < values[1][1]);

  const exported = {};
  for (const format of ['svg', 'png', 'pdf', 'tex']) {
    exported[format] = await readFile(await downloadFrom(await exportControl(format), `Untitled schematic.${format}`));
  }
  assert.equal(exported.svg.toString().match(/<polyline\b/g)?.length, 3);
  assert.match(exported.svg.toString(), />≤<\/tspan>/);
  assert(!exported.svg.toString().includes('\\frac'));
  assert.equal(exported.png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.match(exported.pdf.toString('latin1'), /^%PDF-[\s\S]*\/FontFile2\b/);
  assert.doesNotMatch(exported.pdf.toString('latin1'), /\/Subtype\s*\/Image\b/);
  assert(exported.tex.toString().includes(formula));
});

test('the shortcut guide gives action labels room and keeps Done visible on a phone', async () => {
  const help = page.getByRole('button', { name: 'Keyboard shortcuts' });
  const dialog = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await help.click();
  const draw = dialog.getByText('Draw a wire', { exact: true });
  assert((await draw.boundingBox()).width >= 160);
  assert((await draw.boundingBox()).height <= 36);
  await dialog.getByRole('button', { name: 'Done' }).click();

  await page.setViewportSize({ width: 390, height: 550 });
  await help.click();
  const list = dialog.locator('.shortcut-list');
  const done = dialog.getByRole('button', { name: 'Done' });
  assert((await draw.boundingBox()).width >= 120);
  assert(await list.evaluate(element => element.scrollHeight > element.clientHeight));
  await dialog.getByText('Cut / copy / paste', { exact: true }).scrollIntoViewIfNeeded();
  const footer = await done.boundingBox();
  assert(footer.y >= 0 && footer.y + footer.height < 550);
  await done.click();
  assert.equal(await dialog.isVisible(), false);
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
  assert.match(await page.locator('#label-format-hint').textContent(), /unsupported/);
  await page.getByLabel('Format').selectOption('plain');
  await page.getByRole('button', { name: 'Apply changes' }).click();
  const path = await downloadFrom(await exportControl('tex'), 'Labels.tex');
  const tex = await readFile(path, 'utf8');
  assert(!tex.includes(unsupported));
  assert(tex.includes(String.raw`\textbackslash{}extraLabelMacro\{V\}`));
  assert(tex.includes(String.raw`\(V_{\mathrm{OUT}}+\frac{\alpha}{2}\)`));
});

test('autosave is opt-in, recovers after a reload and clears the draft on manual save', async () => {
  await place('resistor', 0, 0);
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  const drafts = page.locator('#drafts');
  await drafts.click();
  const toggle = page.getByRole('checkbox', { name: 'Autosave in this tab' });
  assert.equal(await toggle.isChecked(), false);
  await toggle.check();
  await page.getByRole('button', { name: 'Done' }).click();
  await place('capacitor', 5, 0);
  page.once('dialog', dialog => dialog.accept());
  await page.reload();
  await drafts.click();
  await page.getByRole('button', { name: 'Restore' }).click();
  assert.deepEqual(await page.locator('#art text').allTextContents(), ['R1', 'C1']);
  assert(await page.getByLabel('Unsaved changes').isVisible());
  await page.keyboard.press('Control+s');
  await page.getByRole('textbox', { name: 'File name' }).fill('Recovered');
  await downloadFrom(page.getByRole('button', { name: 'Save', exact: true }), 'Recovered.json');
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  assert.equal(await page.getByLabel('Unsaved changes').isVisible(), false);
});

test('tabs have independent drafts and turning autosave off clears only the current tab', async () => {
  await place('resistor', 0, 0);
  await page.locator('#drafts').click();
  await page.locator('#autosave').check();
  await page.getByRole('button', { name: 'Done' }).click();
  const other = await page.context().newPage();
  try {
    await other.goto(page.url());
    await other.locator('#drafts').click();
    await other.getByRole('button', { name: 'Restore' }).click();
    await other.locator('#art [data-kind="device"]').click();
    await other.locator('[name="label"]').fill('R_42');
    await other.getByRole('button', { name: 'Apply changes' }).click();
    await other.waitForFunction(() => Object.values(localStorage).some(raw => raw.includes('R_42')));
    await page.locator('[name="label"]').fill('R_17');
    await page.getByRole('button', { name: 'Apply changes' }).click();
    await page.waitForFunction(() => localStorage.length === 2);
    await page.locator('#drafts').click();
    await page.locator('#autosave').uncheck();
    const remaining = await page.evaluate(() => Object.values(localStorage));
    assert.equal(remaining.length, 1);
    assert(remaining[0].includes('R_42'));
  } finally {
    await other.close();
  }
});

test('unavailable draft storage leaves the drawing editable and downloadable', async () => {
  await place('resistor', 0, 0);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException('Storage full', 'QuotaExceededError'); };
  });
  await page.locator('#drafts').click();
  await page.locator('#autosave').click();
  assert.equal(await page.locator('#autosave').isChecked(), false);
  assert.match(await page.locator('#draft-status').textContent(), /Use Save/);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Save project' }).click();
  await page.getByRole('textbox', { name: 'File name' }).fill('Manual');
  const file = await downloadFrom(page.getByRole('button', { name: 'Save', exact: true }), 'Manual.json');
  assert.equal(JSON.parse(await readFile(file)).devices[0].text, 'R_1');
});

test('a damaged draft cannot replace a drawing and can be deleted independently', async () => {
  await place('resistor', 0, 0);
  await page.evaluate(() => {
    localStorage.setItem('schemhek.draft.bad', JSON.stringify({ name: 'Damaged', source: '{}', time: Date.now() }));
    localStorage.setItem('unrelated', 'keep');
  });
  await page.locator('#drafts').click();
  const dialog = page.getByRole('dialog', { name: 'Local drafts' });
  await dialog.getByRole('button', { name: 'Restore' }).click();
  assert.match(await page.locator('#draft-status').textContent(), /could not be opened/);
  page.once('dialog', dialog => dialog.accept());
  await dialog.getByRole('button', { name: 'Delete' }).click();
  assert.deepEqual(await page.evaluate(() => Object.entries(localStorage)), [['unrelated', 'keep']]);
  await dialog.getByRole('button', { name: 'Done' }).click();
  assert.equal(await page.locator('#art text').textContent(), 'R1');
});

test('all six math styles download in one vector PDF with embedded faces', async () => {
  await page.locator('button[data-mode="label"]').click();
  await clickAt(0, 0);
  await page.getByLabel('Format').selectOption('latex');
  const formula = String.raw`\mathit{V}+\mathbf{B}+\mathsf{S}+\mathtt{T}+\mathcal{L}+\mathbb{R}`;
  await page.locator('[name="label"]').fill(formula);
  await page.getByRole('button', { name: 'Apply changes' }).click();
  const pdf = await readFile(await downloadFrom(await exportControl('pdf'), 'Untitled schematic.pdf'), 'latin1');
  assert.equal(pdf.match(/\/FontFile2\b/g)?.length, 5);
  assert.doesNotMatch(pdf, /\/Subtype\s*\/Image\b/);
  const svg = await readFile(await downloadFrom(await exportControl('svg'), 'Untitled schematic.svg'), 'utf8');
  assert.equal(svg.match(/@font-face/g)?.length, 5);
  assert.match(svg, /font-style="italic"/);
  assert.match(svg, /font-weight="bold"/);
  assert.match(svg, /SchemHek Script/);
  assert.match(svg, /SchemHek Double/);
});

test('math spacing distinguishes signs, binary operators and relations and aligns paired scripts', async () => {
  await page.locator('button[data-mode="label"]').click();
  await clickAt(0, 0);
  await page.getByLabel('Format').selectOption('latex');
  await page.locator('[name="label"]').fill(String.raw`-V+I=R_{in}^{2}`);
  await page.getByRole('button', { name: 'Apply changes' }).click();
  const spans = await page.locator('#art tspan').evaluateAll(nodes => nodes.map(node => ({
    text: node.textContent, x: Number(node.getAttribute('x')), y: Number(node.getAttribute('y')),
    width: node.getComputedTextLength(),
  })));
  assert.deepEqual(spans.map(item => item.text), ['−V', '+', 'I', '=', 'R', 'in', '2']);
  const gap = i => spans[i + 1].x - spans[i].x - spans[i].width;
  assert(gap(0) > 0 && gap(2) > gap(0));
  assert.equal(spans[5].x, spans[6].x);
  assert(spans[5].y > spans[4].y && spans[6].y < spans[4].y);
});

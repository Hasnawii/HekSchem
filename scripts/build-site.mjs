import { createHash } from 'node:crypto';
import { copyFile, cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';

// A shared revision keeps static imports, lazy PDF imports and the stylesheet in sync.
const sources = new Map();
const hash = createHash('sha256');
for (const name of (await readdir('web')).sort()) {
  if (!/\.(html|css|js)$/.test(name)) continue;
  const source = (await readFile(`web/${name}`, 'utf8')).replaceAll('\r\n', '\n');
  sources.set(name, source);
  hash.update(name).update(source);
}
for (const name of (await readdir('web/vendor')).sort()) {
  if (name.endsWith('.js')) hash.update(await readFile(`web/vendor/${name}`));
}

const revision = hash.digest('hex').slice(0, 16);
const localAsset = /(['"])(\.\/[\w./-]+\.(?:css|js))\1/g;
await mkdir('dist', { recursive: true });
for (const [name, source] of sources) {
  const versioned = source.replace(localAsset, `$1$2?v=${revision}$1`);
  await writeFile(`dist/${name}`, versioned);
}
await cp('web/vendor', 'dist/vendor', { recursive: true });
await cp('web/brand', 'dist/brand', { recursive: true });
await copyFile('brand/github-social-preview.png', 'dist/brand/github-social-preview.png');
await copyFile('LICENSE', 'dist/LICENSE.txt');

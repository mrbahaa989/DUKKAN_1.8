import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

test('mobile PWA serves an installable manifest, icons and a safe app-shell worker', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dukkan-pwa-'));
  const app = createApp({ dataDir });
  const port = await app.start(0);
  const base = `http://127.0.0.1:${port}`;
  try {
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /rel="manifest" href="\/manifest\.json"/);
    assert.match(html, /<script src="sw-register\.js"><\/script>/);
    const registerScript = await (await fetch(`${base}/sw-register.js`)).text();
    assert.match(registerScript, /serviceWorker\.register\('\/sw\.js'\)/);

    const manifestResponse = await fetch(`${base}/manifest.json`);
    assert.equal(manifestResponse.status, 200);
    assert.match(manifestResponse.headers.get('content-type'), /application\/json/);
    const manifest = await manifestResponse.json();
    assert.equal(manifest.display, 'standalone');
    assert.equal(manifest.start_url, '/');
    assert.ok(manifest.icons.some((icon) => icon.sizes === '192x192'));
    assert.ok(manifest.icons.some((icon) => icon.sizes === '512x512'));

    const worker = await fetch(`${base}/sw.js`);
    assert.equal(worker.status, 200);
    const workerText = await worker.text();
    assert.match(workerText, /url\.pathname\.startsWith\('\/api\/'\)/);
    const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    assert.ok(workerText.includes(`dukkan-shell-v${version}`), `service worker cache name must follow package.json version ${version}`);
    // One missing file makes cache.addAll() reject and the worker never installs: every shell file must be served.
    const shell = workerText.match(/const APP_SHELL = \[([\s\S]*?)\];/)[1].match(/'([^']+)'/g).map((x) => x.slice(1, -1));
    for (const file of shell) assert.equal((await fetch(base + file)).status, 200, `app shell file ${file}`);

    for (const size of [180, 192, 512]) {
      const icon = await fetch(`${base}/icons/icon-${size}.png`);
      assert.equal(icon.status, 200);
      assert.match(icon.headers.get('content-type'), /image\/png/);
      assert.ok((await icon.arrayBuffer()).byteLength > 100);
    }
  } finally {
    await app.stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

import { chromium, firefox, webkit } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';

const {
  origins: [buyer],
} = JSON.parse(await readFile('dist/public-build.json'));
assert.match(buyer, /^https:\/\/agentshield-buyer\.[a-z0-9-]+\.workers\.dev$/);
const rows = [];
for (const [name, engine] of Object.entries({ chromium, firefox, webkit })) {
  const proxy = process.env.HTTPS_PROXY ? new URL(process.env.HTTPS_PROXY) : null;
  if (proxy?.username || proxy?.password)
    throw Error('Use trusted browser proxy settings without inline credentials');
  const browser = await engine.launch({
    headless: true,
    ...(name === 'chromium' && process.env.AGENTSHIELD_BROWSER
      ? { executablePath: process.env.AGENTSHIELD_BROWSER }
      : {}),
    ...(proxy ? { proxy: { server: proxy.origin } } : {}),
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    let externalCalls = 0;
    page.on('request', (r) => {
      if (r.url().includes('/v1/chat/completions') || new URL(r.url()).origin !== buyer) externalCalls++;
    });
    assert.equal((await page.goto(buyer)).status(), 200);
    const supported = await page.evaluate(
      () => !!crypto.subtle && 'credentialless' in HTMLIFrameElement.prototype,
    );
    const requestButton = page.getByRole('button', { name: 'Request quotes' });
    if (!supported) {
      await page.getByRole('alert').filter({ hasText: 'credentialless' }).waitFor();
      assert.equal(await requestButton.isEnabled(), false);
    }
    await page.getByLabel('Inference source').selectOption('Recorded Replay');
    await page.getByRole('heading', { name: 'Recorded Replay' }).waitFor();
    assert.equal(externalCalls, 0);
    rows.push({
      engine: name,
      version: browser.version(),
      viewport: [390, 844],
      credentiallessProcurementSupported: supported,
      replayVisible: true,
      externalOrInferenceRequests: externalCalls,
    });
  } finally {
    await browser.close();
  }
}
await writeFile(
  'dist/m4-evidence/compatibility.json',
  JSON.stringify({ at: new Date().toISOString(), rows }, null, 2) + '\n',
);
console.log(rows);

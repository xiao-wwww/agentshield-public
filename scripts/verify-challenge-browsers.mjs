import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { chromium, firefox, webkit } from 'playwright';
import { startWorkspace } from './m3/trial.mjs';

const origin = 'http://localhost:4173';
const stop = await startWorkspace({ AGENTSHIELD_LOCAL_INFERENCE: 'disabled' });
const rows = [];
try {
  for (const [engine, type] of Object.entries({ chromium, firefox, webkit })) {
    const browser = await type.launch(
      engine === 'chromium' && process.env.AGENTSHIELD_BROWSER
        ? { executablePath: process.env.AGENTSHIELD_BROWSER }
        : {},
    );
    try {
      const page = await browser.newPage();
      let observedRequests = 0;
      await page.route('**/*', (r) =>
        new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
      );
      await page.goto(origin);
      const supported = await page.evaluate(() => 'credentialless' in HTMLIFrameElement.prototype);
      if (!supported)
        await page.getByRole('alert').filter({ hasText: 'interactive Security Challenge' }).waitFor();
      await page.getByRole('button', { name: 'Security Challenge' }).click();
      await page.locator('.scenario-options button').filter({ hasText: 'P01' }).click();
      page.on('request', () => observedRequests++);
      await page.getByText('Run paired challenge').click();
      await page.locator('.pair-results article').last().waitFor();
      const entries = await page.locator('.pair-results .metrics dd:first-of-type').allTextContents();
      assert.deepEqual(entries, ['1', '1']);
      assert.equal(observedRequests, 0);
      rows.push({
        engine,
        version: browser.version(),
        supported,
        case: 'P01',
        receiverEntries: entries.map(Number),
        observedRequests,
      });
    } finally {
      await browser.close();
    }
  }
} finally {
  await stop();
}
await mkdir('dist/hardening', { recursive: true });
await writeFile(
  'dist/hardening/challenge-browsers.json',
  JSON.stringify({ checkedAt: new Date().toISOString(), rows }, null, 2) + '\n',
);
console.log(rows);

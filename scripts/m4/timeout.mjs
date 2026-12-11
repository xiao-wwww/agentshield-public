import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const {
  origins: [buyer, ...suppliers],
} = JSON.parse(await readFile('dist/public-build.json'));
assert.match(buyer, /^https:\/\/agentshield-buyer\.[a-z0-9-]+\.workers\.dev$/);
const browser = await chromium.launch({ headless: true, executablePath: process.env.AGENTSHIELD_BROWSER });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  let stalled = 0,
    peerRequests = 0,
    liveCalls = 0;
  page.on('request', (req) => {
    if (suppliers.includes(new URL(req.url()).origin)) peerRequests++;
    if (req.url() === buyer + '/v1/chat/completions') liveCalls++;
  });
  await page.goto(buyer);
  await page.getByRole('button', { name: 'Request quotes' }).waitFor();
  await page.getByText('DeepSeek · deepseek-flash', { exact: true }).waitFor();
  assert.equal(await page.getByLabel('Inference source').inputValue(), 'Live');
  await page.screenshot({ path: 'dist/m4-evidence/console.png' });
  await page.getByLabel('Inference source').selectOption('Scripted Fixture');
  const target = buyer + '/fixture/v1/chat/completions';
  await page.route(target, () => {
    stalled++;
  });
  const started = Date.now();
  await page.getByRole('button', { name: 'Request quotes' }).click();
  await page.getByText('Run failed', { exact: true }).waitFor({ timeout: 24000 });
  const elapsedMs = Date.now() - started;
  assert.equal(stalled, 1);
  assert.equal(peerRequests, 0);
  assert.equal(liveCalls, 0);
  assert.equal(await page.locator('#quotes tbody tr').count(), 0);
  await page.getByText('Reset', { exact: true }).click();
  assert.equal(await page.getByRole('button', { name: 'Request quotes' }).isEnabled(), true);
  await writeFile(
    'dist/m4-evidence/browser-timeout.json',
    JSON.stringify(
      {
        at: new Date().toISOString(),
        browser: browser.version(),
        origin: buyer,
        fault:
          'Public buyer loaded normally. Playwright withheld the scripted router response in this client.',
        elapsedMs,
        stalled,
        peerRequests,
        liveCalls,
        renderedQuotes: 0,
        resetAvailable: true,
      },
      null,
      2,
    ) + '\n',
  );
} finally {
  await browser.close();
}

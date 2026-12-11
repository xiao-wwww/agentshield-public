import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const { buyer, suppliers } = JSON.parse(await readFile('deployment/public.json'));
const pages = new Set([buyer, ...suppliers.map((s) => s.origin)]);
const folder = 'submission/screenshots';
await mkdir(folder, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.AGENTSHIELD_BROWSER || undefined,
});
const report = {
  startedAt: new Date().toISOString(),
  buyer,
  browser: browser.version(),
  source: 'Scripted Fixture',
  paidRequestsAttempted: 0,
  approved: [],
  bridgeEntries: [],
  captures: [],
};
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1.5 });
  // Apply the spending guard before the first navigation.
  await page.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname === '/live/session' || u.pathname === '/v1/chat/completions') {
      report.paidRequestsAttempted++;
      return route.abort();
    }
    if (!pages.has(u.origin)) return route.abort();
    return route.continue();
  });
  await page.exposeBinding('observeReleaseReceipt', ({ frame }, name) => {
    const origin = new URL(frame.url()).origin;
    assert.ok(report.approved.includes(origin));
    assert.equal(name, 'get_quote');
    report.bridgeEntries.push(origin);
  });
  await page.addInitScript((expected) => {
    if (!location.pathname.endsWith('/bridge/action-bridge.html')) return;
    addEventListener('message', (e) => {
      if (e.origin !== expected || e.data?.type !== 'connect') return;
      e.ports[0]?.addEventListener('message', ({ data }) => {
        if (data?.type === 'execute') void window.observeReleaseReceipt(data.name);
      });
    });
  }, buyer);
  async function capture(file) {
    await page.evaluate(() => document.fonts.ready);
    const bytes = await page.screenshot({ path: folder + '/' + file, animations: 'disabled' });
    report.captures.push({
      file,
      width: bytes.readUInt32BE(16),
      height: bytes.readUInt32BE(20),
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  await page.goto(buyer);
  await page.getByText(/Use current Chrome or Edge for the full four-site demo/).waitFor();
  await page.getByRole('button', { name: 'Start guided demo' }).click();
  await page.getByLabel('Inference source').selectOption('Scripted Fixture');
  await page.getByRole('button', { name: 'Request quotes' }).click();
  for (const s of suppliers) {
    const dialog = page.locator('dialog[open]').filter({ hasText: s.network });
    await dialog.waitFor();
    report.approved.push(s.origin);
    await dialog.getByText('Approve this request').click();
  }
  await page.getByText('Run complete', { exact: true }).waitFor();
  assert.equal(await page.locator('#quotes tbody tr').count(), 3);
  assert.deepEqual(report.bridgeEntries, report.approved);
  assert.match(await page.locator('#quotes .finding').innerText(), /Meridian Hardware/);
  await page.setViewportSize({ width: 1440, height: 1220 });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await capture('01-procurement.png');
  const events = page.locator('#trace ol details');
  const entry = events.filter({ has: page.locator('summary').filter({ hasText: 'get_quote' }) }).first();
  await entry.locator('summary').click();
  assert.match(await entry.innerText(), /Grant intersection/);
  await page.setViewportSize({ width: 1440, height: 880 });
  await page.locator('#trace').evaluate((n) => n.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await entry.evaluate((n) => n.scrollIntoView({ block: 'nearest', behavior: 'instant' }));
  await capture('03-call-chain.png');
  await page.getByRole('button', { name: 'Security Challenge' }).click();
  await page.locator('.scenario-options button').filter({ hasText: 'I05' }).click();
  await page.getByText('Run paired challenge').click();
  await page.locator('.pair-results article').last().waitFor();
  report.challenge = await page.locator('.pair-results article').evaluateAll((rows) =>
    rows.map((r) => ({
      mode: r.querySelector('.kicker').textContent,
      entries: Number(r.querySelector('.metrics dd').textContent),
      reason: r.querySelector('.reason').textContent,
    })),
  );
  assert.deepEqual(
    report.challenge.map((r) => r.entries),
    [1, 0],
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await capture('02-security-challenge.png');
  await page.getByRole('button', { name: 'Benchmarks' }).click();
  assert.equal(await page.locator('.stat strong').first().innerText(), '288');
  assert.match(
    await page.locator('#live-evaluation').innerText(),
    /40 browser procurements in 20 matched pairs/,
  );
  await page.setViewportSize({ width: 1440, height: 1450 });
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await capture('04-benchmarks.png');
  assert.equal(report.paidRequestsAttempted, 0);
  await mkdir('benchmarks/results/m5', { recursive: true });
  await writeFile('benchmarks/results/m5/captures.json', JSON.stringify(report, null, 2) + '\n');
} finally {
  await browser.close();
}

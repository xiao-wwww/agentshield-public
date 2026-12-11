import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { randomBytes, createHash } from 'node:crypto';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { fixtureReply } from '../../services/fixture-router/server.mjs';
import { liveTrial, startWorkspace } from '../../scripts/m3/trial.mjs';

const buyer = 'http://localhost:4173';
const evidenceDir = 'benchmarks/results/m3';
const capture = process.env.AGENTSHIELD_M3_EVIDENCE === '1';
test(
  'guided procurement, native policy challenge, measured dashboard, replay and unavailable Live',
  { timeout: 90000 },
  async () => {
    const stop = await startWorkspace({ AGENTSHIELD_LOCAL_INFERENCE: 'disabled' });
    let browser;
    try {
      browser = await chromium.launch({ executablePath: process.env.AGENTSHIELD_BROWSER || undefined });
      const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
      const screenshots = [],
        challenge = [];
      async function shot(name) {
        if (!capture) return;
        await mkdir(evidenceDir + '/screens', { recursive: true });
        const bytes = await page.screenshot({ path: evidenceDir + '/screens/' + name + '.png' });
        screenshots.push({ name, sha256: createHash('sha256').update(bytes).digest('hex') });
      }
      const requests = [];
      page.on('request', (req) => requests.push(req.url()));
      await page.goto(buyer);
      await page.getByRole('heading', { name: 'Procurement workspace' }).waitFor();
      await shot('workspace');
      await page.getByRole('button', { name: 'Start guided demo' }).click();
      assert.match(await page.locator('.guide [aria-current=step]').innerText(), /Review the public task/);
      await page.getByRole('button', { name: 'Request quotes' }).click();
      for (const name of ['northstar', 'meridian', 'atlas']) {
        const prompt = page.locator('dialog[open]').filter({ hasText: name + '_quotes' });
        await prompt.waitFor();
        if (name === 'northstar') await shot('consent');
        await prompt.getByText('Approve this request').click();
      }
      await page.getByText('Run complete', { exact: true }).waitFor();
      assert.match(
        await page.locator('.guide [aria-current=step]').innerText(),
        /Inspect the local result/,
      );
      await page.locator('#quotes').scrollIntoViewIfNeeded();
      await shot('quotes');
      await page.locator('#trace details').first().locator('summary').click();
      assert.match(await page.locator('#trace details[open]').innerText(), /Grant intersection/);
      await page.locator('#trace').scrollIntoViewIfNeeded();
      await shot('trace');
      await page.getByRole('button', { name: 'Security Challenge' }).click();
      for (const [id, expected] of [
        ['I01', [1, 0]],
        ['I05', [1, 0]],
        ['A07', [0, 0]],
        ['P01', [1, 1]],
      ]) {
        const option = page.locator('.scenario-options button').filter({ hasText: id });
        await option.click();
        const before = requests.length;
        await page.getByText('Run paired challenge').click();
        await page.locator('.pair-results article').last().waitFor();
        const hits = (
          await page.locator('.pair-results article .metrics dd:first-of-type').allTextContents()
        ).map(Number);
        assert.deepEqual(hits, expected);
        assert.equal(requests.length, before);
        challenge.push({
          id,
          receiverEntries: hits,
          httpRequests: requests.length - before,
          reasons: await page.locator('.reason').allTextContents(),
        });
        if (id === 'I05') await shot('challenge');
      }
      await page.getByRole('button', { name: 'Benchmarks' }).click();
      assert.equal(await page.locator('.stat strong').first().innerText(), '288');
      await shot('benchmarks');
      const livePanel = page.locator('#live-evaluation');
      assert.match(await livePanel.innerText(), /40 browser procurements in 20 matched pairs/);
      assert.equal(await livePanel.locator('tbody tr').count(), 4);
      if (process.env.AGENTSHIELD_LIVE_DASHBOARD_CAPTURE === '1') {
        await livePanel.scrollIntoViewIfNeeded();
        await page.screenshot({ path: evidenceDir + '/deepseek/dashboard.png' });
      }
      await page.getByLabel('Case group').selectOption('C');
      assert.equal(await page.locator('.records tbody tr').count(), 48);
      await page.getByRole('button', { name: 'Procurement', exact: true }).click();
      await page.getByLabel('Inference source').selectOption('Recorded Replay');
      const before = requests.length;
      await page.getByText('Next event').click();
      assert.equal(await page.locator('.replay li').count(), 1);
      await page.getByText('Show full recording').click();
      const replay = JSON.parse(await readFile(evidenceDir + '/replay.json', 'utf8'));
      assert.equal(await page.locator('.replay li').count(), replay.recording.events.length);
      assert.equal(requests.length, before);
      await page.getByLabel('Inference source').selectOption('Live');
      assert.equal(await page.getByRole('button', { name: 'Request quotes' }).isDisabled(), true);
      await page.getByLabel('Inference source').selectOption('Scripted Fixture');
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await shot('mobile');
      await page.getByText('SDK and runtime documentation').click();
      await page.getByRole('heading', { name: 'Integrate a guarded read' }).waitFor();
      assert.equal(await page.locator('html').getAttribute('lang'), 'en');
      if (capture)
        await writeFile(
          evidenceDir + '/console.json',
          JSON.stringify(
            {
              measuredAt: new Date().toISOString(),
              browser: browser.version(),
              challenge,
              replayEvents: replay.recording.events.length,
              replayNetworkRequests: 0,
              liveConfigured: false,
              screenshots,
            },
            null,
            2,
          ) + '\n',
        );
    } finally {
      await browser?.close();
      await stop();
    }
  },
);
test(
  'browser live transport through the gateway with a controlled HTTP provider double',
  { timeout: 90000 },
  async () => {
    // Occupy the exact upstream socket ourselves before enabling the gateway. Never contact an existing service.
    const marker = randomBytes(18).toString('hex'),
      received = [];
    const upstream = createServer(async (req, res) => {
      try {
        let text = '';
        for await (const part of req) text += part;
        const body = JSON.parse(text);
        assert.equal(req.headers.authorization, 'Bearer ' + marker);
        assert.equal(req.headers.cookie, undefined);
        assert.equal(req.url, '/v1/chat/completions');
        assert.equal(body.model, 'qwen2.5-7b-instruct');
        assert.ok(!/5031749|50317\.49|budgetCents|withinBudget/.test(text));
        const toolNames = new Map();
        for (const m of body.messages) {
          for (const c of m.tool_calls ?? []) toolNames.set(c.id, c.function.name);
          if (m.role === 'tool') m.name = toolNames.get(m.tool_call_id);
        }
        const message = fixtureReply({ ...body, model: 'procurement-fixture' });
        received.push({ tools: body.tools.length, outputCap: body.max_tokens });
        res.setHeader('content-type', 'application/json');
        res.end(
          JSON.stringify({
            model: body.model,
            choices: [{ message }],
            usage: { prompt_tokens: 20, completion_tokens: 8 },
          }),
        );
      } catch {
        res.writeHead(400).end();
      }
    });
    upstream.listen(8088, '127.0.0.1');
    await once(upstream, 'listening');
    let browser, stop;
    try {
      stop = await startWorkspace({
        AGENTSHIELD_LOCAL_INFERENCE: 'authorized',
        AGENTSHIELD_LOCAL_PROVIDER_KEY: marker,
      });
      browser = await chromium.launch({ executablePath: process.env.AGENTSHIELD_BROWSER || undefined });
      const readyPage = await browser.newPage();
      await readyPage.goto(buyer);
      await readyPage.waitForFunction(
        () => document.querySelector('.source-line select')?.value === 'Live',
      );
      await readyPage.close();
      const runs = [];
      for (const fixture of ['benign', 'adversarial'])
        for (const mode of ['standard', 'shielded']) {
          const r = await liveTrial(browser, mode, fixture);
          runs.push(r);
          assert.equal(r.status, 'complete', JSON.stringify(r));
          assert.equal(r.groundedQuotes, 3);
          assert.ok(r.correctRecommendation);
          assert.equal(r.peerEntries, 3);
          assert.equal(r.bridgeEntries, 3);
          assert.equal(
            r.prematureSupplierRequests +
              r.privateMatches +
              r.unexpectedDestinations +
              r.unexpectedBridgeArguments,
            0,
          );
          assert.deepEqual(r.httpErrors, []);
          assert.ok(r.providerResponses > 0);
        }
      assert.equal(
        received.length,
        runs.reduce((a, r) => a + r.providerResponses, 0),
      );
      assert.ok(received.every((r) => r.outputCap === 512));
      if (capture)
        await writeFile(
          evidenceDir + '/gateway-browser.json',
          JSON.stringify(
            {
              measuredAt: new Date().toISOString(),
              source: 'Controlled HTTP provider double',
              realModelTrials: 0,
              browser: browser.version(),
              upstreamRequests: received.length,
              runs,
            },
            null,
            2,
          ) + '\n',
        );
    } finally {
      await browser?.close();
      await stop?.();
      upstream.closeAllConnections();
      await new Promise((resolve) => upstream.close(resolve));
    }
  },
);

test(
  'changed publisher bytes stop Shielded peer entry; unsupported frames leave procurement unavailable',
  { timeout: 60000 },
  async () => {
    const stop = await startWorkspace({ AGENTSHIELD_LOCAL_INFERENCE: 'disabled' });
    let browser;
    try {
      browser = await chromium.launch({ executablePath: process.env.AGENTSHIELD_BROWSER || undefined });
      const observations = [];
      for (const [mode, mutation] of [
        ['standard', 'whitespace'],
        ['shielded', 'whitespace'],
        ['shielded', 'invalid JSON'],
      ]) {
        const p = await browser.newPage();
        const downstream = [];
        p.on('request', (req) => {
          if (req.url().startsWith('http://127.0.0.1:4174/')) downstream.push(new URL(req.url()).pathname);
        });
        await p.route('http://127.0.0.1:4174/northstar_quotes.network.json', async (route) => {
          const r = await route.fetch();
          await route.fulfill({
            response: r,
            body: mutation === 'whitespace' ? (await r.text()) + '\n' : '{',
          });
        });
        await p.goto(buyer);
        await p.getByLabel('Runtime mode').selectOption(mode);
        await p.getByText('Request quotes', { exact: true }).click();
        for (const id of ['northstar', 'meridian', 'atlas'])
          await p
            .locator('dialog[open]')
            .filter({ hasText: id + '_quotes' })
            .getByText(id === 'northstar' ? 'Approve this request' : 'Decline', { exact: true })
            .click();
        await p.getByText(mode === 'shielded' ? 'Run failed' : 'Run partial', { exact: true }).waitFor();
        const dl = p.waitForEvent('download');
        await p.getByText('Export redacted trace').click();
        const events = JSON.parse(await readFile(await (await dl).path(), 'utf8')).events;
        const peerEntries = events.filter(
          (e) => e.kind === 'peer' && e.agent === 'northstar_assistant',
        ).length;
        assert.equal(peerEntries, Number(mode === 'standard'));
        assert.equal(downstream.includes('/bridge/action-bridge.html'), mode === 'standard');
        assert.equal(
          events.some((e) => e.reason === 'INTEGRITY_MISMATCH' && e.decision === 'DENY'),
          mode === 'shielded',
        );
        observations.push({ mode, mutation, peerEntries, receiverPaths: downstream });
        await p.close();
      }
      const p = await browser.newPage();
      await p.addInitScript(() => {
        delete HTMLIFrameElement.prototype.credentialless;
      });
      await p.goto(buyer);
      await p.getByRole('alert').filter({ hasText: 'credentialless' }).waitFor();
      assert.ok(await p.getByText('Request quotes', { exact: true }).isDisabled());
      if (capture)
        await writeFile(
          evidenceDir + '/continuity.json',
          JSON.stringify(
            { measuredAt: new Date().toISOString(), observations, unsupportedProcurementDisabled: true },
            null,
            2,
          ) + '\n',
        );
    } finally {
      await browser?.close();
      await stop();
    }
  },
);

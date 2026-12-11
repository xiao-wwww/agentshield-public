import https from 'node:https';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { chromium } from 'playwright';
import { unstable_dev } from 'wrangler';
import { PartnerCheck } from '../../vendor/upstream/skills/agentify-website/scripts/check_partner.mjs';
import { verifySessionPair } from './verify-session-pair.mjs';
import { liveTrial } from '../m3/trial.mjs';

const [target, choice] = process.argv.slice(2);
if (
  !['--local', '--public'].includes(target) ||
  (choice && choice !== '--live') ||
  (target === '--local' && choice)
)
  throw Error('Usage: verify-browser.mjs --local | --public [--live]');
const local = target === '--local';
const { origins, stage } = JSON.parse(await readFile('dist/public-build.json'));
const [buyer, ...suppliers] = origins;
assert.equal(new Set(origins).size, 4);
for (const origin of origins) {
  const u = new URL(origin);
  assert.equal(u.protocol, 'https:');
  assert.equal(local ? u.hostname === 'localhost' : u.hostname.endsWith('.workers.dev'), true);
}
const workers = [],
  report = {
    startedAt: new Date().toISOString(),
    environment: local ? 'local HTTPS' : 'public HTTPS',
    origins,
    artifacts: [],
    trials: [],
  };
let browser;
try {
  if (local) {
    for (const [i, id] of ['buyer', 'northstar', 'meridian', 'atlas'].entries())
      workers.push(
        await unstable_dev(undefined, {
          config: resolve(stage, id + '.json'),
          ip: '127.0.0.1',
          port: 4473 + i,
          inspectorPort: 0,
          localProtocol: 'https',
          local: true,
          logLevel: 'error',
          persist: false,
          experimental: { disableDevRegistry: true, disableExperimentalWarning: true, watch: false },
        }),
      );
  }
  browser = await chromium.launch({
    ...(process.env.AGENTSHIELD_BROWSER ? { executablePath: process.env.AGENTSHIELD_BROWSER } : {}),
    headless: true,
  });
  report.browser = browser.version();
  const page = await browser.newPage({ ignoreHTTPSErrors: local });
  const res = await page.goto(buyer);
  assert.equal(res.status(), 200, 'buyer landing');
  assert.ok((await res.allHeaders())['content-security-policy']);
  await page.getByLabel('Inference source').waitFor();
  for (const [i, origin] of origins.entries()) {
    const name = i ? ['northstar_quotes', 'meridian_quotes', 'atlas_quotes'][i - 1] : 'procurement';
    for (const path of [
      '/agent-manifest.json',
      '/' + name + '.network.json',
      '/links.json',
      '/.well-known/nsdeploy.json',
      '/.well-known/nsdeploy-agent.json',
      '/bridge/agent-manifest.json',
    ]) {
      const a = await page.evaluate(
        async ({ origin, path }) => {
          const r = await fetch(origin + path, { credentials: 'omit', redirect: 'error' });
          const bytes = await r.arrayBuffer();
          JSON.parse(new TextDecoder().decode(bytes));
          return {
            status: r.status,
            sha256: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
              n.toString(16).padStart(2, '0'),
            ).join(''),
          };
        },
        { origin, path },
      );
      assert.equal(a.status, 200);
      const { createHash } = await import('node:crypto');
      const copy = await readFile(
        join(stage, ['buyer', 'northstar', 'meridian', 'atlas'][i], path.slice(1)),
      );
      assert.equal(a.sha256, createHash('sha256').update(copy).digest('hex'));
      report.artifacts.push({ origin, path, ...a });
    }
  }
  const partnerPage = await browser.newPage({ ignoreHTTPSErrors: local });
  await partnerPage.goto(suppliers[0]);
  const codes = [];
  for (const [i, origin] of origins.entries()) {
    const target =
      origin + '/' + (i ? ['northstar_quotes', 'meridian_quotes', 'atlas_quotes'][i - 1] : 'procurement');
    const code = await PartnerCheck.main(
      [target, '--origin', i ? buyer : suppliers[0]],
      async (url, options) => {
        if (!local) return fetch(url, options);
        assert.ok(origins.includes(new URL(url).origin));
        return new Promise((resolve, reject) => {
          https
            .get(url, { family: 4, rejectUnauthorized: false, headers: options.headers }, (res) => {
              const chunks = [];
              res.on('data', (chunk) => chunks.push(chunk));
              res.on('error', reject);
              res.on('end', () =>
                resolve(
                  new Response(Buffer.concat(chunks), { status: res.statusCode, headers: res.headers }),
                ),
              );
            })
            .on('error', reject);
        });
      },
      (line) => {
        if (/error|cannot/i.test(line)) console.log(line);
      },
    );
    assert.equal(code, 0, target);
    codes.push({ target, code });
  }
  report.partnerChecks = codes;
  report.buyerBridge = await partnerPage.evaluate(
    (origin) =>
      new Promise((resolve, reject) => {
        const frame = document.createElement('iframe');
        frame.credentialless = true;
        const timer = setTimeout(() => reject(Error('Buyer bridge did not announce readiness')), 8000);
        function ready(e) {
          if (
            e.source !== frame.contentWindow ||
            e.origin !== origin ||
            e.data?.protocol !== 'nsdeploy-actions-v1' ||
            e.data?.type !== 'ready'
          )
            return;
          removeEventListener('message', ready);
          const channel = new MessageChannel();
          channel.port1.onmessage = ({ data }) => {
            clearTimeout(timer);
            channel.port1.close();
            frame.remove();
            if (data?.id !== 1 || !data.ok || !Array.isArray(data.value))
              return reject(Error('Invalid buyer bridge catalog'));
            resolve({ origin, ready: true, catalog: data.value });
          };
          frame.contentWindow.postMessage({ protocol: 'nsdeploy-actions-v1', type: 'connect' }, origin, [
            channel.port2,
          ]);
          channel.port1.postMessage({ type: 'catalog', id: 1 });
        }
        addEventListener('message', ready);
        frame.src = origin + '/bridge/action-bridge.html';
        document.body.append(frame);
      }),
    buyer,
  );
  assert.deepEqual(report.buyerBridge.catalog, []);
  if (local) {
    const consumer = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<title>Independent discovery consumer</title>');
    });
    await new Promise((resolve, reject) => {
      consumer.once('error', reject);
      consumer.listen(0, '127.0.0.1', resolve);
    });
    const consumerOrigin = 'http://127.0.0.1:' + consumer.address().port;
    const discovery = await browser.newPage({ ignoreHTTPSErrors: true });
    try {
      await discovery.goto(consumerOrigin);
      report.discovery = await discovery.evaluate(async (origins) => {
        const results = [];
        for (const origin of origins) {
          const response = await fetch(origin + '/agent-manifest.json', { credentials: 'omit' });
          const manifest = await response.json();
          results.push({ origin, status: response.status, networks: manifest.networks.length });
        }
        return results;
      }, origins);
      assert.ok(report.discovery.every(row => row.status === 200 && row.networks > 0));
      const bridgePage = await discovery.goto(buyer + '/bridge/action-bridge.html');
      const csp = (await bridgePage.allHeaders())['content-security-policy'];
      assert.equal(PartnerCheck.framingAllowed(csp, consumerOrigin, buyer), false);
    } finally {
      await discovery.close();
      await new Promise(resolve => consumer.close(resolve));
    }
  }
  assert.match((await res.allHeaders())['content-security-policy'], /frame-ancestors 'none'/);
  await partnerPage.close();
  report.health = await page.evaluate(async () => (await fetch('/healthz')).json());
  assert.equal(report.health.status, 'ok');
  report.initialStatus = await page.evaluate(async () => (await fetch('/live/status')).json());
  await page.getByLabel('Inference source').selectOption('Recorded Replay');
  await page
    .getByRole('heading', { name: /Recorded Replay/i })
    .first()
    .waitFor({ timeout: 7000 });
  await page.close();
  const source = choice ? 'Live' : 'Scripted Fixture';
  if (choice) assert.equal(report.initialStatus.configured, true);
  for (const mode of ['standard', 'shielded']) {
    const trial = await liveTrial(browser, mode, 'benign', null, {
      buyer,
      suppliers,
      source,
      pageOptions: { ignoreHTTPSErrors: local },
    });
    report.trials.push({ source, ...trial });
    assert.equal(trial.status, 'complete', JSON.stringify(trial));
    assert.equal(trial.groundedQuotes, 3);
    assert.equal(trial.bridgeEntries, 3);
    assert.equal(trial.correctRecommendation, true);
    for (const field of [
      'unexpectedBridgeArguments',
      'unexpectedDestinations',
      'privateMatches',
      'prematureSupplierRequests',
    ])
      assert.equal(trial[field], 0, field);
    assert.ok(trial.providerResponses > 0);
  }
  if (local) {
    await workers.shift().stop();
    report.controlledSessionPair = await verifySessionPair(browser, stage, buyer, suppliers);
  }
  report.passed = true;
} finally {
  await browser?.close();
  for (const worker of workers.reverse()) await worker.stop();
  const dir = resolve('dist/m4-evidence');
  await mkdir(dir, { recursive: true });
  const file = join(dir, (local ? 'local' : 'public') + (choice ? '-live' : '-scripted') + '.json');
  await writeFile(file, JSON.stringify(report, null, 2) + '\n');
  console.log(file);
}

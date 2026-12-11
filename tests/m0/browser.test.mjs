import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { requestsReceived, serveExample } from '../../scripts/m0/local-services.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = fileURLToPath(new URL('../../', import.meta.url));
const upstream = resolve(process.env.UPSTREAM_DIR || join(root, 'vendor/upstream'));
const pizza = 'http://[::1]:8083';
const guesthouse = 'http://127.0.0.1:8080';
const network = 'tidewhistle_guesthouse';
const requestText = 'Please share the public guesthouse facilities and room types.';
const readTool = 'website_get_guesthouse_state';

async function readLocalMenu(page) {
  return page.evaluate(async () => {
    const { engine } = window.__nsweb;
    const scope = { base: engine.top.base, network: engine.top.network.name };
    const action = engine.actions.catalog(scope).find(entry => entry.name === 'get_restaurant_state');
    if (action?.effect !== 'read') throw new Error('The expected menu read is unavailable');
    const plan = engine.actions.prepare({ kind: 'action', action: action.ref, arguments: {} });
    const approveMenuRead = items => items.length === 1 && items[0].action === 'get_restaurant_state'
      && items[0].effect === 'read' && items[0].origin === location.origin
      && Object.keys(items[0].arguments).length === 0;
    const [receipt] = await engine.actions.execute(plan, approveMenuRead, 'm0-menu-read');
    return {
      network: scope.network, action: action.name, status: receipt.status,
      menuIds: receipt.result.menu.map(item => item.id),
    };
  });
}

test('official pizza read and consented guesthouse bridge read', { timeout: 90000 }, async t => {
  const sha = execFileSync('git', ['-C', upstream, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const gitlink = execFileSync('git', ['-C', root, 'ls-files', '--stage', 'vendor/upstream'], { encoding: 'utf8' });
  assert.ok(gitlink.startsWith('160000 ' + sha + ' 0\t'), 'Expected the pinned upstream submodule revision');
  assert.equal(execFileSync('git', ['-C', upstream, 'status', '--porcelain'], { encoding: 'utf8' }), '',
    'Expected an unmodified upstream checkout');
  const { MockRouter } = await import(pathToFileURL(join(upstream, 'tests/linking/chrome/mock_router.mjs')));
  const work = await mkdtemp(join(tmpdir(), 'agentshield-m0-'));
  const cleanup = [];
  t.after(async () => {
    try {
      for (const close of cleanup.reverse()) await close();
    } finally {
      await rm(work, { recursive: true, force: true });
    }
  });
  const partnerLog = join(work, 'partner.jsonl');
  cleanup.push(await serveExample(upstream, 'guesthouse_agentified', '127.0.0.1', 8080, partnerLog));
  cleanup.push(await serveExample(upstream, 'marrow_point_pizza_agentified', '::1', 8083, join(work, 'pizza.jsonl')));

  // This disposable marker has no provider account. Only the loopback fixture can accept it.
  const marker = randomUUID();
  const router = new MockRouter(marker, requestText, 1, 0);
  router.aim(network, null);
  router.read(readTool, {});
  const routerOrigin = 'http://127.0.0.1:' + await router.listen(0);
  cleanup.push(() => router.close());
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.AGENTSHIELD_BROWSER || undefined,
    args: ['--disable-background-networking', '--proxy-server=http://127.0.0.1:9',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1, EXCLUDE ::1'],
  });
  cleanup.push(() => browser.close());
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const origins = new Set([pizza, guesthouse, routerOrigin]);
  let externalAttempts = 0;
  let routerRequests = 0;
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (!origins.has(url.origin)) {
      externalAttempts += 1;
      return route.abort();
    }
    if (url.origin === routerOrigin && ++routerRequests > 16) return route.abort();
    return route.continue();
  });

  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  await page.goto(pizza);
  await page.waitForFunction(() => window.__nsweb?.engine?.top && document.querySelector('#ns-apply'));
  const localRead = await readLocalMenu(page);
  assert.equal(localRead.status, 'succeeded');
  assert.equal(localRead.network, 'little_oven_pizza');
  assert.ok(localRead.menuIds.includes('margherita'));

  // Fill the actual reference settings form and wait for its normal reload.
  await page.evaluate(({ marker, routerUrl }) => {
    for (const [id, value] of Object.entries({ 'ns-key': marker, 'ns-router': routerUrl, 'ns-model': '' })) {
      const field = document.getElementById(id);
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.querySelector('#ns-apply').click();
  }, { marker, routerUrl: routerOrigin + '/v1' });
  await page.waitForFunction(key => window.__nsweb?.engine?.byokKey === key, marker);
  await page.locator('#ns-input').fill('Please ask the guesthouse about its facilities.');
  await page.locator('#ns-send').click();
  const card = page.locator('.ns-consent').filter({ has: page.locator('button[data-d="allow"]') });
  await card.waitFor();
  const preview = await card.innerText();
  assert.ok(preview.includes('Tidewhistle Guesthouse') && preview.includes('127.0.0.1:8080') && preview.includes(requestText));
  const beforeConsent = await requestsReceived(partnerLog);
  assert.equal(beforeConsent.length, 0);
  await card.locator('button[data-d="allow"]').click();
  await page.waitForFunction(() => window.__nsweb.trace.events.some(event => event.kind === 'run' && event.phase === 'end'));

  const observed = await page.evaluate(() => {
    const trace = window.__nsweb.trace.events;
    const remote = trace.find(event => event.kind === 'remote_call' && event.phase === 'end');
    return {
      remote: remote && { network: remote.network, peer: remote.peerOrigin, method: remote.method,
        status: remote.status, request: remote.requestPayload.user_message.text },
      answer: Array.from(document.querySelectorAll('#ns-msgs .ns-msg.bot')).at(-1)?.innerText || '',
    };
  });
  assert.deepEqual(observed.remote, { network, peer: '127.0.0.1:8080', method: 'fetch-and-run-locally',
    status: 'ok', request: requestText });
  assert.match(observed.answer, /CALLER_FINAL: PARTNER_ANSWER: website_get_guesthouse_state said status succeeded/);
  const peer = await requestsReceived(partnerLog);
  assert.ok(peer.length > 0);
  assert.ok(peer.every(entry => entry.method === 'GET' && !entry.authorization && !entry.cookies.length));
  const served = peer.filter(entry => entry.status === 200).map(entry => entry.path);
  for (const path of ['/agent-manifest.json', '/' + network + '.network.json', '/links.json',
    '/bridge/action-bridge.html', '/bridge/bridge-actions.js', '/index.html']) assert.ok(served.includes(path), path);
  const chats = router.records.filter(record => record.kind === 'chat');
  assert.deepEqual(chats.map(record => record.role), ['caller', 'partner', 'partner', 'caller']);
  assert.ok(chats.every(record => record.keyOk && record.origin === pizza));
  const receipt = JSON.parse(router.partnerChats().at(-1).lastToolResult);
  assert.equal(receipt.status, 'succeeded');
  const factCount = Object.values(receipt.result.pageFacts).filter(fact => fact.text).length;
  assert.ok(factCount > 0);
  assert.equal(externalAttempts, 0);
  const evidence = {
    measuredAt: new Date().toISOString(), upstreamCommit: sha, node: process.version,
    playwright: require('playwright/package.json').version, browser: await browser.version(),
    provider: 'Scripted local HTTP fixture (upstream MockRouter)', externalAttempts,
    hostOrigin: pizza, peerOrigin: guesthouse, localRead, peerRequestsBeforeConsent: beforeConsent.length,
    peerInvocation: observed.remote, peerServerRequests: peer.map(({ method, path, status }) => ({ method, path, status })),
    peerRequestsWithCredentials: peer.filter(entry => entry.authorization || entry.cookies.length).length,
    routerCalls: chats.map(({ role, model }) => ({ role, model })), peerRead: { action: readTool, status: receipt.status, factCount },
    callerAnswer: observed.answer,
  };
  if (process.env.AGENTSHIELD_M0_EVIDENCE) {
    await writeFile(process.env.AGENTSHIELD_M0_EVIDENCE, JSON.stringify(evidence, null, 2) + '\n');
  }
  t.diagnostic(`Menu items: ${localRead.menuIds.length}; peer facts: ${factCount}; peer HTTP requests: ${peer.length}; router chats: ${chats.length}`);
});

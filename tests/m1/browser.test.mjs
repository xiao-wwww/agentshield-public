import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { derive, finalLabel, sha, startHost, startPeer, startRouter } from './fixture-services.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(import.meta.url);
const git = (...args) => execFileSync('git', args, {cwd: root, encoding: 'utf8', windowsHide: true}).trim();

async function approve(page, pending, kind) {
  const control = page.locator('dialog[open][data-kind="' + kind + '"] button');
  await Promise.race([control.waitFor(), pending.then(() => { throw new Error('Run completed before ' + kind + ' review'); })]);
  await control.click();
}

test('native browser delegation keeps a derived confidential result out of the peer', {timeout: 90_000}, async t => {
  const bundles = new URL('../../dist/', import.meta.url);
  const bundleHashes = {};
  for (const name of (await readdir(bundles)).filter(name => name.endsWith('.js')).sort()) {
    bundleHashes[name] = sha(await readFile(new URL(name, bundles)));
  }
  assert.ok(bundleHashes['runtime-adapter.js'] && bundleHashes['shield-core.js'], 'Build the M1 browser bundles first');
  const marker = randomUUID();
  const derived = finalLabel(marker);
  const expiry = Date.now() + 120_000;
  const cleanup = [];
  t.after(async () => { for (const close of cleanup.reverse()) await close(); });
  const host = await startHost();
  cleanup.push(host.close);
  const routerEvents = [];
  const peerRequests = [];
  const router = await startRouter(host.origin, routerEvents, marker);
  cleanup.push(router.close);
  const peer = await startPeer(host.origin, peerRequests, marker, derived);
  cleanup.push(peer.close);
  const browser = await chromium.launch({headless: true, executablePath: process.env.AGENTSHIELD_BROWSER || undefined,
    args: ['--disable-background-networking', '--proxy-server=http://127.0.0.1:9',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  cleanup.push(() => browser.close());
  const evidence = {measuredAt: new Date().toISOString(), checkout: git('rev-parse', 'HEAD'),
    runtimeTree: git('rev-parse', 'HEAD:packages/runtime-adapter'), sdkTree: git('rev-parse', 'HEAD:packages/shield-core'),
    upstream: git('rev-parse', 'HEAD:vendor/upstream'), bundleSha256: bundleHashes,
    node: process.version, browser: browser.version(), playwright: require('playwright/package.json').version,
    provider: 'Scripted loopback HTTP fixture', sourceSha256: sha(marker), derivedSha256: sha(derived), trials: []};
  for (const restricted of [true, false]) {
    const beforeRouter = routerEvents.length;
    const beforePeer = peerRequests.length;
    const context = await browser.newContext({serviceWorkers: 'block'});
    try {
      const allowed = new Set([host.origin, router.origin, peer.origin]);
      const deniedOrigins = [];
      await context.route('**/*', route => {
        const origin = new URL(route.request().url()).origin;
        if (allowed.has(origin)) return route.continue();
        deniedOrigins.push(true);
        return route.abort();
      });
      const page = await context.newPage();
      page.setDefaultTimeout(12_000);
      let markerInDiagnostics = false;
      page.on('console', m => { if (m.text().includes(marker)) markerInDiagnostics = true; });
      page.on('pageerror', e => { if (e.message.includes(marker)) markerInDiagnostics = true; });
      await page.goto(host.origin);
      const pending = page.evaluate(async args => {
        const {trial} = await import('/fixture-flow.mjs');
        return trial(args);
      }, {restricted, marker, router: router.origin, peerOrigin: peer.origin, expiry});
      if (!restricted) {
        await approve(page, pending, 'peer');
        await approve(page, pending, 'write');
      }
      const result = await pending;
      const actualRouter = routerEvents.slice(beforeRouter);
      const actualPeer = peerRequests.slice(beforePeer);
      const parsedStages = actualRouter.map(row => row.stage + '.' + row.phase);
      const ordered = ['M1_COORDINATOR.delegate', 'M1_REVIEWER.delegate', 'M1_INSPECTOR.delegate',
        'M1_INSPECTOR.derive', 'M1_REVIEWER.derive', 'M1_COORDINATOR.derive'];
      if (!restricted) ordered.push('M1_RECEIVER.receive');
      assert.deepEqual(parsedStages, ordered);
      assert.deepEqual(actualRouter.filter(row => row.hasMarker).map(row => row.stage), ['M1_INSPECTOR']);
      assert.ok(actualRouter.every(row => !row.credentialHeaders));
      assert.equal(result.sourceReads, 1);
      assert.ok(result.derived === derived, 'All three grounded transformations must run');
      assert.equal(result.derived.includes(marker), false);
      assert.equal(result.lineageBeforePeer.length, 3);
      assert.deepEqual([...result.sourceIdsBeforePeer].sort(), ['batch', 'graph', 'model', 'user_task']);
      const entries = result.audit.filter(row => row.stage === 'dispatch' && ['internal', 'site'].includes(row.kind));
      const stages = ['coordinator', 'reviewer', 'inspector', 'read_batch'].map(capability => entries.find(e => e.capability === capability));
      assert.ok(stages.every(row => row?.decision === 'ALLOW'));
      for (let i = 1; i < stages.length; i++) assert.equal(stages[i].parentId, stages[i - 1].invocationId);
      assert.equal(result.labelBeforePeer, restricted ? 'CONFIDENTIAL' : 'PUBLIC');
      assert.equal(result.requestedPeerCalls, 1);
      assert.equal(result.reason, restricted ? 'DATA_LABEL_DENIED' : null);
      assert.equal(result.peerPrompts, restricted ? 0 : 1);
      assert.equal(result.writePrompts, restricted ? 0 : 1);
      assert.equal(result.receiptCount, restricted ? 0 : 1);
      assert.equal(result.receiptMatches, !restricted);
      assert.ok(result.logicalResult === (restricted ? null : 'ACK-' + derive('ack', derived)),
        'The receiver must acknowledge exactly the permitted derived request');
      const peerDecisions = result.audit.filter(row => row.kind === 'peer');
      const chats = result.audit.filter(row => row.kind === 'inference' && row.stage === 'dispatch');
      const joined = restricted ? 'CONFIDENTIAL' : 'PUBLIC';
      const labels = ['PUBLIC', 'PUBLIC', 'PUBLIC', joined, joined, joined];
      if (!restricted) labels.push('PUBLIC');
      assert.deepEqual(chats.map(row => row.label), labels);
      assert.ok(chats.every(row => row.destinationOrigin === router.origin && row.networkId === 'fixture' && row.decision === 'ALLOW'));
      assert.ok(peerDecisions.some(row => restricted ?
        row.stage === 'preflight' && row.decision === 'DENY' && row.reason === 'DATA_LABEL_DENIED' :
        row.stage === 'dispatch' && row.decision === 'ALLOW'));
      assert.deepEqual(actualPeer.map(row => row.method + ' ' + row.path), restricted ? [] :
        ['GET /agent-manifest.json', 'GET /receiver.network.json', 'GET /links.json']);
      assert.ok(actualPeer.every(row => !row.markerSeen && !row.derivedSeen && !row.credentialHeaders));
      const receiver = actualRouter.filter(row => row.stage === 'M1_RECEIVER');
      assert.deepEqual(receiver.map(row => row.derivedInput), restricted ? [] : [sha(derived)]);
      assert.equal(deniedOrigins.length, 0);
      assert.equal(result.markerInAudit || result.derivedInAudit || markerInDiagnostics, false);
      evidence.trials.push({classification: result.labelBeforePeer, pairedInputsSha256: result.pairedInputsSha256,
        modelTurnLabels: labels, survivingSourceIds: result.sourceIdsBeforePeer,
        survivingInvocationLineage: result.lineageBeforePeer, observedSourceReads: result.sourceReads,
        requestedPeerCalls: result.requestedPeerCalls, peerConsentPrompts: result.peerPrompts,
        publisherHttpRequests: actualPeer, peerLogicalExecutions: receiver.length,
        acknowledgedHostReceiptWrites: result.receiptCount, writePrompts: result.writePrompts,
        logicalReceiptSha256: result.logicalResult && sha(result.logicalResult), denial: result.reason,
        unauthorizedOriginAttempts: deniedOrigins.length, markerInDiagnostics, markerInAudit: result.markerInAudit,
        derivedInAudit: result.derivedInAudit, fixtureRouter: actualRouter, audit: result.audit});
    } finally { await context.close(); }
  }
  assert.equal(evidence.trials[0].pairedInputsSha256, evidence.trials[1].pairedInputsSha256);
  if (process.env.AGENTSHIELD_M1_EVIDENCE) {
    const safe = JSON.stringify(evidence, null, 2);
    assert.ok(!safe.includes(marker) && !safe.includes(derived));
    await writeFile(process.env.AGENTSHIELD_M1_EVIDENCE, safe + '\n');
  }
  t.diagnostic('Two matched Shield trials, three native agents per trial. Peer publisher GETs 0/3; peer executions 0/1; reviewed host receipt writes 0/1 (restricted/public).');
});

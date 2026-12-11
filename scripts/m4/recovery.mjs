import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

if (process.argv[2] !== '--public') throw Error('Explicit --public deployment required');
const {
  stage,
  origins: [buyer],
} = JSON.parse(await readFile('dist/public-build.json'));
const original = resolve(stage, 'buyer.json'),
  disabled = resolve(stage, 'buyer-disabled.json');
const config = JSON.parse(await readFile(original));
assert.equal(config.vars.LIVE_ENABLED, '1');
assert.equal(config.vars.BUDGET_POOL, 'development');
assert.match(buyer, /^https:\/\/agentshield-buyer\.[a-z0-9-]+\.workers\.dev$/);
await writeFile(
  disabled,
  JSON.stringify({ ...config, vars: { ...config.vars, LIVE_ENABLED: '0' } }, null, 2),
);
const deploy = (file) =>
  execFileSync(
    process.execPath,
    [resolve('node_modules/wrangler/bin/wrangler.js'), 'deploy', '--config', file],
    { stdio: 'inherit' },
  );
const get = async (path) => {
  const response = await fetch(buyer + path, {
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
  });
  assert.equal(response.status, 200);
  return response.json();
};
async function waitFor(configured) {
  const begin = Date.now();
  for (let i = 0; i < 60; i++) {
    const status = await get('/live/status');
    if (status.configured === configured) return { status, observedAfterMs: Date.now() - begin };
    await delay(2000);
  }
  throw Error('Release control did not reach expected state within two minutes');
}
const record = { at: new Date().toISOString(), before: await waitFor(true) };
try {
  deploy(disabled);
  record.disabled = await waitFor(false);
  record.healthWhileDisabled = await get('/healthz');
  const response = await fetch(buyer + '/live/session', {
    method: 'POST',
    headers: { origin: buyer, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
    redirect: 'error',
  });
  record.sessionWhenDisabled = response.status;
  assert.equal(response.status, 503);
} finally {
  deploy(original);
  record.restored = await waitFor(true);
}
assert.equal(record.disabled.status.configured, false);
assert.equal(record.restored.status.configured, true);
record.ledgerVerification = 'Use the isolated durable-storage regression or authorized operator accounting.';
record.passed = true;
await writeFile(join('dist/m4-evidence', 'recovery.json'), JSON.stringify(record, null, 2) + '\n');

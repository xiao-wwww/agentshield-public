import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const { stage, origins } = JSON.parse(await readFile('dist/public-build.json'));
const sites = ['buyer', 'northstar', 'meridian', 'atlas'];
const buyer = 'https://agentshield-buyer.biubiuyyds.workers.dev';
assert.deepEqual(
  origins,
  sites.map((site) => buyer.replace('-buyer.', '-' + site + '.')),
);
async function get(origin, path) {
  const url = new URL(path, origin);
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(55000) });
      assert.equal(response.status, 200, url.href);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      if (attempt === 3) throw new Error('Public file check failed for ' + url.href, { cause: error });
    }
  }
}
const state = async (path) => JSON.parse(await get(buyer, path));
const before = process.argv[2]
  ? JSON.parse((await readFile(process.argv[2], 'utf8')).replace(/^\uFEFF/, ''))
  : { at: new Date().toISOString(), health: await state('/healthz'), status: await state('/live/status') };
const digest = (data) => createHash('sha256').update(data).digest('hex');
const files = [];
for (const [i, site] of sites.entries()) {
  const root = join(stage, site);
  const paths = [
    'LICENSE',
    'NOTICE',
    'runtime/UPSTREAM-LICENSE.txt',
    'runtime/LICENSE.txt',
    'runtime/generated/agent-runner.bundle.js',
    'index.html',
  ];
  if (site === 'buyer')
    paths.push(
      'browser-licenses.txt',
      ...(await readdir(join(root, 'assets'))).map((name) => 'assets/' + name),
    );
  const checked = await Promise.all(
    paths.map(async (file) => {
      const path = file === 'index.html' ? '/' : '/' + file;
      const served = await get(origins[i], path);
      assert.equal(digest(served), digest(await readFile(join(root, file))), site + path);
      return { site, path, sha256: digest(served) };
    }),
  );
  files.push(...checked);
}
const health = await state('/healthz');
const status = await state('/live/status');
assert.deepEqual(health, before.health);
assert.deepEqual(status, before.status);
assert.equal(health.inferenceCalls, 0);
assert.equal(status.storage, 'ready');
assert.equal(status.conservativeNanoCny, undefined);
const report = { checkedAt: new Date().toISOString(), sites, before, after: { health, status }, files };
await writeFile('dist/m4-evidence/public-release.json', JSON.stringify(report, null, 2) + '\n');
console.log(files.length + ' served files match the staged release. Public health and availability verified.');

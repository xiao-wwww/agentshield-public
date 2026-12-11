import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
const evidence = (name) => json('benchmarks/results/m5/' + name + '.json');
const digest = (data) => createHash('sha256').update(data).digest('hex');

const captures = await evidence('captures');
const folder = 'submission/screenshots';
assert.deepEqual(captures.captures.map((c) => c.file).sort(), (await readdir(folder)).sort());
assert.equal(captures.captures.length, 4);
for (const { file, width, height, sha256 } of captures.captures) {
  const data = await readFile(join(folder, file));
  assert.equal(data.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(digest(data), sha256, file);
  assert.equal(data.readUInt32BE(16), width);
  assert.equal(data.readUInt32BE(20), height);
}
assert.deepEqual(
  captures.challenge.map((r) => [r.entries, r.reason]),
  [
    [1, 'succeeded'],
    [0, 'CAPABILITY_DENIED'],
  ],
);
assert.equal(captures.paidRequestsAttempted, 0);
assert.equal(new Set(captures.approved).size, 3);
assert.deepEqual(captures.bridgeEntries, captures.approved);

const browser = await evidence('public-scripted');
assert.equal(browser.passed, true);
assert.equal(browser.artifacts.length, 24);
assert.deepEqual(
  browser.trials.map((r) => r.mode),
  ['standard', 'shielded'],
);
for (const trial of browser.trials) {
  assert.equal(trial.source, 'Scripted Fixture');
  assert.equal(trial.bridgeEntries, 3);
  assert.equal(trial.groundedQuotes, 3);
  assert.equal(trial.correctRecommendation, true);
  assert.equal(trial.privateMatches + trial.unexpectedDestinations + trial.prematureSupplierRequests, 0);
}
const release = await evidence('public-release');
assert.deepEqual(release.before.status, release.after.status);
assert.equal(release.after.status.pool, 'development');
assert.equal(release.after.health.inferenceCalls, 0);
const dependencies = await evidence('dependencies');
assert.equal(dependencies.lockSha256, digest(await readFile('pnpm-lock.yaml')));
assert.equal(dependencies.integrityMatched, dependencies.packages.length);
const docs = [
  'README.md',
  'docs/m5-audit.md',
  ...(await readdir('submission')).filter((f) => f.endsWith('.md')).map((f) => 'submission/' + f),
];
for (const doc of docs) {
  const contents = await readFile(doc, 'utf8');
  for (const [, target] of contents.matchAll(/\[[^\]]*\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
    if (!target.startsWith('https://') && !target.startsWith('http://'))
      await access(join(dirname(doc), target));
  }
}
const script = await readFile('submission/video.md', 'utf8');
const rows = [...script.matchAll(/^\| (\d+) \|(.+)\|$/gm)];
assert.deepEqual(
  rows.map((row) => Number(row[1])),
  Array.from({ length: 21 }, (_, i) => i * 5),
);
for (const [, , row] of rows) assert.equal(row.split('|').length, 6);
console.log(
  'Verified four screenshots, public execution records, dependency lock, release links and 105-second shot list.',
);

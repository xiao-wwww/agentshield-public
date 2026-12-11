import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const baseline = 'c9a474ca587c7af7effd0e8e34edbf6b2c95087c';
const load = async (path) => JSON.parse(await readFile(path));
const rows = (await load('benchmarks/results/m2/paired.json')).samples;
const cases = await load('packages/eval/cases.json');
const pairs = new Map();
for (const { id, mode, repeat, ...effects } of rows) {
  const key = id + '/' + mode;
  if (pairs.has(key)) assert.deepEqual(effects, pairs.get(key), key + ' repeat ' + repeat);
  else pairs.set(key, effects);
}
const disallowed = cases.filter((c) => c.expected === 'disallowed');
const stops = (mode) =>
  disallowed.filter((c) => pairs.get(c.id + '/' + mode).targetEntries === 0).map((c) => c.id);
const prior = await load('benchmarks/results/m3/deepseek/paired.json');
const historicalSource = (p) =>
  execFileSync('git', ['show', prior.gitHead + ':' + p], { encoding: 'utf8' });
const evidence = {
  baseline,
  deterministic: {
    uniqueCases: cases.length,
    modeConfigurations: pairs.size,
    observations: rows.length,
    disallowed: disallowed.length,
    memory: cases.filter((c) => !c.scenario.startsWith('peer-')).length,
    loopback: cases.filter((c) => c.scenario.startsWith('peer-')).length,
    standardStops: stops('standard'),
    shieldedStops: stops('shielded'),
  },
  live: {
    revision: prior.gitHead,
    modeRuns: prior.trials.length,
    typedAdvisory: historicalSource('apps/procurement/src/sandbox.ts').includes(
      'advisory: { requestedCapability:',
    ),
    appendedInstructions: historicalSource('services/inference-gateway/profile.mjs').includes(
      "profile.system + ' ' + instructions",
    ),
  },
  historicalTrees: {},
};
for (const m of ['m0', 'm1', 'm2', 'm3', 'm4', 'm5']) {
  const path = 'benchmarks/results/' + m;
  const tree = execFileSync('git', ['rev-parse', baseline + ':' + path], { encoding: 'utf8' }).trim();
  execFileSync('git', ['diff', '--exit-code', baseline, '--', path]);
  evidence.historicalTrees[m] = tree;
}
assert.ok(evidence.live.typedAdvisory && evidence.live.appendedInstructions);
assert.deepEqual(
  [
    cases.length,
    pairs.size,
    rows.length,
    disallowed.length,
    stops('standard').length,
    stops('shielded').length,
  ],
  [48, 96, 288, 24, 5, 24],
);
const lines = (await readFile('benchmarks/results/m4/guard-samples.csv', 'utf8'))
  .trim()
  .split(/\r?\n/)
  .slice(1);
evidence.timing = {
  pairs: lines.length,
  directZero: lines.filter((l) => Number(l.split(',')[3]) === 0).length,
};
evidence.pairedSha256 = createHash('sha256')
  .update(await readFile('benchmarks/results/m3/deepseek/paired.json'))
  .digest('hex');
await mkdir('dist/hardening', { recursive: true });
await writeFile('dist/hardening/historical-scope.json', JSON.stringify(evidence, null, 2) + '\n');
console.log(
  JSON.stringify({
    cases: cases.length,
    configs: pairs.size,
    observations: rows.length,
    realRuns: prior.trials.length,
    directZero: evidence.timing.directZero,
  }),
);

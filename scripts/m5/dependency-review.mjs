import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Review every package key in the pinned pnpm v9 lock, including optional binaries for other platforms.
const lock = await readFile('pnpm-lock.yaml', 'utf8');
const section = lock.split(/^packages:\s*$/m)[1]?.split(/^snapshots:\s*$/m)[0];
assert.ok(section);
const entries = [...section.matchAll(/^  (\S.*?):\r?\n    resolution: \{integrity: ([^}]+)\}/gm)];
assert.equal(entries.length, section.split(/\r?\n/).filter((line) => /^  \S/.test(line)).length);
const { stage } = JSON.parse(await readFile('dist/public-build.json'));
const licenses = await readFile(join(stage, 'buyer/browser-licenses.txt'), 'utf8');
const bundled = new Set([...licenses.matchAll(/^## (\S+) - (\S+) \(/gm)].map((m) => m[1] + '@' + m[2]));
assert.ok(bundled.has('react-dom@19.3.1'));
const records = [];
async function inspect([, key, integrity]) {
  const spec = key.replace(/^'|'$/g, '');
  const split = spec.lastIndexOf('@'),
    name = spec.slice(0, split),
    version = spec.slice(split + 1);
  const response = await fetch(
    'https://registry.npmjs.org/' + encodeURIComponent(name) + '/' + encodeURIComponent(version),
    {
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    },
  );
  assert.ok(response.ok, 'Registry lookup failed for ' + spec);
  const data = await response.json();
  assert.equal(data.name, name);
  assert.equal(data.version, version);
  assert.equal(data.dist.integrity, integrity);
  assert.equal(typeof data.license, 'string', 'Missing license for ' + spec);
  return { name, version, license: data.license, buyerBundle: bundled.has(spec) };
}
for (let i = 0; i < entries.length; i += 8)
  records.push(...(await Promise.all(entries.slice(i, i + 8).map(inspect))));
assert.equal(records.filter((p) => p.buyerBundle).length, bundled.size);
const folder = 'benchmarks/results/m5';
await mkdir(folder, { recursive: true });
const report = {
  checkedAt: new Date().toISOString(),
  registry: 'https://registry.npmjs.org',
  lockSha256: createHash('sha256')
    .update(await readFile('pnpm-lock.yaml'))
    .digest('hex'),
  integrityMatched: records.length,
  buyerBundled: bundled.size,
  packages: records,
};
await writeFile(join(folder, 'dependencies.json'), JSON.stringify(report, null, 2) + '\n');
console.log(
  'Verified ' +
    records.length +
    ' package manifests and lockfile integrities; ' +
    bundled.size +
    ' buyer bundle packages.',
);

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { arch, cpus, platform, release } from 'node:os';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const evidence = process.argv.slice(2);
if (evidence.length && !(evidence.length === 1 && ['--evidence'].includes(evidence[0]))) {
  throw new Error('Usage: node scripts/bench-guard.mjs [--evidence]');
}
const modules = new Map();
const hashes = {};
// Compile only the actual browser SDK files. In-memory routing permits no external origin or model traffic.
for (const name of ['index', 'canonical', 'monitor', 'types']) {
  const source = await readFile(new URL('../packages/shield-core/src/' + name + '.ts', import.meta.url));
  hashes[name + '.ts'] = createHash('sha256').update(source).digest('hex');
  modules.set(
    '/' + name + '.js',
    ts.transpileModule(source.toString('utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    }).outputText,
  );
}
const options = { warmupPairs: 20, measuredPairs: 120, batchSize: 100 };
const browser = await chromium.launch({
  executablePath: process.env.AGENTSHIELD_BROWSER || undefined,
  headless: true,
  args: ['--disable-background-networking', '--proxy-server=http://127.0.0.1:9'],
});
const browserVersion = browser.version();
let observations;
try {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  const origin = 'http://127.0.0.1';
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin || (url.pathname !== '/' && !modules.has(url.pathname))) return route.abort();
    const document = url.pathname === '/';
    return route.fulfill({
      contentType: document ? 'text/html' : 'application/javascript',
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      },
      body: document ? '<!doctype html><title>Guard benchmark</title>' : modules.get(url.pathname),
    });
  });
  await page.goto(origin);
  observations = await page.evaluate(async ({ warmupPairs, measuredPairs, batchSize }) => {
    const { ShieldMonitor } = await import('/index.js');
    const results = [];
    for (const profile of ['public-read', 'conversation']) {
      const args =
        profile === 'public-read'
          ? { quantity: 100, ramGb: 16, deliveryDays: 30 }
          : {
              model: 'fixture',
              messages: Array.from({ length: 16 }, (_, i) => ({
                role: i % 2 ? 'assistant' : 'user',
                content: 'Public quote '.repeat(16),
              })),
            };
      const op = {
        kind: profile === 'public-read' ? 'site' : 'inference',
        destinationOrigin: 'https://supplier.example',
        networkId: 'quotes',
        capability: 'read',
        effect: 'read',
        args,
      };
      const target = {
        ...op,
        constraints: profile === 'public-read' ? args : { model: 'fixture' },
        variableArgs: profile === 'public-read' ? [] : ['messages'],
        expiresAt: Date.now() + 600000,
      };
      const grants =
        profile === 'public-read'
          ? [target]
          : [...Array.from({ length: 19 }, (_, i) => ({ ...target, capability: 'different' + i })), target];
      const monitor = new ShieldMonitor({
        sources: { form: { label: 'PUBLIC' } },
        userGrants: grants,
        destinationGrants: grants,
      });
      const context = monitor.fork(monitor.begin(['form']), grants);
      let entries = 0;
      const sink = (p) => {
        entries++;
        return p.capability;
      };
      const batch = (guarded) => {
        const start = performance.now();
        for (let n = 0; n < batchSize; n++) {
          if (guarded) {
            const result = monitor.guardDispatch(context, op, sink);
            if (result.decision !== 'ALLOW') throw Error('Denied benchmark');
          } else sink(op);
        }
        return (performance.now() - start) / batchSize;
      };
      const samples = [];
      for (let i = -warmupPairs; i < measuredPairs; i++) {
        const first = i % 2 === 0,
          a = batch(first),
          b = batch(!first);
        if (i >= 0) samples.push({ guard: first ? a : b, direct: first ? b : a });
      }
      if (entries !== 2 * (warmupPairs + measuredPairs) * batchSize)
        throw Error('Missing receiver entries');
      results.push({ profile, grantsPerLayer: grants.length, entries, samples });
    }
    return results;
  }, options);
} finally {
  await browser.close();
}
const directory = new URL('../benchmarks/results/v1.0.1/', import.meta.url);
const report = {
  measuredAt: new Date().toISOString(),
  unit: 'milliseconds per operation, averaged within batch',
  browserVersion,
  node: process.version,
  playwright: require('playwright/package.json').version,
  cpu: cpus()[0].model,
  logicalCPUs: cpus().length,
  platform: platform(),
  release: release(),
  arch: arch(),
  ...options,
  sourceSha256: hashes,
  profiles: observations.map(({ samples, ...rest }) => {
    const sorted = samples.map((s) => s.guard - s.direct).sort((a, b) => a - b);
    return {
      ...rest,
      medianAdditionalMs: (sorted[59] + sorted[60]) / 2,
      p95AdditionalMs: sorted[Math.ceil(sorted.length * 0.95) - 1],
    };
  }),
};
console.log(JSON.stringify(report, null, 2));
if (evidence.length) {
  await mkdir(directory, { recursive: true });
  await writeFile(
    new URL('batched-guard.json', directory),
    JSON.stringify({ report, observations }, null, 2) + '\n',
  );
}

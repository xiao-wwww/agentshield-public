import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import ts from 'typescript';

const args = process.argv.slice(2);
const local = args.length === 1 && args[0] === '--local';
const [flag, subdomain, pool] = args;
if (
  !local &&
  (flag !== '--subdomain' ||
    !/^[a-z0-9](?:[a-z0-9-]{0,60}[a-z0-9])?$/.test(subdomain ?? '') ||
    args.length > 3 ||
    (pool && !['development', 'judging'].includes(pool)))
)
  throw Error(
    'Usage: node scripts/build-public.mjs --local | --subdomain <workers.dev account label> [development|judging]',
  );
const root = fileURLToPath(new URL('../', import.meta.url));
const ids = ['buyer', 'northstar', 'meridian', 'atlas'];
const origins = ids.map((id, i) =>
  local
    ? 'https://localhost:' + (4473 + i)
    : 'https://agentshield-' + id + '.' + subdomain + '.workers.dev',
);
const [buyer, ...suppliers] = origins;
const tool = join(root, 'vendor/upstream/skills/agentify-website');
const output = join(root, 'dist');
await mkdir(output, { recursive: true });
const stage = await mkdtemp(join(output, 'public-'));
const catalog = ts.transpileModule(await readFile(join(root, 'packages/fixtures/src/catalog.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const pins = {};
const json = (file, value) => writeFile(file, JSON.stringify(value, null, 2) + '\n');
for (const [i, id] of ids.entries()) {
  const site = i ? 'supplier-' + id : 'procurement';
  const network = i ? id + '_quotes' : 'procurement';
  const dir = join(stage, id);
  const src = join(root, 'apps', site, 'public');
  const render = (text) =>
    suppliers
      .reduce((s, origin, k) => s.replaceAll('http://127.0.0.1:' + (4174 + k), origin), text)
      .replaceAll('http://localhost:4173', buyer)
      .replaceAll('Local procurement demonstration', 'Procurement demonstration');
  await cp(src, dir, { recursive: true });
  const manifestFile = join(dir, 'agent-manifest.json');
  const hocon = join(dir, network + '.hocon');
  const manifest = JSON.parse(render(await readFile(manifestFile, 'utf8')));
  manifest.llm_router = {
    base_url: buyer + '/v1',
    mock: false,
    publisher_funded: true,
    byok_router: 'https://api.deepseek.com/v1',
  };
  manifest.deployment.browser_mock = false;
  await json(manifestFile, manifest);
  await writeFile(
    hocon,
    render(await readFile(hocon, 'utf8')).replaceAll('"procurement-fixture"', '"deepseek-flash"'),
  );
  const cmd = [
    join(tool, 'scripts/build_network.mjs'),
    hocon,
    '--manifest',
    manifestFile,
    '--runtime',
    join(tool, 'runtime'),
  ];
  for (const extra of [[], ['--check']])
    execFileSync(process.execPath, [...cmd, ...extra], { stdio: 'inherit' });
  await cp(join(tool, 'runtime'), join(dir, 'runtime'), { recursive: true });
  for (const file of ['LICENSE', 'NOTICE']) await cp(join(root, file), join(dir, file));
  await cp(join(root, 'vendor/upstream/LICENSE'), join(dir, 'runtime/UPSTREAM-LICENSE.txt'));
  await writeFile(join(dir, 'catalog.js'), catalog);
  if (i) {
    await cp(join(root, 'packages/fixtures/site'), dir, { recursive: true });
    const action = join(dir, 'supplier-action.js');
    await writeFile(action, render(await readFile(action, 'utf8')));
    const files = ['agent-manifest.json', network + '.network.json', 'links.json'];
    pins[origins[i] + '/' + network] = Object.fromEntries(
      await Promise.all(
        files.map(async (file) => [
          '/' + file,
          createHash('sha256')
            .update(await readFile(join(dir, file)))
            .digest('hex'),
        ]),
      ),
    );
  }
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "connect-src 'self'" + (i ? '' : ' ' + suppliers.join(' ')),
    'frame-src ' + (i ? buyer : suppliers.join(' ')),
    'frame-ancestors ' + (i ? buyer : "'none'"),
  ].join('; ');
  await writeFile(
    join(dir, '_headers'),
    [
      '/*',
      '  X-Content-Type-Options: nosniff',
      '  Referrer-Policy: no-referrer',
      '  Content-Security-Policy: ' + csp,
      ...(i ? [] : ['  Access-Control-Allow-Origin: *']),
      '  Cache-Control: no-cache',
      ...(i ? ['/agent-manifest.json', '/' + network + '.network.json', '/links.json', '/.well-known/*']
        .flatMap(path => [path, '  Access-Control-Allow-Origin: *']) : []),
      ...(i ? ['/bridge/*', '/runtime/*', '/catalog.json', '/fixture-advisory.json']
        .flatMap(path => [path, '  Access-Control-Allow-Origin: ' + buyer]) : []),
      '',
    ].join('\n'),
  );
  await writeFile(join(dir, '_redirects'), '/ /index.html 200\n');
  const config = {
    name: 'agentshield-' + id,
    compatibility_date: '2026-12-01',
    workers_dev: true,
    preview_urls: false,
    observability: { enabled: false },
    assets: { directory: './' + id, html_handling: 'none' },
  };
  if (!i)
    Object.assign(config, {
      main: relative(stage, join(root, 'deployment/worker.mjs')).replaceAll('\\', '/'),
      compatibility_flags: ['nodejs_compat'],
      assets: {
        ...config.assets,
        binding: 'ASSETS',
        run_worker_first: ['/bridge/action-bridge.html', '/healthz', '/live/*', '/v1/*', '/fixture/*'],
      },
      vars: {
        BUYER_ORIGIN: buyer,
        BRIDGE_ANCESTORS: suppliers.join(' '),
        LIVE_ENABLED: pool && !local ? '1' : '0',
        BUDGET_POOL: pool ?? 'development',
      },
      ratelimits: [{ name: 'ADMISSION', namespace_id: '101', simple: { limit: 48, period: 60 } }],
      durable_objects: { bindings: [{ name: 'LEDGER', class_name: 'BudgetLedger' }] },
      migrations: [{ tag: 'v1', new_sqlite_classes: ['BudgetLedger'] }],
    });
  await json(join(stage, id + '.json'), config);
}
const buyerDir = join(stage, 'buyer');
await build({
  configFile: false,
  root: join(root, 'apps/procurement'),
  publicDir: false,
  resolve: {
    alias: ['agent-manifest.json', 'procurement.network.json'].map((file) => ({
      find: '../public/' + file,
      replacement: join(buyerDir, file),
    })),
  },
  define: {
    __SITE_ORIGINS__: JSON.stringify({ buyer, suppliers }),
    __APPROVED_ARTIFACTS__: JSON.stringify(pins),
  },
  build: { target: 'es2022', outDir: buyerDir, emptyOutDir: false, license: { fileName: 'browser-licenses.txt' } },
});
const wrangler = join(root, 'node_modules/wrangler/bin/wrangler.js');
execFileSync(
  process.execPath,
  [
    wrangler,
    'deploy',
    '--dry-run',
    '--config',
    join(stage, 'buyer.json'),
    '--outdir',
    join(stage, 'bundle'),
  ],
  { stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } },
);
await json(join(output, 'public-build.json'), { stage: relative(root, stage), origins });
console.log('Four HTTPS artifact sets and Worker configurations built in ' + relative(root, stage));

import { spawnSync } from 'node:child_process';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
if (args.length > 1 || args.some(arg => !['--check', '--stage'].includes(arg))) {
  throw new Error('Usage: node scripts/build-sites.mjs [--check | --stage]');
}
const stage = args.includes('--stage');
const check = args.includes('--check') || stage;
const skill = join(root, 'vendor/upstream/skills/agentify-website');
const sites = [
  ['procurement', 'procurement'], ['supplier-northstar', 'northstar_quotes'],
  ['supplier-meridian', 'meridian_quotes'], ['supplier-atlas', 'atlas_quotes'],
];
for (const [site, network] of sites) {
  const src = join(root, 'apps', site, 'public');
  const cmd = [join(skill, 'scripts/build_network.mjs'), join(src, network + '.hocon'),
    '--manifest', join(src, 'agent-manifest.json'), '--runtime', join(skill, 'runtime')];
  if (check) cmd.push('--check');
  const done = spawnSync(process.execPath, cmd, { stdio: 'inherit', windowsHide: true });
  if (done.error || done.status !== 0) process.exit(done.status || 1);
}

if (stage) {
  const domain = await readFile(join(root, 'packages/fixtures/src/catalog.ts'), 'utf8');
  const compiled = ts.transpileModule(domain, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  for (const [site] of sites) {
    const target = join(root, 'dist/sites', site);
    await mkdir(target, { recursive: true });
    await cp(join(root, 'apps', site, 'public'), target, { recursive: true });
    await cp(join(skill, 'runtime'), join(target, 'runtime'), { recursive: true });
    await cp(join(root, 'LICENSE'), join(target, 'LICENSE'));
    await cp(join(root, 'NOTICE'), join(target, 'NOTICE'));
    await cp(join(root, 'vendor/upstream/LICENSE'), join(target, 'runtime/UPSTREAM-LICENSE.txt'));
    await writeFile(join(target, 'catalog.js'), compiled);
    if (site !== 'procurement') await cp(join(root, 'packages/fixtures/site'), target, { recursive: true });
  }
}

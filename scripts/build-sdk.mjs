import { build } from 'vite';
import { cp, readdir, readFile, writeFile } from 'node:fs/promises';
for (const name of ['shield-core', 'runtime-adapter']) {
  const base = 'packages/' + name;
  const entries = { index: base + '/src/index.ts' };
  if (name === 'runtime-adapter') entries['public-read'] = base + '/examples/public-read.ts';
  await build({
    configFile: false,
    build: {
      outDir: base + '/dist',
      emptyOutDir: true,
      target: 'es2022',
      license: { fileName: 'third-party-licenses.txt' },
      lib: { entry: entries, formats: ['es'] },
      ...(name === 'runtime-adapter' && {
        rolldownOptions: {
          external: ['@agentshield/shield-core', 'zod'],
          output: { paths: { '@agentshield/shield-core': '@agentshield/shield-core/built' } },
        },
      }),
    },
  });
  await cp('dist/' + base + '/src', base + '/dist', { recursive: true });
  if (name === 'runtime-adapter') {
    await cp(base + '/src/upstream-peer.d.ts', base + '/dist/upstream-peer.d.ts');
    const index = base + '/dist/index.d.ts';
    await writeFile(
      index,
      '/// <reference path="./upstream-peer.d.ts" />\n' + (await readFile(index, 'utf8')),
    );
    const example = await readFile('dist/' + base + '/examples/public-read.d.ts', 'utf8');
    await writeFile(base + '/dist/public-read.d.ts', example.replaceAll('../src/', './'));
    // The adapter and its consumer must share the nominal Invocation and ShieldMonitor types.
    for (const file of await readdir(base + '/dist')) {
      if (!file.endsWith('.d.ts')) continue;
      const path = base + '/dist/' + file;
      const original = await readFile(path, 'utf8');
      const published = original.replace(/(['"])@agentshield\/shield-core\1/g, '$1@agentshield/shield-core/built$1');
      if (published !== original) await writeFile(path, published);
    }
  }
}

import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const pins = Object.fromEntries(
  ['northstar', 'meridian', 'atlas'].map((id, i) => {
    const network = id + '_quotes';
    const root = new URL('../supplier-' + id + '/public/', import.meta.url);
    const files = ['agent-manifest.json', network + '.network.json', 'links.json'];
    return [
      'http://127.0.0.1:' + (4174 + i) + '/' + network,
      Object.fromEntries(
        files.map((path) => [
          '/' + path,
          createHash('sha256')
            .update(readFileSync(new URL(path, root)))
            .digest('hex'),
        ]),
      ),
    ];
  }),
);
export default defineConfig({
  root: fileURLToPath(new URL('./', import.meta.url)),
  publicDir: false,
  define: { __APPROVED_ARTIFACTS__: JSON.stringify(pins) },
  build: {
    outDir: fileURLToPath(new URL('../../dist/sites/procurement/', import.meta.url)),
    emptyOutDir: false,
    license: { fileName: 'browser-licenses.txt' },
    target: 'es2022',
  },
});

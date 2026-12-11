import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const consumer = fileURLToPath(new URL('../apps/procurement/examples/compiled-sdk.mts', import.meta.url));
const run = args => execFileSync(process.execPath, args, { stdio: 'inherit', windowsHide: true });
run([tsc, '--noEmit', '--target', 'es2022', '--module', 'NodeNext', '--strict', '--types', 'node', consumer]);
run([consumer]);
console.log('Strict TypeScript and Node ESM consumer passed across both compiled packages.');

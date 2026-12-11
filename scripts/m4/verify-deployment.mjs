import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const { buyer, suppliers } = JSON.parse(
  readFileSync(new URL('../../deployment/public.json', import.meta.url)),
);
const match = /^https:\/\/agentshield-buyer\.([a-z0-9-]+)\.workers\.dev$/.exec(buyer);
assert.ok(match);
const run = (...args) => execFileSync(process.execPath, args, { stdio: 'inherit' });
run('scripts/build-public.mjs', '--subdomain', match[1]);
const { origins } = JSON.parse(readFileSync('dist/public-build.json'));
assert.deepEqual(origins, [buyer, ...suppliers.map((s) => s.origin)]);
run('scripts/m4/audit-assets.mjs');
run('vendor/upstream/skills/agentify-website/scripts/check_partner.mjs', buyer + '/procurement', '--origin', suppliers[0].origin);
for (const supplier of suppliers)
  run(
    'vendor/upstream/skills/agentify-website/scripts/check_partner.mjs',
    supplier.origin + '/' + supplier.network,
    '--origin',
    buyer,
  );
run('scripts/m4/verify-browser.mjs', '--public');

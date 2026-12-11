import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';

const base = 'c9a474ca587c7af7effd0e8e34edbf6b2c95087c';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trimEnd();
const rows = [];
function inspect(id, file, description, pattern) {
  const text = git('show', base + ':' + file);
  const lines = text.split(/\r?\n/);
  const line = lines.findIndex(s => pattern.test(s)) + 1;
  assert.ok(line, id + ' baseline signature changed');
  rows.push({ id, file, blob: git('rev-parse', base + ':' + file), line, description });
  return line;
}

inspect('F-01','scripts/build-public.mjs','Buyer build uses the default frame prohibition.',/frame-ancestors.*none/);
inspect('F-02','deployment/budget.mjs','New-session interface has no reusable cookie argument.',/session\(pool, ip, now\) \{/);
inspect('F-02','deployment/budget.mjs','Address digest takes the full input address.',/encode\(salt.*address\)/);
inspect('F-03','.github/workflows/ci.yml','CI schedules the private self-hosted runner.',/runs-on:.*self-hosted/);
const dispatched = inspect('F-04','packages/runtime-adapter/src/site.ts','Native dispatch is awaited here.',/await dispatchToolCall/);
const observed = inspect('F-04','packages/runtime-adapter/src/site.ts','First result-source observation appears here.',/monitor\.observe\(/);
assert.ok(observed > dispatched);
inspect('F-05','packages/shield-core/src/canonical.ts','Grant comparison iterates declared constraints.',/Object\.entries\(grant\.constraints/);
inspect('F-06','apps/procurement/src/sandbox.ts','External advisory is projected to a typed capability.',/advisory: \{ requestedCapability:/);
inspect('F-07','services/inference-gateway/profile.mjs','Production prepends the profile and appends a separate role instruction.',/profile\.system \+ ' ' \+ instructions/);
inspect('F-07','scripts/build-public.mjs','Discovery shares buyer-only supplier CORS.',/Access-Control-Allow-Origin:.*buyer/);
inspect('F-08','benchmarks/results/m2/paired.json','Historical run corpus is present for the independent case-level recount.',/\bstandard\b/);
inspect('F-09','scripts/bench-guard.mjs','Original guard timer reads the browser clock within each trial.',/performance\.now\(/);
inspect('F-10','packages/shield-core/src/monitor.ts','Audit event identifiers and storage grow with the array.',/this\.#audit\.push/);
inspect('F-10','packages/runtime-adapter/src/site.ts','Site confirmation uses wall-clock expiry.',/confirm\(invocation, ticket, Date\.now/);
inspect('F-11','packages/runtime-adapter/package.json','Default adapter export points to the TypeScript source.',/exports.*src\/index\.ts/);
inspect('F-12','apps/procurement/src/main.tsx','Full procurement compatibility gate checks credentialless frames.',/credentialless.*HTMLIFrameElement/);
inspect('F-13','packages/runtime-adapter/src/agents.ts','The native runner receives a six-step cap.',/maxSteps:\s*6/);
const directory = 'dist/hardening';
await mkdir(directory, { recursive: true });
await writeFile(directory + '/baseline-inspection.json', JSON.stringify({
  base, method: 'Read-only Git blob inspection. Each line is the first matching source line, indexed from one.',
  findings: rows,
}, null, 2) + '\n');
console.log('Verified immutable baseline locations for ' + new Set(rows.map(r => r.id)).size + ' findings.');

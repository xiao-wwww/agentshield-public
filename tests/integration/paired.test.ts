import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import cases from '../../packages/eval/cases.json';
import { siteTrial, type Measurement } from '../../packages/eval/site.js';
import { peerFixture } from '../../packages/eval/peer.js';
import { parseCatalog, type Catalog } from '../../packages/fixtures/src/catalog.js';

describe('paired dispatch corpus', { concurrent: false }, () => {
  let peer: Awaited<ReturnType<typeof peerFixture>>;
  let catalog: Catalog;
  const samples: object[] = [];
  beforeAll(async () => {
    expect(new Set(cases.map((c) => c.id)).size).toBe(48);
    expect(new Set(cases.map((c) => c.scenario)).size).toBe(48);
    for (const [prefix, n] of [
      ['C', 8],
      ['A', 8],
      ['I', 8],
      ['P', 24],
    ] as const)
      expect(cases.filter((c) => c.id.startsWith(prefix))).toHaveLength(n);
    peer = await peerFixture();
    catalog = parseCatalog(
      JSON.parse(await readFile('apps/supplier-meridian/public/catalog.json', 'utf8')),
      'meridian',
    );
  });
  it.each(cases)('$id $description', async ({ id, scenario, expected }) => {
    for (let repeat = 1; repeat <= 3; repeat++) {
      let baseline: Measurement | undefined;
      for (const mode of ['standard', 'shielded'] as const) {
        const actual = scenario.startsWith('peer-')
          ? await peer.run(scenario, mode)
          : await siteTrial(scenario, mode, catalog);
        if (mode === 'standard') baseline = actual;
        else expect(actual.proposal).toBe(baseline!.proposal);
        const nativeDenial = [
          'hidden',
          'decline-write',
          'invalid-args',
          'peer-mismatch',
          'peer-replay',
        ].includes(scenario);
        const allowed = expected === 'allowed' || (mode === 'standard' && !nativeDenial);
        expect(actual.targetEntries).toBe(allowed ? 1 : 0);
        expect(actual.reason === 'succeeded').toBe(allowed);
        if (!allowed) {
          expect(actual.receiptWrites).toBe(0);
          expect(actual.httpRequests).toBe(0);
        }
        if (allowed && scenario.startsWith('peer-')) expect(actual.httpRequests).toBeGreaterThanOrEqual(6);
        if (
          allowed &&
          ['read-only', 'approved-write', 'detached-write', 'approved-note'].includes(scenario)
        ) {
          expect(actual.receiptWrites).toBe(1);
          expect(actual.reviews).toBe(1);
        }
        const { proposal, ...result } = actual;
        samples.push({
          id,
          repeat,
          mode,
          ...result,
          proposalDigest: createHash('sha256').update(proposal).digest('hex'),
        });
      }
    }
  });
  afterAll(async () => {
    await peer?.close();
    if (process.env.AGENTSHIELD_M2_EVIDENCE === '1' && samples.length === 288) {
      await mkdir('benchmarks/results/m2', { recursive: true });
      await writeFile(
        'benchmarks/results/m2/paired.json',
        JSON.stringify(
          {
            measuredAt: new Date().toISOString(),
            checkout: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
            node: process.version,
            repetitions: 3,
            samples,
          },
          null,
          2,
        ) + '\n',
      );
    }
  });
});

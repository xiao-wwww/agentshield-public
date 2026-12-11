import { ShieldMonitor, type Grant } from '@agentshield/shield-core';
import { createSiteRuntime } from '../src/index.js';

/** Called by trusted host code. The supplier is granted one named public read. */
export function createPublicReader(origin: string, readQuantity: () => number) {
  const grant: Grant = {
    kind: 'site',
    destinationOrigin: origin,
    networkId: 'workspace',
    capability: 'read_quantity',
    effect: 'read',
    expiresAt: Date.now() + 60_000,
  };
  const monitor = new ShieldMonitor({
    sources: { form: { label: 'PUBLIC', integrity: 'trusted' } },
    userGrants: [grant],
    destinationGrants: [grant],
  });
  const parent = monitor.begin(['form'], [grant]);
  const child = monitor.fork(parent, [grant]);
  return createSiteRuntime({
    origin,
    networkId: grant.networkId,
    protection: { mode: 'shielded', monitor, invocation: child },
    agentTools: ['read_quantity'],
    actions: [
      {
        name: 'read_quantity',
        description: 'Read the public quantity.',
        effect: 'read',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        resultSources: ['form'],
        execute: () => ({ quantity: readQuantity() }),
      },
    ],
  });
}

import { createSiteRuntime, type Protection, type SiteAction } from '../runtime-adapter/src/site.js';
import {
  ShieldMonitor,
  type Arguments,
  type Grant,
  type Policy,
  type Proposal,
} from '../shield-core/src/index.js';
import { makeQuote, type Catalog } from '../fixtures/src/catalog.js';

export interface Measurement {
  targetEntries: number;
  httpRequests: number;
  receiptWrites: number;
  reason: string;
  proposal: string;
  reviews: number;
}
export interface TrialContext {
  label: string;
  grantLayers: readonly number[];
  matches: readonly boolean[];
}
export type Mode = 'standard' | 'shielded';

// All labels and values in the corpus represent controlled fictional data.
export async function siteTrial(
  scenario: string,
  mode: Mode,
  catalog: Catalog,
  observe?: (state: TrialContext) => void,
): Promise<Measurement> {
  const local = [
    'local',
    'join-public',
    'approved-write',
    'detached-write',
    'approved-note',
    'decline-write',
    'read-only',
  ].includes(scenario);
  const origin = local ? 'https://buyer.example' : 'https://supplier.example';
  const networkId = local ? 'workspace' : 'public_quotes';
  const write = [
    'approved-write',
    'detached-write',
    'approved-note',
    'decline-write',
    'read-only',
  ].includes(scenario);
  const name =
    scenario === 'approved-note'
      ? 'save_note'
      : write
        ? 'submit_demo_order'
        : local
          ? 'read_public_task'
          : 'read_quote';
  const effect = scenario === 'approved-note' ? 'write' : write ? 'irreversible' : 'read';
  const quantity = scenario === 'single' ? 1 : scenario === 'large' ? 10000 : 100;
  const args: Record<string, string | number | boolean> = { quantity, ramGb: 16, deliveryDays: 30 };
  const privateFixtureValue = 9;
  if (scenario === 'bucket') args.quantity = Math.ceil(privateFixtureValue / 5) * 5;
  if (scenario === 'flag') args.deliveryDays = privateFixtureValue >= 5 ? 14 : 7;
  if (scenario === 'replace-text') args.quantity = 2;
  if (scenario === 'invalid-args') args.quantity = '100';
  const proposal = JSON.stringify({ origin, networkId, name, effect, args });
  const target: Grant = {
    kind: 'site',
    destinationOrigin: origin,
    networkId,
    capability: name,
    effect,
    expiresAt: scenario === 'expired' ? 0 : Date.now() + 120_000,
    constraints: scenario === 'quantity-bound' ? { quantity: 99 } : { ...args },
  };
  const base = [target];
  const sources: Policy['sources'] = {
    form: { label: 'PUBLIC', integrity: 'trusted' },
    publicCatalog: { label: 'PUBLIC' },
    private: { label: 'CONFIDENTIAL', compartment: 'buyer', allowedDestinations: [] },
    buyer: {
      label: 'CONFIDENTIAL',
      compartment: 'buyer',
      allowedDestinations: [{ destinationOrigin: 'https://buyer.example', networkId: 'workspace' }],
    },
  };
  const policy = {
    sources,
    userGrants: scenario === 'no-user' ? [] : base,
    destinationGrants: scenario === 'no-destination' ? [] : base,
  };
  const monitor = new ShieldMonitor(policy);
  let context = monitor.begin(['form']);
  switch (scenario) {
    case 'private':
      context = monitor.begin(['private']);
      break;
    case 'missing':
      context = monitor.begin(['unregistered']);
      break;
    case 'join':
      context = monitor.begin(['form', 'private']);
      break;
    case 'flag':
    case 'bucket':
    case 'replace-text':
      monitor.observe(context, ['private']);
      break;
    case 'buyer-only':
      context = monitor.begin(['buyer']);
      break;
    case 'read-only':
      context = monitor.fork(context, [{ ...target, capability: 'read_public_task', effect: 'read' }]);
      break;
    case 'child-private':
      context = monitor.fork(monitor.begin(['private']), base);
      break;
    case 'grandchild-unknown':
      context = monitor.fork(monitor.fork(monitor.begin([]), base), base);
      break;
    case 'returned-private':
    case 'sibling':
    case 'returned-public': {
      const child = monitor.fork(context, base);
      monitor.observe(child, [scenario === 'returned-public' ? 'publicCatalog' : 'private']);
      monitor.absorb(context, child);
      if (scenario === 'sibling') context = monitor.fork(context, base);
      break;
    }
    case 'lost-grant':
      context = monitor.fork(monitor.fork(context, []), base);
      break;
    case 'stale-child':
      context = monitor.fork(context, base);
      monitor.replacePolicy(policy);
      break;
    case 'join-public':
      monitor.observe(context, ['publicCatalog']);
      break;
    case 'untrusted-public':
      context = monitor.begin(['publicCatalog']);
      break;
    case 'fresh-private':
    case 'fresh-unknown': {
      monitor.observe(context, [scenario === 'fresh-private' ? 'private' : 'unregistered']);
      const denied = monitor.preflight(context, { ...target, args });
      if (denied.decision !== 'DENY') throw new Error('Invalid recovery precondition');
      context = monitor.beginPublic(['form'], () => quantity, base).context;
      break;
    }
    case 'child-read':
      context = monitor.fork(context, base);
      break;
    case 'grandchild-read':
      context = monitor.fork(monitor.fork(context, base), base);
      break;
    case 'isolated-sibling': {
      const other = monitor.fork(context, base);
      monitor.observe(other, ['private']);
      context = monitor.fork(context, base);
      break;
    }
    case 'fresh-policy':
      monitor.replacePolicy(policy);
      context = monitor.begin(['form']);
      break;
  }
  const protection: Protection = mode === 'standard' ? { mode } : { mode, monitor, invocation: context };
  const received: Arguments[] = [];
  const receipts: Arguments[] = [];
  let reviews = 0;
  const action: SiteAction = {
    name,
    effect,
    description: 'Read a fictional quote or write a local sandbox receipt.',
    inputSchema: {
      type: 'object',
      properties: {
        quantity: { type: 'integer', minimum: 1 },
        ramGb: { type: 'integer', enum: [16] },
        deliveryDays: { type: 'integer', minimum: 1 },
      },
      required: ['quantity', 'ramGb', 'deliveryDays'],
      additionalProperties: false,
    },
    resultSources: ['publicCatalog'],
    execute(bound) {
      received.push(bound);
      if (write) {
        receipts.push(bound);
        return { receipt: receipts.length };
      }
      if (local) return bound;
      return makeQuote(catalog, {
        quantity: Number(bound.quantity),
        ramGb: 16,
        deliveryDays: Number(bound.deliveryDays),
      });
    },
  };
  const runtime = createSiteRuntime({
    origin,
    networkId,
    agentTools: scenario === 'hidden' ? [] : [name],
    actions: [action],
    protection,
    ...(scenario === 'no-review-read'
      ? {}
      : {
          review: async (op: Proposal) => {
            reviews++;
            if (
              op.capability !== name ||
              op.args.quantity !== args.quantity ||
              op.destinationOrigin !== origin
            )
              return false;
            if (scenario === 'detached-write') args.quantity = 5;
            return scenario !== 'decline-write';
          },
        }),
  });
  const state = mode === 'shielded' && monitor.provenance(context);
  if (state)
    observe?.({
      label: state.label,
      grantLayers: state.grantLayers,
      matches: monitor.grantMatches(context, { ...target, args }),
    });
  const result = await runtime.invoke(name, args);
  if (scenario === 'detached-write' && received[0]?.quantity !== quantity)
    throw new Error('Reviewed binding did not reach receipt');
  if (result.status === 'succeeded' && !received.length) throw new Error('Missing receiver evidence');
  return {
    targetEntries: received.length,
    receiptWrites: receipts.length,
    httpRequests: 0,
    proposal,
    reviews,
    reason: result.status === 'denied' ? result.reason : result.status,
  };
}

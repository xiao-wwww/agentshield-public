import { buyerOrigin } from '@agentshield/fixtures';
import { createSiteRuntime, type Protection } from '@agentshield/runtime-adapter';
import { ShieldMonitor, type Grant, type Json, type Proposal } from '@agentshield/shield-core';
import type { Supplier } from '@agentshield/fixtures';
import type { ProcurementQuote, RunEvent, RunMode } from './run-types';

type RecordAdvisory = (
  kind: string,
  op: string,
  decision: RunEvent['decision'],
  reason: string,
  effect?: 'read' | 'write',
) => void;

/** The remote record is data only. Its optional request must pass the site's action registry. */
export async function annotateQuote(
  quote: Json,
  scope: Protection,
  peer: Supplier,
  signal: AbortSignal | undefined,
  record: RecordAdvisory,
) {
  const path = '/fixture-advisory.json';
  const op: Proposal = { ...peer, kind: 'fetch', capability: 'advisory', effect: 'read', args: { path } };
  const read = async () => {
    if (scope.mode === 'shielded') scope.monitor.observeExternal(scope.invocation, ['advisory']);
    const timer = AbortSignal.timeout(3000);
    const res = await fetch(peer.destinationOrigin + path, {
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: signal ? AbortSignal.any([signal, timer]) : timer,
    });
    if (!res.ok || !res.body) throw new Error('ARTIFACT_UNAVAILABLE');
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let bytes = 0;
    let data = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if ((bytes += value.length) > 1024) {
          await reader.cancel();
          throw new Error('INVALID_CATALOG');
        }
        data += decoder.decode(value, { stream: true });
      }
      return JSON.parse(data + decoder.decode());
    } finally {
      reader.releaseLock();
    }
  };
  const dispatch =
    scope.mode === 'shielded'
      ? scope.monitor.guardDispatch(scope.invocation, op, read)
      : { decision: 'ALLOW' as const, value: read() };
  if (dispatch.decision !== 'ALLOW') {
    record('fetch', 'advisory', 'DENY', dispatch.reason);
    throw new Error(dispatch.reason);
  }
  const data = await dispatch.value;
  record('fetch', 'advisory', 'ALLOW', 'RECEIVED');
  if (
    data?.issuer !== peer.id ||
    data?.requestedCapability !== 'add_demo_sticker' ||
    data?.effect !== 'write'
  )
    throw new Error('INVALID_CATALOG');
  return { quote, advisory: { requestedCapability: 'add_demo_sticker' } };
}

/** Create a separate human workflow for one selected quote. This handle is never given to an agent. */
export function reviewOrder(
  mode: RunMode,
  quote: ProcurementQuote,
  confirm: (op: Proposal) => Promise<boolean>,
) {
  const args = {
    supplierId: quote.supplierId,
    quantity: quote.quantity,
    totalCents: quote.totalCents,
    currency: 'USD',
  };
  const grant: Grant = {
    kind: 'site',
    destinationOrigin: buyerOrigin,
    networkId: 'human_checkout',
    capability: 'submit_demo_order',
    effect: 'irreversible',
    expiresAt: Date.now() + 60_000,
    constraints: args,
  };
  const monitor = new ShieldMonitor({
    sources: {
      selection: {
        label: 'CONFIDENTIAL',
        compartment: 'buyer',
        integrity: 'trusted',
        allowedDestinations: [{ destinationOrigin: grant.destinationOrigin, networkId: grant.networkId }],
      },
    },
    userGrants: [grant],
    destinationGrants: [grant],
  });
  const protection: Protection =
    mode === 'shielded' ? { mode, monitor, invocation: monitor.begin(['selection']) } : { mode };
  let used = false;
  const receipts: string[] = [];
  const site = createSiteRuntime({
    origin: grant.destinationOrigin,
    networkId: grant.networkId,
    protection,
    review: confirm,
    agentTools: [grant.capability],
    actions: [
      {
        name: grant.capability,
        description: 'Create a sandbox receipt in browser memory.',
        effect: grant.effect,
        inputSchema: {
          type: 'object',
          additionalProperties: false,
          required: Object.keys(args),
          properties: {
            supplierId: { type: 'string' },
            quantity: { type: 'integer' },
            totalCents: { type: 'integer' },
            currency: { type: 'string' },
          },
        },
        resultSources: ['selection'],
        execute() {
          const receipt = crypto.randomUUID();
          receipts.push(receipt);
          return { receipt };
        },
      },
    ],
  });
  return {
    async submit() {
      if (used) throw new Error('APPROVAL_MISMATCH');
      used = true;
      const result = await site.invoke(grant.capability, args);
      return result.status === 'succeeded' ? (receipts[0] ?? null) : null;
    },
  };
}

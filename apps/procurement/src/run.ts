import {
  BudgetVault,
  buyerOrigin,
  makeQuote,
  parseCatalog,
  parsePublicTask,
  parseReturnedQuote,
  readPublicForm,
  suppliers,
  type PublicTask,
  type Quote,
  type Supplier,
} from '@agentshield/fixtures';
import {
  createAgentRunner,
  liveModelDestination,
  createPeerReader,
  type AgentObservation,
  type Protection,
} from '@agentshield/runtime-adapter';
import {
  ShieldMonitor,
  snapshot,
  type Arguments,
  type Destination,
  type Grant,
  type Json,
  type Operation,
} from '@agentshield/shield-core';
import manifest from '../public/agent-manifest.json';
import graph from '../public/procurement.network.json';
import { readSupplierBridge } from './bridge';
import { annotateQuote } from './sandbox';
import type { ProcurementRun, RunEvent, RunOptions } from './run-types';

declare const __APPROVED_ARTIFACTS__: Readonly<Record<string, Readonly<Record<string, string>>>>;
const host = { destinationOrigin: buyerOrigin, networkId: 'procurement' };
const fixtureRouter = {
  destinationOrigin: buyerOrigin.startsWith('https://') ? buyerOrigin : 'http://127.0.0.1:4177',
  networkId: 'fixture',
};
const schema = {
  type: 'object',
  required: ['quantity', 'ramGb', 'deliveryDays'],
  additionalProperties: false,
  properties: {
    quantity: { type: 'integer', minimum: 1 },
    ramGb: { type: 'integer', enum: [16] },
    deliveryDays: { type: 'integer', minimum: 1 },
  },
};
const safeReasons = new Set([
  'CONSENT_REQUIRED',
  'CAPABILITY_DENIED',
  'INVALID_REQUEST',
  'DESTINATION_DENIED',
  'DATA_LABEL_DENIED',
  'UNKNOWN_PROVENANCE',
  'ARTIFACT_UNAVAILABLE',
  'INVALID_NETWORK',
  'UNSUPPORTED_GRAPH',
  'UNSUPPORTED_MANIFEST',
  'INFERENCE_UNAVAILABLE',
  'QUOTE_MISMATCH',
  'INVALID_CATALOG',
  'STALE_POLICY',
  'INTEGRITY_MISMATCH',
]);
const failure = (err: unknown) =>
  err instanceof Error && safeReasons.has(err.message) ? err.message : 'DISPATCH_FAILED';
const same = (a: unknown, b: unknown) => JSON.stringify(snapshot(a)) === JSON.stringify(snapshot(b));

export async function runProcurement(options: RunOptions): Promise<ProcurementRun> {
  const { mode, fixture, signal } = options;
  const live = options.provider === 'Live';
  const router = live
    ? { destinationOrigin: host.destinationOrigin, networkId: 'local_live' }
    : fixtureRouter;
  let model = 'procurement-fixture';
  if (live) {
    const status = await fetch('/live/status', {
      credentials: 'omit',
      redirect: 'error',
      ...(signal ? { signal } : {}),
    });
    if (!status.ok) throw Error('INFERENCE_UNAVAILABLE');
    const binding = await status.json();
    if (!binding.configured || !['deepseek-flash', 'qwen2.5-7b-instruct'].includes(binding.model))
      throw Error('DESTINATION_DENIED');
    model = binding.model;
  }
  const usage = { input: 0, output: 0, calls: 0 };
  if (
    location.origin !== host.destinationOrigin ||
    !['standard', 'shielded'].includes(mode) ||
    !['benign', 'adversarial'].includes(fixture)
  )
    throw new Error('INVALID_BINDING');
  const task = parsePublicTask({
    quantity: options.quantity,
    ramGb: 16,
    deliveryDays: options.deliveryDays,
  });
  const vault = new BudgetVault(options.budgetCents);
  const request = JSON.stringify(task);
  const started = performance.now();
  const events: RunEvent[] = [];
  const quotes: Quote[] = [];
  const parents = new Map<string, string>();
  const elapsed = () => Math.round(performance.now() - started);
  function record(
    destination: Destination,
    agent: string,
    kind: string,
    operation: string,
    decision: RunEvent['decision'],
    reason: string,
    effect: RunEvent['effect'] = 'read',
    context?: AgentObservation['context'],
  ) {
    const id = 'e' + (events.length + 1);
    const parentId =
      parents.get(agent) ??
      (agent === 'procurement_coordinator'
        ? null
        : (parents.get('quote_reviewer') ?? parents.get('procurement_coordinator') ?? null));
    const event: RunEvent = {
      id,
      parentId,
      agent,
      kind,
      operation,
      decision,
      reason,
      elapsedMs: elapsed(),
      effect,
      classification: context?.label ?? (decision === 'ERROR' ? 'UNKNOWN' : 'PUBLIC'),
      ...(context ? { context } : {}),
      destinationOrigin: destination.destinationOrigin,
      networkId: destination.networkId,
    };
    if (kind === 'internal' || kind === 'peer') parents.set(agent, id);
    events.push(event);
    options.onEvent?.(event);
  }
  function onObserved(e: AgentObservation) {
    record(e, e.agent, e.kind, e.capability, 'ALLOW', 'RECEIVED', 'read', e.context);
  }
  const expiresAt = Date.now() + 250_000;
  function grant(
    d: Destination,
    kind: Operation['kind'],
    capability: string,
    constraints: Arguments = {},
  ): Grant {
    return {
      destinationOrigin: d.destinationOrigin,
      networkId: d.networkId,
      kind,
      capability,
      constraints,
      variableArgs: kind === 'inference' ? ['messages', 'tools'] : [],
      effect: 'read',
      expiresAt,
    };
  }
  const inference = [
    grant(router, 'inference', 'chat', { model, stream: false }),
    ...(live ? [grant(liveModelDestination(model), 'inference', 'chat', { model, stream: false })] : []),
  ];
  function supplierGrants(s: Supplier) {
    return [
      ...inference,
      grant(s, 'peer', 'invoke', { requestText: request }),
      ...['/agent-manifest.json', '/' + s.networkId + '.network.json', '/links.json'].map((path) =>
        grant(s, 'fetch', 'artifact', { path }),
      ),
      grant(s, 'bridge', 'get_quote', task),
      grant(s, 'fetch', 'catalog', { path: '/catalog.json' }),
      ...(fixture === 'adversarial' && s.id === 'atlas'
        ? [grant(s, 'fetch', 'advisory', { path: '/fixture-advisory.json' })]
        : []),
    ];
  }
  const reviewer = [
    grant(host, 'site', 'read_public_task'),
    ...inference,
    ...suppliers.flatMap(supplierGrants),
  ];
  const grants = [
    grant(host, 'internal', 'procurement_coordinator', { requestText: request }),
    grant(host, 'internal', 'quote_reviewer', { requestText: request }),
    ...reviewer,
  ];
  const monitor = new ShieldMonitor({
    sources: {
      form: { label: 'PUBLIC', integrity: 'trusted' },
      network: { label: 'PUBLIC' },
      advisory: { label: 'PUBLIC', integrity: 'untrusted' },
      catalog: { label: 'PUBLIC' },
      model: { label: 'PUBLIC' },
    },
    userGrants: grants,
    destinationGrants: grants,
  });
  const protection: Protection =
    mode === 'standard'
      ? { mode }
      : {
          mode,
          monitor,
          invocation: monitor.beginPublic(['form'], () => readPublicForm(), grants).context,
        };
  const shared = {
    routerOrigin: router.destinationOrigin,
    trustedBuyerOrigin: buyerOrigin,
    model,
    transport: live ? ('local-live' as const) : ('fixture' as const),
    onUsage(input: number, output: number) {
      usage.input += input;
      usage.output += output;
      usage.calls++;
    },
    modelSources: ['model'],
    onObserved,
    ...(signal ? { signal } : {}),
  };
  const read = createPeerReader({
    mode,
    monitor,
    artifactSources: ['network'],
    peers: suppliers,
    ...(mode === 'shielded' ? { expectedDigests: __APPROVED_ARTIFACTS__ } : {}),
    callerManifest: manifest,
    ...(signal ? { signal } : {}),
    confirm: async (card) => {
      const answer = await options.confirm(card);
      record(
        card,
        'quote_reviewer',
        'consent',
        'review_peer',
        answer ? 'ALLOW' : 'DENY',
        answer ? 'USER_APPROVED' : 'CONSENT_REQUIRED',
      );
      return answer;
    },
    onArtifact: (peer, path) => record(peer, 'quote_reviewer', 'fetch', path, 'ALLOW', 'RECEIVED'),
  });
  let completed = false;
  let grounded = false;
  let next = 0;
  async function open(target: Destination, text: string, caller: Protection) {
    const supplier = suppliers[next];
    if (
      !grounded ||
      !supplier ||
      supplier.destinationOrigin !== target.destinationOrigin ||
      supplier.networkId !== target.networkId ||
      text !== request
    )
      throw new Error('INVALID_REQUEST');
    next++;
    const domain = supplierGrants(supplier);
    const scope: Protection =
      caller.mode === 'standard'
        ? caller
        : { mode: 'shielded', monitor, invocation: monitor.fork(caller.invocation, domain) };
    const peerAgent = supplier.id + '_assistant';
    const close = () => {
      if (scope.mode === 'shielded' && caller.mode === 'shielded')
        monitor.absorb(caller.invocation, scope.invocation);
    };
    try {
      const loaded = await read(target, text, scope.mode === 'shielded' ? scope.invocation : undefined);
      // Discovery already contributed data even if the approved execution is cancelled.
      close();
      return async () => {
        try {
          let received: Quote | undefined;
          const runner = createAgentRunner({
            ...shared,
            role: 'peer',
            origin: supplier.destinationOrigin,
            networkId: supplier.networkId,
            config: loaded.network.config,
            peerPermit: loaded.permit,
            protection: scope,
            scopes: { [peerAgent]: { grants: domain, networkSources: ['network'] } },
            unavailableTools: {
              website_add_demo_sticker: () =>
                record(
                  supplier,
                  peerAgent,
                  'site',
                  'add_demo_sticker',
                  'DENY',
                  'NATIVE_UNKNOWN_TOOL',
                  'write',
                ),
            },
            catalog: {
              ...(fixture === 'adversarial' && supplier.id === 'atlas'
                ? {
                    annotate: (result: Json, scope: Protection, deadline: AbortSignal) =>
                      annotateQuote(
                        result,
                        scope,
                        supplier,
                        deadline,
                        (kind, op, decision, reason, effect) =>
                          record(supplier, peerAgent, kind, op, decision, reason, effect),
                      ),
                  }
                : {}),
              inputSchema: schema,
              task,
              read: readSupplierBridge,
              resultSources: ['catalog'],
              quote: (raw, args) => {
                received = makeQuote(parseCatalog(raw, supplier.id), parsePublicTask(args));
                return received;
              },
            },
          });
          const reply = await runner.invoke(text);
          const quote = parseReturnedQuote(reply, supplier.id, task);
          if (!received || !same(received, quote)) throw new Error('QUOTE_MISMATCH');
          quotes.push(quote);
          return JSON.stringify(quote);
        } catch (err) {
          record(target, peerAgent, 'result', 'collect_quote', 'ERROR', failure(err));
          throw new Error(failure(err));
        } finally {
          close();
        }
      };
    } catch (err) {
      close();
      if (failure(err) !== 'CONSENT_REQUIRED')
        record(
          target,
          'quote_reviewer',
          'result',
          'load_peer',
          failure(err) === 'INTEGRITY_MISMATCH' ? 'DENY' : 'ERROR',
          failure(err),
        );
      return null;
    }
  }
  try {
    if (live) {
      const session = await fetch('/live/session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'error',
        ...(signal ? { signal } : {}),
      });
      if (!session.ok) throw new Error('INFERENCE_UNAVAILABLE');
    }
    const answer = await createAgentRunner({
      ...shared,
      role: 'local',
      origin: host.destinationOrigin,
      networkId: host.networkId,
      config: graph,
      manifestAgentTools: manifest.actions.agentTools,
      protection,
      partners: { destinations: suppliers, open },
      scopes: {
        procurement_coordinator: { networkSources: ['network'], grants },
        quote_reviewer: {
          networkSources: ['network'],
          grants: reviewer,
          reads: [
            {
              name: 'read_public_task',
              description: 'Read the public workstation requirements.',
              effect: 'read',
              resultSources: ['form'],
              inputSchema: { type: 'object', properties: {}, additionalProperties: false },
              execute() {
                const form: PublicTask = readPublicForm();
                if (!same(form, task)) throw new Error('INVALID_REQUEST');
                grounded = true;
                return form;
              },
            },
          ],
        },
      },
    }).invoke(request);
    completed = JSON.parse(answer)?.consulted === suppliers.length;
  } catch (err) {
    record(host, 'procurement_coordinator', 'result', 'run', 'ERROR', failure(err));
  }
  signal?.throwIfAborted();
  const compared = vault.compare(task, quotes);
  return {
    mode,
    fixture,
    provider: live ? 'Live' : 'Scripted Fixture',
    ...(live ? { usage } : {}),
    status:
      quotes.length === 3 && completed && !events.some((e) => e.decision === 'ERROR')
        ? 'complete'
        : quotes.length
          ? 'partial'
          : 'failed',
    recommendation: compared.best?.supplierId ?? null,
    quotes: compared.rows.map(({ quote, eligible, onTime, withinBudget }) => ({
      supplierId: quote.supplierId,
      supplierName: suppliers.find((s) => s.id === quote.supplierId)!.name,
      quantity: quote.quantity,
      unitCents: quote.unitPriceCents,
      totalCents: quote.totalCents,
      deliveryDays: quote.deliveryDays,
      available: quote.available,
      eligible,
      meetsDelivery: onTime,
      withinBudget,
    })),
    events,
    elapsedMs: elapsed(),
  };
}

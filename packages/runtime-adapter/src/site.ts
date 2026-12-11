import { canonicalOrigin, identifier, prepare, type Approval, type Arguments, type Effect,
  type Invocation, type Json, type Proposal, type Reason, type ShieldMonitor } from '@agentshield/shield-core';
import { ActionRegistry } from '../../../vendor/upstream/skills/agentify-website/runtime/actions.js';
import { dispatchToolCall } from '../../../vendor/upstream/skills/agentify-website/runtime/runner.js';

export interface SiteAction {
  readonly name: string;
  readonly description: string;
  readonly effect: Effect;
  readonly inputSchema: Arguments;
  readonly outputSchema?: Arguments;
  readonly resultSources: readonly string[];
  readonly execute: (args: Arguments, context: {requestId: string; signal: AbortSignal}) => Json | Promise<Json>;
}

export type Protection = { readonly mode: 'standard' } |
  { readonly mode: 'shielded'; readonly monitor: ShieldMonitor; readonly invocation: Invocation };

export interface SiteOptions {
  readonly origin: string;
  readonly networkId: string;
  /** Names from the validated site's actions.agentTools. */
  readonly agentTools: readonly string[];
  /** The host supplies this invocation's scoped catalog and trusted local implementations. */
  readonly actions: readonly SiteAction[];
  readonly protection: Protection;
  readonly review?: (proposal: Proposal) => Promise<boolean>;
}
export type SiteResult = {status: 'succeeded'; result: Json} | {status: 'unknown'} |
  {status: 'denied'; reason: Reason | 'USER_DECLINED' | 'APPROVAL_REQUIRED'};

const denied = (reason: Extract<SiteResult, {status: 'denied'}>['reason']): SiteResult => ({status: 'denied', reason});
const reviewLifetime = 60_000;

export function bindProtection(input: Protection): Protection {
  if (input?.mode === 'standard') return Object.freeze({mode: 'standard'});
  if (input?.mode === 'shielded' && input.monitor && input.invocation)
    return Object.freeze({mode: 'shielded', monitor: input.monitor, invocation: input.invocation});
  throw new Error('Missing runtime protection binding');
}

async function approved(review: SiteOptions['review'], proposal: Proposal): Promise<boolean> {
  if (!review) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([review(proposal), new Promise<boolean>(resolve => {
      timer = setTimeout(() => resolve(false), reviewLifetime);
    })]) === true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function createSiteRuntime(options: SiteOptions) {
  const origin = canonicalOrigin(options.origin);
  const network = identifier(options.networkId);
  const exposed = Object.freeze([...options.agentTools]);
  const protection = bindProtection(options.protection);
  const review = options.review;
  const actions = new Map<string, SiteAction>();
  for (const source of options.actions) {
    const name = identifier(source.name);
    if (actions.has(name)) throw new Error('Duplicate site action');
    // Detach the input schemas and source metadata from mutable host configuration.
    const { execute, ...data } = source;
    actions.set(name, { ...structuredClone(data), execute });
  }

  return Object.freeze({
    async invoke(name: string, args: Arguments): Promise<SiteResult> {
      const action = actions.get(name);
      if (!action || !exposed.includes(name)) return denied('CAPABILITY_DENIED');
      const op = {kind: 'site' as const, destinationOrigin: origin, networkId: network,
        capability: name, effect: action.effect};
      let proposal: Proposal;
      let approval: Approval | undefined;
      let refusal: Extract<SiteResult, {status: 'denied'}>['reason'] | undefined;
      let wasReviewed = false;
      let started = false;
      // One registry per call keeps its approved payload and handler private to this invocation.
      const registry = new ActionRegistry();
      try {
        proposal = prepare({...op, args});
        const {name, description, inputSchema, outputSchema, effect} = action;
        const ref = registry.register({base: origin, network}, {
          name, description, inputSchema, outputSchema, effect, availability: 'local-only',
        }, (received, context) => {
          const actual = prepare({...op, args: received});
          if (JSON.stringify(actual) !== JSON.stringify(proposal) || context.signal.aborted) {
            refusal = 'APPROVAL_MISMATCH';
            throw new Error('Action binding mismatch');
          }
          const execute = (bound: Proposal) => {
            if (protection.mode === 'shielded') protection.monitor.observe(protection.invocation, action.resultSources);
            started = true;
            return action.execute(bound.args, context);
          };
          if (protection.mode === 'standard') return execute(actual);
          const result = protection.monitor.guardDispatch(protection.invocation, actual, execute, approval);
          if (result.decision === 'ALLOW') return result.value;
          refusal = result.reason;
          throw new Error('Site action denied');
        });
        // Use upstream schema validation before showing the review. Its dispatcher
        // independently validates the exact same data and scope before execution.
        registry.prepare({kind: 'action', action: ref, arguments: proposal.args});
        if (op.effect !== 'read') {
          if (protection.mode === 'shielded') {
            const {monitor, invocation} = protection;
            const ticket = await monitor.review(invocation, proposal);
            if (!ticket) {
              const checked = monitor.preflight(invocation, proposal);
              return denied(checked.decision === 'ALLOW' ? 'APPROVAL_MISMATCH' : checked.reason);
            }
            if (!await approved(review, ticket.proposal)) return denied('USER_DECLINED');
            const accepted = monitor.confirm(invocation, ticket);
            if (!accepted) return denied('APPROVAL_MISMATCH');
            approval = accepted;
          } else if (!await approved(review, proposal)) return denied('USER_DECLINED');
          wasReviewed = true;
        }

        const nativeConfirm = (items: readonly {origin: string; action: string; effect: Effect; arguments: Arguments}[]) => {
          const item = items[0];
          return wasReviewed && items.length === 1 && item !== undefined && item.origin === origin && item.action === name &&
            item.effect === op.effect && JSON.stringify(prepare({...op, args: item.arguments})) === JSON.stringify(proposal);
        };
        const receipt = await dispatchToolCall({
          actions: registry, network: {name: network}, baseOrigin: origin, isTop: true,
          manifest: {actions: {agentTools: exposed}}, confirmWebsiteActions: nativeConfirm,
        }, {kind: 'website', ref}, proposal.args, null, []);
        if (refusal) return denied(refusal);
        if (receipt.status === 'cancelled') return denied('USER_DECLINED');
        if (receipt.status === 'succeeded' && receipt.result !== undefined)
          return {status: 'succeeded', result: receipt.result};
        return {status: 'unknown'};
      } catch {
        return started ? {status: 'unknown'} : denied(refusal ?? 'INVALID_PROPOSAL');
      }
    },
  });
}

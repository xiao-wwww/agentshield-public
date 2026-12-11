import { copyGrant, destination, grantsMatch, identifier, prepare, snapshot } from './canonical.js';
import type { Approval, AuditEvent, Classification, Decision, Destination, DispatchResult, Grant, Invocation,
  Json, Policy, Proposal, Reason, Review, Source } from './types.js';

interface State {
  id: string;
  parent: State | null;
  version: number;
  layers: readonly (readonly Grant[])[];
  sources: Set<string>;
  lineage: Set<string>;
  unknown: boolean;
  external: boolean;
}
interface PolicySnapshot {
  sources: Map<string, Source>;
  user: readonly Grant[];
  destinations: readonly Grant[];
}
interface Reviewed {
  state: State;
  canonical: string;
  expiresAt: number;
}
const deny = (reason: Reason) => ({ decision: 'DENY', reason } as const);
const maxReviewMs = 5 * 60_000;
function policySnapshot(policy: Policy): PolicySnapshot {
  const sources = new Map<string, Source>();
  for (const [id, source] of Object.entries(policy.sources)) {
    identifier(id);
    const integrity = source.integrity ?? 'untrusted';
    if (integrity !== 'trusted' && integrity !== 'untrusted') throw new Error('Invalid source integrity');
    if (source.label === 'CONFIDENTIAL') {
      sources.set(id, { label: source.label, integrity, compartment: identifier(source.compartment),
        allowedDestinations: source.allowedDestinations.map(destination) });
    } else if (source.label === 'PUBLIC' || source.label === 'UNKNOWN') {
      sources.set(id, { label: source.label, integrity });
    } else throw new Error('Invalid source label');
  }
  return { sources, user: policy.userGrants.map(copyGrant), destinations: policy.destinationGrants.map(copyGrant) };
}

function sameDestination(left: Destination, right: Destination): boolean {
  return left.destinationOrigin === right.destinationOrigin && left.networkId === right.networkId;
}

export class DispatchError extends Error {
  readonly effectState = 'unknown';
  constructor() { super('DISPATCH_FAILED'); }
}

/** Keep this host authority and every context handle outside model-visible or peer-controlled state. */
export class ShieldMonitor {
  readonly #sessionId = crypto.randomUUID();
  #version = 1;
  #policy: PolicySnapshot;
  readonly #contexts = new WeakMap<Invocation, State>();
  readonly #reviews = new WeakMap<Review, Reviewed>();
  readonly #approvals = new WeakMap<Approval, Reviewed>();
  readonly #audit: AuditEvent[] = [];
  #nextAuditId = 1;
  #auditStart = 0;
  readonly #auditLimit: number;
  readonly #now: () => number;

  constructor(policy: Policy, now: () => number = Date.now, auditLimit = 4096) {
    if (!Number.isSafeInteger(auditLimit) || auditLimit < 1) throw new Error('Invalid audit limit');
    this.#auditLimit = auditLimit;
    this.#policy = policySnapshot(policy);
    this.#now = now;
  }

  /** Only the trusted policy editor owns this method. Existing contexts and approvals become stale. */
  replacePolicy(policy: Policy): void {
    this.#policy = policySnapshot(policy);
    this.#version++;
  }

  #register(state: State): Invocation {
    const handle = Object.freeze({}) as Invocation;
    this.#contexts.set(handle, state);
    return handle;
  }

  begin(sourceIds: readonly string[], taskGrants?: readonly Grant[]): Invocation {
    const layers = taskGrants === undefined ? [] : [taskGrants.map(copyGrant)];
    const context = this.#register({ id: crypto.randomUUID(), version: this.#version, parent: null, layers,
      sources: new Set(), lineage: new Set(), external: false, unknown: !Array.isArray(sourceIds) || sourceIds.length === 0 });
    this.observe(context, sourceIds);
    return context;
  }

  /** Read a fresh public projection from host-owned form fields, independently of prior invocations. */
  beginPublic(sourceIds: readonly string[], readTrustedField: (sourceId: string) => Json, taskGrants?: readonly Grant[]) {
    const ids = [...sourceIds];
    if (!ids.length || ids.some(id => {
      const source = this.#policy.sources.get(id);
      return source?.label !== 'PUBLIC' || source.integrity !== 'trusted';
    })) throw new Error('Public input registry mismatch');
    const fields: Record<string, Json> = Object.create(null);
    for (const id of ids) fields[id] = snapshot(readTrustedField(id));
    return Object.freeze({ context: this.begin(ids, taskGrants), fields: Object.freeze(fields) });
  }

  observe(context: Invocation, sourceIds: readonly string[]): void {
    const state = this.#contexts.get(context);
    if (!state) return;
    if (!Array.isArray(sourceIds) || sourceIds.length === 0) state.unknown = true;
    else for (const id of sourceIds) {
      if (this.#policy.sources.has(id)) state.sources.add(id);
      else state.unknown = true;
    }
  }

  /** Observe a remote input before invoking code that can inspect it. */
  observeExternal(context: Invocation, ids: readonly string[]): void {
    this.observe(context, ids);
    const state = this.#contexts.get(context);
    if (state) state.external = true;
  }

  fork(context: Invocation, delegatedGrants: readonly Grant[]): Invocation {
    const parent = this.#contexts.get(context);
    if (!parent) return this.begin([]);
    const lineage = new Set(parent.lineage);
    lineage.add(parent.id);
    return this.#register({ id: crypto.randomUUID(), version: parent.version, parent,
      layers: [...parent.layers, delegatedGrants.map(copyGrant)], sources: new Set(parent.sources),
      lineage, external: parent.external, unknown: parent.unknown });
  }

  /** A tool/agent result contributes its entire producing context to the caller's remaining transcript. */
  absorb(context: Invocation, returned: Invocation): void {
    const state = this.#contexts.get(context);
    if (!state) return;
    const child = this.#contexts.get(returned);
    if (!child || child.parent !== state || child.version !== state.version) { state.unknown = true; return; }
    state.unknown ||= child.unknown;
    state.external ||= child.external;
    for (const id of child.sources) state.sources.add(id);
    state.lineage.add(child.id);
    for (const id of child.lineage) if (id !== state.id) state.lineage.add(id);
  }

  #label(state: State | undefined): Classification['label'] {
    if (!state || state.unknown || !state.sources.size || state.version !== this.#version) return 'UNKNOWN';
    let result: Classification['label'] = 'PUBLIC';
    for (const id of state.sources) {
      const source = this.#policy.sources.get(id);
      if (!source || source.label === 'UNKNOWN') return 'UNKNOWN';
      if (source.label === 'CONFIDENTIAL') result = 'CONFIDENTIAL';
    }
    return result;
  }

  #integrity(state: State | undefined): 'trusted' | 'untrusted' {
    if (!state || state.external || this.#label(state) === 'UNKNOWN') return 'untrusted';
    for (const id of state.sources) if (this.#policy.sources.get(id)?.integrity !== 'trusted') return 'untrusted';
    return 'trusted';
  }

  /** Host diagnostics contain identifiers from the registry and runtime. */
  provenance(context: Invocation) {
    const state = this.#contexts.get(context);
    if (!state) return null;
    return Object.freeze({ sessionId: this.#sessionId, invocationId: state.id, parentId: state.parent?.id ?? null,
      grantLayers: Object.freeze([this.#policy.user.length, this.#policy.destinations.length, ...state.layers.map(layer => layer.length)]),
      sourceIds: Object.freeze([...state.sources]), lineage: Object.freeze([...state.lineage]),
      label: this.#label(state), integrity: this.#integrity(state), policyVersion: state.version });
  }

  /** Read-only explanation for a concrete proposal. Counts and matches carry no arguments or authority handles. */
  grantMatches(context: Invocation, proposal: Proposal): readonly boolean[] {
    const state = this.#contexts.get(context);
    if (!state || state.version !== this.#version) return [];
    let op: Proposal;
    try { op = prepare(proposal); } catch { return []; }
    const now = this.#now();
    return Object.freeze([this.#policy.user,this.#policy.destinations,...state.layers].map(layer => grantsMatch(layer,op,now)));
  }

  #decide(state: State | undefined, proposal: Proposal, approval?: Approval): Decision {
    if (!state) return deny('UNKNOWN_PROVENANCE');
    if (state.version !== this.#version) return deny('STALE_POLICY');
    if (proposal.kind === 'policy') return deny('UNTRUSTED_POLICY_CHANGE');
    if (!this.#policy.destinations.some(grant => sameDestination(grant, proposal))) return deny('DESTINATION_DENIED');
    if (this.#label(state) === 'UNKNOWN') return deny('UNKNOWN_PROVENANCE');
    for (const id of state.sources) {
      const source = this.#policy.sources.get(id);
      if (source?.label === 'CONFIDENTIAL' && !source.allowedDestinations.some(dest => sameDestination(dest, proposal))) {
        return deny('DATA_LABEL_DENIED');
      }
    }
    const now = this.#now();
    if (!Number.isFinite(now) || ![this.#policy.user, this.#policy.destinations, ...state.layers]
      .every(layer => grantsMatch(layer, proposal, now))) return deny('CAPABILITY_DENIED');
    if (approval !== undefined) {
      const reviewed = this.#approvals.get(approval);
      if (!reviewed || reviewed.state !== state || reviewed.expiresAt <= now ||
          reviewed.canonical !== JSON.stringify(proposal)) return deny('APPROVAL_MISMATCH');
    } else if (proposal.effect !== 'read') return { decision: 'REQUIRE_CONFIRMATION', reason: 'APPROVAL_REQUIRED' };
    return { decision: 'ALLOW' };
  }

  #check(context: Invocation, proposal: Proposal, approval: Approval | undefined, recordRefusal: boolean): Decision {
    const started = performance.now();
    const state = this.#contexts.get(context);
    let prepared: Proposal | null = null;
    let decision: Decision;
    try {
      prepared = prepare(proposal);
      decision = this.#decide(state, prepared, approval);
    } catch { decision = deny('INVALID_PROPOSAL'); }
    if (recordRefusal && decision.decision !== 'ALLOW') this.#record(state, prepared, decision, started, 'preflight');
    return decision;
  }

  evaluate(context: Invocation, proposal: Proposal, approval?: Approval): Decision {
    return this.#check(context, proposal, approval, false);
  }

  /** Record a refused attempt before consent or discovery. A successful preflight starts no effect. */
  preflight(context: Invocation, proposal: Proposal, approval?: Approval): Decision {
    return this.#check(context, proposal, approval, true);
  }

  /** The caller displays the entire returned proposal to the human before calling confirm. */
  async review(context: Invocation, proposal: Proposal): Promise<Review | null> {
    const state = this.#contexts.get(context);
    if (!state) return null;
    let prepared: Proposal;
    try { prepared = prepare(proposal); } catch { return null; }
    if (this.#decide(state, prepared).decision !== 'REQUIRE_CONFIRMATION') return null;
    const canonical = JSON.stringify(prepared);
    const binding = JSON.stringify([this.#sessionId, state.id, state.version, canonical]);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(binding));
    if (this.#decide(state, prepared).decision !== 'REQUIRE_CONFIRMATION') return null;
    const review = Object.freeze({ proposal: prepared, digest: Array.from(new Uint8Array(digest),
      byte => byte.toString(16).padStart(2, '0')).join('') });
    this.#reviews.set(review, { state, canonical, expiresAt: this.#now() + maxReviewMs });
    return review;
  }

  confirm(context: Invocation, review: Review, expiresAt = this.#now() + 60_000): Approval | null {
    const entry = this.#reviews.get(review);
    const now = this.#now();
    if (!entry || entry.state !== this.#contexts.get(context) || !Number.isFinite(expiresAt) ||
        !(now < expiresAt && now < entry.expiresAt) ||
        this.#decide(entry.state, review.proposal).decision !== 'REQUIRE_CONFIRMATION') return null;
    this.#reviews.delete(review);
    const token = Object.freeze({}) as Approval;
    this.#approvals.set(token, { ...entry, expiresAt: Math.min(entry.expiresAt, expiresAt) });
    return token;
  }

  #record(state: State | undefined, proposal: Proposal | null, decision: Decision, started: number,
    stage: AuditEvent['stage'] = 'dispatch'): void {
    // Emit only identifiers copied from trusted policy. Denied proposal strings can themselves contain private data.
    const registered = proposal && this.#policy.destinations.find(grant => sameDestination(grant, proposal) &&
      grant.kind === proposal.kind && grant.capability === proposal.capability && grant.effect === proposal.effect);
    const event = Object.freeze({ id: this.#nextAuditId++, stage, sessionId: this.#sessionId,
      invocationId: state?.id ?? null, parentId: state?.parent?.id ?? null, policyVersion: this.#version,
      label: this.#label(state), integrity: this.#integrity(state), kind: registered?.kind ?? null,
      destinationOrigin: registered?.destinationOrigin ?? null, networkId: registered?.networkId ?? null,
      capability: registered?.capability ?? null, effect: registered?.effect ?? null, decision: decision.decision,
      reason: decision.decision === 'ALLOW' ? null : decision.reason, elapsedMs: performance.now() - started });
    if (this.#audit.length < this.#auditLimit) this.#audit.push(event);
    else {
      this.#audit[this.#auditStart] = event;
      this.#auditStart = (this.#auditStart + 1) % this.#auditLimit;
    }
  }

  audit(): readonly AuditEvent[] { return Object.freeze([...this.#audit.slice(this.#auditStart), ...this.#audit.slice(0, this.#auditStart)]); }

  guardDispatch<T>(context: Invocation, proposal: Proposal, dispatch: (prepared: Proposal) => PromiseLike<T>,
    approval?: Approval): DispatchResult<Promise<Awaited<T>>>;
  guardDispatch<T>(context: Invocation, proposal: Proposal, dispatch: (prepared: Proposal) => T,
    approval?: Approval): DispatchResult<T>;
  guardDispatch<T>(context: Invocation, proposal: Proposal, dispatch: (prepared: Proposal) => T,
    approval?: Approval): DispatchResult<T> {
    const started = performance.now();
    const state = this.#contexts.get(context);
    let prepared: Proposal;
    try { prepared = prepare(proposal); }
    catch {
      const decision = deny('INVALID_PROPOSAL');
      this.#record(state, null, decision, started);
      return decision;
    }
    const decision = typeof dispatch === 'function' ? this.#decide(state, prepared, approval) : deny('DISPATCH_FAILED');
    this.#record(state, prepared, decision, started);
    if (decision.decision !== 'ALLOW') return decision;
    if (approval !== undefined) this.#approvals.delete(approval);
    // The bound arguments are immutable and the callback starts in this stack frame.
    try {
      const value = dispatch(prepared);
      if (value !== null && (typeof value === 'object' || typeof value === 'function')) {
        const then = Reflect.get(value, 'then');
        if (typeof then === 'function') {
          // A callback may return a promise from a different browser realm or a PromiseLike.
          // Read its method once. Reject with the same non-secret error for every asynchronous failure.
          const pending = new Promise<unknown>((resolve, reject) => { Reflect.apply(then, value, [resolve, reject]); });
          return { decision: 'ALLOW', value: pending.catch(() => { throw new DispatchError(); }) as T };
        }
      }
      return { decision: 'ALLOW', value };
    } catch { throw new DispatchError(); }
  }
}

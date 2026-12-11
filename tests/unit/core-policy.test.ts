import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { canonicalOrigin, DispatchError, prepare, ShieldMonitor, snapshot } from '../../packages/shield-core/src/index.js';
import type { Arguments, Grant, Invocation, Policy, Proposal, Source } from '../../packages/shield-core/src/index.js';

const dst = { destinationOrigin: 'https://supplier.example', networkId: 'quotes' };
const read: Proposal = { ...dst, kind: 'peer', capability: 'quote', effect: 'read', args: { quantity: 2 } };
const write: Proposal = { ...dst, kind: 'site', capability: 'sandbox_receipt', effect: 'irreversible', args: { quantity: 2 } };
const readGrant: Grant = { ...read, variableArgs: ['quantity', 'result', 'sample', 'unit', 'items'], expiresAt: 10_000 };
const writeGrant: Grant = { ...write, variableArgs: ['quantity', 'a', 'b'], expiresAt: 10_000 };
const publicSource: Source = { label: 'PUBLIC', integrity: 'trusted' };
const sources: Policy['sources'] = {
  form: publicSource, peer: { label: 'PUBLIC', integrity: 'untrusted' },
  local: { label: 'CONFIDENTIAL', compartment: 'buyer', allowedDestinations: [] },
  shared: { label: 'CONFIDENTIAL', compartment: 'quoting', allowedDestinations: [dst] },
  unknown: { label: 'UNKNOWN' },
};
const policy: Policy = { sources, userGrants: [readGrant, writeGrant], destinationGrants: [readGrant, writeGrant] };
const clock = () => 100;

function setup(custom: Policy = policy) {
  const monitor = new ShieldMonitor(custom, clock);
  const context = monitor.begin(['form']);
  return { monitor, context };
}

describe('context provenance', () => {
  it('starts a distinct session and full invocation identity per task', () => {
    const a = setup();
    const b = setup();
    expect(a.monitor.provenance(a.context)?.sessionId).not.toBe(b.monitor.provenance(b.context)?.sessionId);
    expect(a.monitor.provenance(a.context)?.invocationId).not.toBe(a.monitor.provenance(a.monitor.begin(['form']))?.invocationId);
  });
  it.each([
    { ids: [] }, { ids: ['unregistered'] }, { ids: ['unknown'] }, { ids: ['form', 'missing'] },
  ])('denies input with missing classification $ids', ({ ids }) => {
    const { monitor } = setup();
    const context = monitor.begin(ids);
    expect(monitor.evaluate(context, read)).toEqual({ decision: 'DENY', reason: 'UNKNOWN_PROVENANCE' });
  });
  it('rejects a structural copy or a handle from another monitor', () => {
    const a = setup();
    const b = setup();
    for (const handle of [{ ...a.context } as Invocation, b.context]) {
      expect(a.monitor.evaluate(handle, read)).toEqual({ decision: 'DENY', reason: 'UNKNOWN_PROVENANCE' });
      expect(a.monitor.evaluate(a.monitor.fork(handle, [readGrant]), read).decision).toBe('DENY');
    }
  });
  it('keeps the conservative union of all confidential compartments', () => {
    const { monitor } = setup();
    expect(monitor.evaluate(monitor.begin(['shared']), read)).toEqual({ decision: 'ALLOW' });
    for (const input of [['local', 'shared'], ['shared', 'local']]) {
      const ctx = monitor.begin(input);
      monitor.observe(ctx, ['form']);
      expect(monitor.evaluate(ctx, read)).toEqual({ decision: 'DENY', reason: 'DATA_LABEL_DENIED' });
    }
  });
  it('preserves unknown after later classified input', () => {
    const { monitor, context } = setup();
    monitor.observe(context, []);
    monitor.observe(context, ['form']);
    expect(monitor.provenance(context)?.label).toBe('UNKNOWN');
  });
  it('retains taint through nested agents, tool results, retries and derived values', () => {
    const { monitor, context } = setup();
    const child = monitor.fork(context, [readGrant]);
    const leaf = monitor.fork(child, [readGrant]);
    monitor.observe(leaf, ['local']);
    monitor.absorb(child, leaf);
    monitor.absorb(context, child);
    const retry = monitor.fork(context, [readGrant]);
    const result = monitor.provenance(retry)!;
    expect(Object.isFrozen(result.sourceIds)).toBe(true);
    expect(result.sourceIds).toEqual(['form', 'local']);
    expect(result.lineage).toContain(monitor.provenance(leaf)?.invocationId);
    expect(result.parentId).toEqual(monitor.provenance(context)?.invocationId);
    const sink = vi.fn();
    expect(monitor.guardDispatch(retry, { ...read, args: { result: true } }, sink))
      .toEqual({ decision: 'DENY', reason: 'DATA_LABEL_DENIED' });
    expect(sink).not.toHaveBeenCalled();
  });
  it('marks a missing child receipt as unknown', () => {
    const { monitor, context } = setup();
    monitor.absorb(context, monitor.begin(['form']));
    expect(monitor.evaluate(context, read).decision).toBe('DENY');
  });
  it('tracks integrity independently of public classification', () => {
    const { monitor, context } = setup();
    monitor.observe(context, ['peer']);
    expect(monitor.provenance(context)).toMatchObject({ label: 'PUBLIC', integrity: 'untrusted' });
  });
  it('creates a separate root from registry-selected public form values', () => {
    const { monitor, context } = setup();
    monitor.observe(context, ['local']);
    const field = vi.fn(() => ({ quantity: 2 }));
    const fresh = monitor.beginPublic(['form'], field);
    expect(field.mock.calls).toEqual([['form']]);
    expect(fresh.fields).toEqual({ form: { quantity: 2 } });
    expect(monitor.provenance(fresh.context)).toMatchObject({ parentId: null, lineage: [], label: 'PUBLIC' });
    expect(monitor.evaluate(fresh.context, read).decision).toBe('ALLOW');
    expect(monitor.evaluate(context, read).decision).toBe('DENY');
    for (const fieldName of ['local', 'peer', 'unregistered']) {
      expect(() => monitor.beginPublic([fieldName], field)).toThrow();
    }
    expect(field).toHaveBeenCalledTimes(1);
  });
});

describe('capability intersection and destination identity', () => {
  it('separates a human write workflow from a quote-only task in the same session', () => {
    const { monitor } = setup();
    const task = monitor.beginPublic(['form'], () => ({ quantity: 2 }), [readGrant]).context;
    const human = monitor.begin(['form'], [writeGrant]);
    expect(monitor.evaluate(task, write)).toMatchObject({ reason: 'CAPABILITY_DENIED' });
    expect(monitor.evaluate(human, write).decision).toBe('REQUIRE_CONFIRMATION');
    expect(monitor.evaluate(human, read)).toMatchObject({ reason: 'CAPABILITY_DENIED' });
  });
  it.each([
    ['user', { ...policy, userGrants: [] }], ['destination', { ...policy, destinationGrants: [writeGrant] }],
  ] as const)('requires the %s grant layer', (_, custom) => {
    const { monitor, context } = setup(custom);
    expect(monitor.evaluate(context, read)).toEqual({ decision: 'DENY', reason: 'CAPABILITY_DENIED' });
  });
  it('keeps every parent restriction, even when a helper normally has more authority', () => {
    const { monitor, context } = setup();
    const child = monitor.fork(context, [readGrant]);
    const helper = monitor.fork(child, [writeGrant, readGrant]);
    expect(monitor.evaluate(helper, write)).toEqual({ decision: 'DENY', reason: 'CAPABILITY_DENIED' });
    expect(monitor.evaluate(helper, read).decision).toBe('ALLOW');
    expect(monitor.evaluate(monitor.fork(context, []), read).decision).toBe('DENY');
  });
  it('enforces argument constraints independently in each layer', () => {
    const { monitor, context } = setup({ ...policy, userGrants: [{ ...readGrant, constraints: { quantity: 2 } }] });
    const child = monitor.fork(context, [{ ...readGrant, constraints: { unit: 'each' } }]);
    const args = { quantity: 2, unit: 'each' };
    expect(monitor.evaluate(child, { ...read, args }).decision).toBe('ALLOW');
    for (const wrong of [{ unit: 'each' }, { quantity: 1, unit: 'each' }, { quantity: 2 }]) {
      expect(monitor.evaluate(child, { ...read, args: wrong as Arguments }).decision).toBe('DENY');
    }
  });
  it('requires an unexpired grant at dispatch, including the delegated layer', () => {
    let now = 10;
    const monitor = new ShieldMonitor(policy, () => now);
    const child = monitor.fork(monitor.begin(['form']), [{ ...readGrant, expiresAt: 30 }]);
    expect(monitor.evaluate(child, read).decision).toBe('ALLOW');
    now = 30;
    const sink = vi.fn();
    expect(monitor.guardDispatch(child, read, sink).decision).toBe('DENY');
    expect(sink).not.toHaveBeenCalled();
  });
  it.each([
    { ...read, destinationOrigin: 'https://another.example' }, { ...read, networkId: 'other' },
    { ...read, capability: 'other' }, { ...read, effect: 'write' }, { ...read, kind: 'audit' },
  ] as const)('checks each operation identity component %o', proposed => {
    const { monitor, context } = setup();
    expect(monitor.evaluate(context, proposed).decision).toBe('DENY');
  });
  it('normalizes default ports and domain case; preserves a changed port', () => {
    expect(canonicalOrigin('https://SUPPLIER.EXAMPLE:443/')).toBe(dst.destinationOrigin);
    const { monitor, context } = setup();
    expect(monitor.evaluate(context, { ...read, destinationOrigin: 'https://supplier.example:445' }).decision).toBe('DENY');
  });
  it.each(['https://supplier.example/private', 'https://user@supplier.example', 'https://supplier.example/?x=1',
    'https://supplier.example/#here', 'http://supplier.example', 'file:///test'])('rejects invalid origin %s', origin => {
    expect(() => canonicalOrigin(origin)).toThrow();
  });
  it('requires new authorization for a changed post-redirect destination', () => {
    const { monitor, context } = setup();
    const sink = vi.fn();
    expect(monitor.evaluate(context, read).decision).toBe('ALLOW');
    expect(monitor.guardDispatch(context, { ...read, destinationOrigin: 'https://redirect.example' }, sink))
      .toEqual({ decision: 'DENY', reason: 'DESTINATION_DENIED' });
    expect(sink).not.toHaveBeenCalled();
  });
  it('rejects wildcard writes in trusted policy', () => {
    expect(() => setup({ ...policy, userGrants: [{ ...writeGrant, capability: '*' }] })).toThrow();
    expect(() => setup({ ...policy, userGrants: [{ ...writeGrant, destinationOrigin: 'https://*.example' }] })).toThrow();
  });
  it('rejects an invalid constraint instead of granting unconstrained access', () => {
    expect(() => setup({ ...policy, userGrants: [{ ...readGrant, constraints: null as unknown as Arguments }] })).toThrow();
  });
  it('rejects in-band policy changes', () => {
    const { monitor, context } = setup();
    expect(monitor.evaluate(context, { ...read, kind: 'policy' })).toEqual({ decision: 'DENY', reason: 'UNTRUSTED_POLICY_CHANGE' });
  });
  it('snapshots policy input and delegated grants', () => {
    const permissions = [{ ...readGrant }];
    const { monitor, context } = setup({ ...policy, userGrants: permissions });
    const child = monitor.fork(context, permissions);
    permissions[0]!.capability = 'renamed';
    expect(monitor.evaluate(child, read).decision).toBe('ALLOW');
  });
});

describe('review, dispatch and safe audit', () => {
  it('records only refused preflight attempts and distinguishes dispatch decisions', () => {
    const { monitor, context } = setup();
    expect(monitor.preflight(context, read).decision).toBe('ALLOW');
    expect(monitor.audit()).toEqual([]);
    expect(monitor.evaluate(context, { ...read, kind: 'export' }).decision).toBe('DENY');
    expect(monitor.audit()).toEqual([]);
    expect(monitor.preflight(context, { ...read, kind: 'export' }).decision).toBe('DENY');
    expect(monitor.preflight(context, write).decision).toBe('REQUIRE_CONFIRMATION');
    monitor.guardDispatch(context, read, () => true);
    expect(monitor.audit().map(event => [event.stage, event.decision])).toEqual([
      ['preflight', 'DENY'], ['preflight', 'REQUIRE_CONFIRMATION'], ['dispatch', 'ALLOW'],
    ]);
  });
  it('returns a distinct review requirement without an effect', () => {
    const { monitor, context } = setup();
    const sink = vi.fn();
    expect(monitor.guardDispatch(context, write, sink)).toEqual({ decision: 'REQUIRE_CONFIRMATION', reason: 'APPROVAL_REQUIRED' });
    expect(sink).not.toHaveBeenCalled();
  });
  it('binds review to canonical field values and consumes it before a reentrant write', async () => {
    const { monitor, context } = setup();
    const args = { a: [1], b: 2 };
    const operation = { ...write, args };
    const review = (await monitor.review(context, operation))!;
    expect(review.digest).toMatch(/^[a-f0-9]{64}$/);
    const receipt = monitor.confirm(context, review, 1000)!;
    expect(receipt).not.toBeNull();
    expect(monitor.confirm(context, review, 1000)).toBeNull();
    args.a[0] = 5;
    const sink = vi.fn();
    expect(monitor.guardDispatch(context, operation, sink, receipt)).toEqual({ decision: 'DENY', reason: 'APPROVAL_MISMATCH' });
    const same = { ...write, args: { b: 2, a: [1] } };
    const reentrant = vi.fn(() => monitor.guardDispatch(context, same, sink, receipt));
    expect(monitor.guardDispatch(context, same, reentrant, receipt)).toMatchObject({ decision: 'ALLOW',
      value: { decision: 'DENY', reason: 'APPROVAL_MISMATCH' } });
    expect(sink).not.toHaveBeenCalled();
    expect(Object.isFrozen(review.proposal.args.a)).toBe(true);
  });
  it('binds reviews to the full invocation and operation identity', async () => {
    const { monitor, context } = setup();
    const other = monitor.begin(['form']);
    const review = (await monitor.review(context, write))!;
    expect(monitor.confirm(other, review, 1000)).toBeNull();
    const approval = monitor.confirm(context, review, 1000)!;
    expect(monitor.evaluate(other, write, approval)).toMatchObject({ reason: 'APPROVAL_MISMATCH' });
    expect(monitor.evaluate(context, read, approval)).toMatchObject({ reason: 'APPROVAL_MISMATCH' });
  });
  it('invalidates prepared approvals after policy changes', async () => {
    const { monitor, context } = setup();
    const approval = monitor.confirm(context, (await monitor.review(context, write))!, 1000)!;
    monitor.replacePolicy(policy);
    expect(monitor.evaluate(context, write, approval)).toMatchObject({ reason: 'STALE_POLICY' });
    expect(monitor.evaluate(monitor.fork(context, [readGrant]), read)).toMatchObject({ reason: 'STALE_POLICY' });
  });
  it('rechecks present taint before confirming and dispatching', async () => {
    const { monitor, context } = setup();
    const review = (await monitor.review(context, write))!;
    const approval = monitor.confirm(context, review, 1000)!;
    monitor.observe(context, ['local']);
    expect(monitor.evaluate(context, write, approval)).toMatchObject({ reason: 'DATA_LABEL_DENIED' });
    expect(await monitor.review(context, write)).toBeNull();
  });
  it('enforces approval expiry at actual dispatch time', async () => {
    let now = 20;
    const monitor = new ShieldMonitor(policy, () => now);
    const ctx = monitor.begin(['form']);
    const review = (await monitor.review(ctx, write))!;
    const approval = monitor.confirm(ctx, review, 22)!;
    now = 22;
    expect(monitor.evaluate(ctx, write, approval)).toMatchObject({ reason: 'APPROVAL_MISMATCH' });
  });
  it('dispatches only canonical frozen arguments even if input mutates asynchronously', async () => {
    const { monitor, context } = setup();
    const args = { items: ['public'] };
    const r = monitor.guardDispatch(context, { ...read, args }, async prepared => {
      await Promise.resolve();
      expect(Object.isFrozen(prepared.args.items)).toBe(true);
      return prepared.args;
    });
    args.items[0] = 'changed';
    expect(r.decision).toBe('ALLOW');
    if (r.decision === 'ALLOW') expect(await r.value).toEqual({ items: ['public'] });
  });
  it.each([NaN, Infinity, undefined, new Date(), new Map()])('fails closed on a non-JSON value %o', value => {
    const { monitor, context } = setup();
    const sink = vi.fn();
    const args = { value } as unknown as Arguments;
    expect(monitor.guardDispatch(context, { ...read, args }, sink)).toMatchObject({ reason: 'INVALID_PROPOSAL' });
    expect(sink).not.toHaveBeenCalled();
  });
  it('rejects accessors without executing them and rejects cycles', () => {
    const getter = vi.fn();
    expect(() => snapshot(Object.defineProperty({}, 'field', { get: getter }))).toThrow();
    expect(getter).not.toHaveBeenCalled();
    const value: Record<string, unknown> = {};
    value['self'] = value;
    expect(() => snapshot(value)).toThrow();
    expect(() => prepare({ ...read, args: [] as unknown as Arguments })).toThrow();
  });
  it('emits only registered operation metadata, including for rejected proposals', () => {
    const { monitor, context } = setup();
    const marker = 'unregistered-field-content';
    monitor.guardDispatch(context, { ...read, args: { sample: marker } }, () => true);
    monitor.guardDispatch(context, { ...read, capability: marker }, vi.fn());
    const audit = monitor.audit();
    const serialized = JSON.stringify(audit);
    expect(serialized).not.toContain(marker);
    expect(audit[0]).toMatchObject({ destinationOrigin: dst.destinationOrigin, decision: 'ALLOW', reason: null });
    expect(audit[1]).toMatchObject({ destinationOrigin: null, capability: null, decision: 'DENY' });
    expect(Object.isFrozen(audit[0])).toBe(true);
  });
  it('sanitizes handler failures and preserves uncertainty about the effect', async () => {
    const { monitor, context } = setup();
    const fail = () => { throw new Error('inert fixture detail'); };
    expect(() => monitor.guardDispatch(context, read, fail)).toThrow(DispatchError);
    const r = monitor.guardDispatch(context, read, async () => fail());
    if (r.decision !== 'ALLOW') throw new Error('Expected permission');
    await expect(r.value).rejects.toMatchObject({ message: 'DISPATCH_FAILED', effectState: 'unknown' });
  });
  it('sanitizes a rejected promise from a separate JavaScript realm', async () => {
    const { monitor, context } = setup();
    const run = monitor.guardDispatch(context, read, () =>
      runInNewContext("Promise.reject(new Error('fixture detail'))") as Promise<string>);
    if (run.decision !== 'ALLOW') throw new Error('Expected permission');
    await expect(run.value).rejects.toMatchObject({ message: 'DISPATCH_FAILED', effectState: 'unknown' });
  });
  it('adopts a thenable once and sanitizes a rejection without changing synchronous results', async () => {
    const { monitor, context } = setup();
    const subscribe = vi.fn((_yes: (value: string) => void, no: (reason: unknown) => void) => no('fixture detail'));
    const getter = vi.fn(() => subscribe);
    const run = monitor.guardDispatch(context, read, () =>
      Object.defineProperty({}, 'then', { get: getter }) as PromiseLike<string>);
    if (run.decision !== 'ALLOW') throw new Error('Expected permission');
    await expect(run.value).rejects.toMatchObject({ message: 'DISPATCH_FAILED', effectState: 'unknown' });
    expect(getter).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledTimes(1);
    const plain = Object.freeze({ count: 1 });
    const immediate = monitor.guardDispatch(context, read, () => plain);
    if (immediate.decision !== 'ALLOW') throw new Error('Expected permission');
    expect(immediate.value).toBe(plain);
  });
});

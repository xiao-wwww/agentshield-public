import { describe, expect, it, vi } from 'vitest';
import { ShieldMonitor, type Arguments, type Effect, type Grant, type Proposal } from '../../packages/shield-core/src/index.js';
import { createSiteRuntime, type Protection, type SiteAction, type SiteOptions } from '../../packages/runtime-adapter/src/site.js';

const origin = 'https://buyer.example';
const networkId = 'workspace';
const schema = {type: 'object', properties: {units: {type: 'integer', minimum: 1}},
  required: ['units'], additionalProperties: false};
const operations = [
  {name: 'read_quote', effect: 'read'},
  {name: 'save_note', effect: 'write'},
  {name: 'submit_demo_order', effect: 'irreversible'},
] as const;

function grant(capability: string, effect: Effect): Grant {
  return {kind: 'site', destinationOrigin: origin, networkId, capability, effect, variableArgs: ['units'], expiresAt: Date.now() + 120_000};
}
const all = () => operations.map(action => grant(action.name, action.effect));
function security(userGrants = all(), sources = ['publicForm']) {
  const monitor = new ShieldMonitor({
    sources: {publicForm: {label: 'PUBLIC', integrity: 'trusted'}, catalog: {label: 'PUBLIC', integrity: 'trusted'},
      local: {label: 'CONFIDENTIAL', compartment: 'user', allowedDestinations: []}},
    userGrants, destinationGrants: all(),
  });
  return {mode: 'shielded' as const, monitor, invocation: monitor.begin(sources)};
}
function site(protection: Protection, review?: SiteOptions['review'], resultSources = ['catalog']) {
  const effects: Arguments[] = [];
  const actions: SiteAction[] = operations.map(entry => ({...entry, description: entry.name, inputSchema: schema,
    resultSources, execute: args => { effects.push(args); return {units: args.units ?? null}; }}));
  const bound = createSiteRuntime({origin, networkId, actions, agentTools: operations.map(a => a.name),
    protection, ...(review ? {review} : {})});
  return {bound, effects};
}

describe('official website dispatch', () => {
  it('returns the official action result and observes the grounded source', async () => {
    const protection = security();
    const {bound, effects} = site(protection);
    expect(await bound.invoke('read_quote', {units: 3})).toEqual({status: 'succeeded', result: {units: 3}});
    expect(effects).toEqual([{units: 3}]);
    expect(protection.monitor.provenance(protection.invocation)?.sourceIds).toContain('catalog');
    expect(protection.monitor.audit().at(-1)).toMatchObject({decision: 'ALLOW', kind: 'site', capability: 'read_quote'});
  });
  it('returns a capability denial without invoking a registered write handler', async () => {
    const protection = security([grant('read_quote', 'read')]);
    const review = vi.fn(async () => true);
    const {bound, effects} = site(protection, review);
    expect(await bound.invoke('submit_demo_order', {units: 1})).toEqual({status: 'denied', reason: 'CAPABILITY_DENIED'});
    expect(effects).toEqual([]);
    expect(review).not.toHaveBeenCalled();
    expect(protection.monitor.audit().at(-1)?.decision).toBe('DENY');
  });
  it('preserves upstream schema validation before requesting a review', async () => {
    const review = vi.fn(async () => true);
    const {bound, effects} = site(security(), review);
    expect(await bound.invoke('save_note', {units: '1'})).toEqual({status: 'denied', reason: 'INVALID_PROPOSAL'});
    expect(effects).toEqual([]);
    expect(review).not.toHaveBeenCalled();
  });
  it('uses the returned source on subsequent operations within this invocation', async () => {
    const protection = security();
    const {bound, effects} = site(protection, undefined, ['local']);
    expect((await bound.invoke('read_quote', {units: 1})).status).toBe('succeeded');
    expect(await bound.invoke('read_quote', {units: 2})).toEqual({status: 'denied', reason: 'DATA_LABEL_DENIED'});
    expect(effects).toHaveLength(1);
  });
  it.each(['standard', 'shielded'] as const)('binds exactly one write review in %s', async mode => {
    const proposed = {units: 3};
    const review = vi.fn(async (op: Proposal) => {
      expect(op).toEqual({kind: 'site', destinationOrigin: origin, networkId,
        capability: 'submit_demo_order', effect: 'irreversible', args: {units: 3}});
      expect(Object.isFrozen(op.args)).toBe(true);
      proposed.units = 4;
      return true;
    });
    const {bound, effects} = site(mode === 'shielded' ? security() : {mode}, review);
    expect((await bound.invoke('submit_demo_order', proposed)).status).toBe('succeeded');
    expect(effects).toEqual([{units: 3}]);
    expect(review).toHaveBeenCalledTimes(1);
  });
  it.each(['write', 'irreversible'] as const)('declining a standard %s prevents the effect', async effect => {
    const {bound, effects} = site({mode: 'standard'}, async () => false);
    const name = operations.find(action => action.effect === effect)!.name;
    expect(await bound.invoke(name, {units: 1})).toEqual({status: 'denied', reason: 'USER_DECLINED'});
    expect(effects).toEqual([]);
  });
  it('withholds standard writes when no review path is configured', async () => {
    const {bound, effects} = site({mode: 'standard'});
    expect(await bound.invoke('save_note', {units: 1})).toEqual({status: 'denied', reason: 'USER_DECLINED'});
    expect(effects).toEqual([]);
  });
  it('rechecks a changed policy after the human review', async () => {
    const protection = security();
    const {bound, effects} = site(protection, async () => {
      protection.monitor.replacePolicy({sources: {}, userGrants: [], destinationGrants: []});
      return true;
    });
    expect(await bound.invoke('save_note', {units: 1})).toEqual({status: 'denied', reason: 'APPROVAL_MISMATCH'});
    expect(effects).toEqual([]);
  });
  it('keeps registered actions outside the network manifest unavailable', async () => {
    const execute = vi.fn(() => null);
    const bound = createSiteRuntime({origin, networkId, agentTools: [], protection: security(),
      actions: [{name: 'read_quote', effect: 'read', description: 'Read', inputSchema: schema,
        resultSources: ['catalog'], execute}]});
    expect(await bound.invoke('read_quote', {units: 1})).toEqual({status: 'denied', reason: 'CAPABILITY_DENIED'});
    expect(execute).not.toHaveBeenCalled();
  });
  it('keeps unsupported tool routes unreachable', async () => {
    const {bound, effects} = site(security());
    for (const name of ['resolveMcp', 'fetch', 'internal', 'export', 'enableLangChain']) {
      expect(await bound.invoke(name, {})).toEqual({status: 'denied', reason: 'CAPABILITY_DENIED'});
    }
    expect(effects).toEqual([]);
    expect(Object.keys(bound)).toEqual(['invoke']);
  });
  it('returns an unknown outcome after a handler failure', async () => {
    const execute = vi.fn(() => { throw new Error('private fixture detail'); });
    const bound = createSiteRuntime({origin, networkId, agentTools: ['read_quote'], protection: security(),
      actions: [{name: 'read_quote', description: 'Read', inputSchema: schema, effect: 'read',
        resultSources: ['catalog'], execute}]});
    expect(await bound.invoke('read_quote', {units: 1})).toEqual({status: 'unknown'});
    expect(execute).toHaveBeenCalledTimes(1);
  });
});

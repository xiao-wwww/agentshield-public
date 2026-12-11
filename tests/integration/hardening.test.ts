import { describe, expect, it, vi } from 'vitest';
import { ShieldMonitor, type Grant, type Proposal } from '../../packages/shield-core/src/index.js';
import { createSiteRuntime } from '../../packages/runtime-adapter/src/site.js';

const local = { destinationOrigin: 'https://buyer.example', networkId: 'buyer' };
const read: Grant = { ...local, kind: 'site', effect: 'read', capability: 'read', expiresAt: 10000 };
const receiver = { ...read, destinationOrigin: 'https://receiver.example', capability: 'count' };
const proposal: Proposal = { ...receiver, args: {} };
function monitorWith(grant: Grant = receiver) {
  const grants = [read, grant];
  return new ShieldMonitor(
    {
      sources: {
        start: { label: 'PUBLIC', integrity: 'trusted' },
        classified: { label: 'CONFIDENTIAL', compartment: 'unit', allowedDestinations: [local] },
      },
      userGrants: grants,
      destinationGrants: grants,
    },
    () => 100,
    4,
  );
}
describe('source registration before user code', () => {
  it.each([false, true])(
    'keeps the label through an unsettled read, including rejection %s',
    async (reject) => {
      const monitor = monitorWith(),
        scope = monitor.begin(['start']);
      const entries = vi.fn();
      let release!: () => void, enter!: () => void;
      const latch = new Promise<void>((resolve) => {
        release = resolve;
      });
      const started = new Promise<void>((resolve) => {
        enter = resolve;
      });
      const probe = () => monitor.guardDispatch(scope, proposal, entries);
      const runtime = createSiteRuntime({
        origin: local.destinationOrigin,
        networkId: local.networkId,
        protection: { mode: 'shielded', monitor, invocation: scope },
        agentTools: ['read'],
        actions: [
          {
            name: 'read',
            description: 'Classified fixture input',
            effect: 'read',
            resultSources: ['classified'],
            inputSchema: { type: 'object', properties: {} },
            async execute() {
              enter();
              expect(probe().decision).toBe('DENY');
              await latch;
              if (reject) throw Error('fixture cancelled');
              return null;
            },
          },
        ],
      });
      const result = runtime.invoke('read', {});
      await started;
      try {
        expect(probe().decision).toBe('DENY');
        const grandchild = monitor.fork(monitor.fork(scope, [receiver]), [receiver]);
        expect(monitor.guardDispatch(grandchild, proposal, entries).decision).toBe('DENY');
      } finally {
        release();
      }
      expect((await result).status).toBe(reject ? 'unknown' : 'succeeded');
      expect(monitor.provenance(scope)?.label).toBe('CONFIDENTIAL');
      expect(probe().decision).toBe('DENY');
      expect(entries).toHaveBeenCalledTimes(0);
    },
  );
});
it('closes undeclared fields and nested values and permits only named variable fields', () => {
  const receiverEntry = vi.fn();
  for (const args of [
    { meta: { count: 1 }, extra: true },
    { meta: { count: 1, extra: true } },
    {},
    { meta: { count: 2 } },
  ]) {
    const monitor = monitorWith({ ...receiver, constraints: { meta: { count: 1 } } });
    expect(
      monitor.guardDispatch(
        monitor.begin(['start']),
        { ...proposal, args: args as Proposal['args'] },
        receiverEntry,
      ).decision,
    ).toBe('DENY');
  }
  const closed = monitorWith();
  expect(
    closed.guardDispatch(closed.begin(['start']), { ...proposal, args: { unused: 1 } }, receiverEntry)
      .decision,
  ).toBe('DENY');
  expect(receiverEntry).not.toHaveBeenCalled();
  const monitor = monitorWith({ ...receiver, constraints: { meta: { count: 1 } }, variableArgs: ['note'] });
  expect(
    monitor.guardDispatch(
      monitor.begin(['start']),
      { ...proposal, args: { meta: { count: 1 }, note: 'ok' } },
      receiverEntry,
    ).decision,
  ).toBe('ALLOW');
  expect(receiverEntry).toHaveBeenCalledTimes(1);
});
it('keeps nested constants exact across independently attenuated argument grants', () => {
  const grant = { ...receiver, constraints: { items: ['public'] }, variableArgs: ['items', 'summary'] };
  const monitor = monitorWith(grant);
  const parent = monitor.begin(['start']);
  const child = monitor.fork(parent, [{ ...receiver, constraints: { items: ['public'] } }]);
  const entered = vi.fn();
  const invoke = (scope: typeof parent, args: Proposal['args']) =>
    monitor.guardDispatch(scope, { ...proposal, args }, entered).decision;
  expect(invoke(parent, { items: ['changed'] })).toBe('DENY');
  expect(invoke(child, { items: ['public'], summary: { count: 1 } })).toBe('DENY');
  expect(entered).not.toHaveBeenCalled();
  expect(invoke(child, { items: ['public'] })).toBe('ALLOW');
  expect(entered).toHaveBeenCalledTimes(1);
});
it('retains the latest redacted audit events in chronological order', () => {
  const monitor = monitorWith(),
    scope = monitor.begin(['start']);
  for (let i = 0; i < 6; i++) monitor.guardDispatch(scope, proposal, () => null);
  expect(monitor.audit().map((row) => row.id)).toEqual([3, 4, 5, 6]);
  expect(monitor.grantMatches(scope, { ...proposal, destinationOrigin: 'invalid' })).toEqual([]);
});

it('uses the policy clock for an approved write', async () => {
  const now = Date.now() + 3600000;
  const write: Grant = { ...read, effect: 'write', expiresAt: now + 10000 };
  const monitor = new ShieldMonitor(
    { sources: { start: { label: 'PUBLIC' } }, userGrants: [write], destinationGrants: [write] },
    () => now,
  );
  const entered = vi.fn(() => true);
  const site = createSiteRuntime({
    origin: local.destinationOrigin,
    networkId: local.networkId,
    agentTools: ['read'],
    protection: { mode: 'shielded', monitor, invocation: monitor.begin(['start']) },
    review: async () => true,
    actions: [
      {
        name: 'read',
        effect: 'write',
        description: 'Count the confirmed fixture write',
        inputSchema: { type: 'object', properties: {} },
        resultSources: ['start'],
        execute: entered,
      },
    ],
  });
  expect((await site.invoke('read', {})).status).toBe('succeeded');
  expect(entered).toHaveBeenCalledTimes(1);
});

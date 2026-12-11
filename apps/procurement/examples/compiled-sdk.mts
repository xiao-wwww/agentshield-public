import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { DispatchError, ShieldMonitor, type Grant } from '@agentshield/shield-core/built';
import { createSiteRuntime } from '@agentshield/runtime-adapter/built';
import { createPublicReader } from '@agentshield/runtime-adapter/public-read';

const origin = 'https://buyer.example';
const grant: Grant = {
  destinationOrigin: origin, networkId: 'workspace', capability: 'quantity',
  kind: 'site', effect: 'read', expiresAt: 1000,
};
const monitor = new ShieldMonitor({
  sources: { form: { label: 'PUBLIC' } }, userGrants: [grant], destinationGrants: [grant],
}, () => 100);
let entries = 0;
const site = createSiteRuntime({
  origin, networkId: 'workspace', agentTools: ['quantity'],
  protection: { mode: 'shielded', monitor, invocation: monitor.begin(['form']) },
  actions: [{
    name: 'quantity', description: 'Read a public quantity.', effect: 'read',
    inputSchema: { type: 'object', properties: {} }, resultSources: ['form'],
    execute: () => ++entries,
  }],
});
assert.equal((await site.invoke('quantity', {})).status, 'succeeded');
assert.equal((await site.invoke('quantity', { extra: true })).status, 'denied');
assert.equal(entries, 1);
assert.deepEqual(await createPublicReader(origin, () => 100).invoke('read_quantity', {}), {
  status: 'succeeded', result: { quantity: 100 },
});

const dispatch = mock.method(ShieldMonitor.prototype, 'guardDispatch');
try {
  const failing = createPublicReader(origin, () => { throw new Error('fixture read failed'); });
  assert.equal((await failing.invoke('read_quantity', {})).status, 'unknown');
  assert.ok(dispatch.mock.calls.some(call => call.this instanceof ShieldMonitor && call.error instanceof DispatchError));
} finally {
  dispatch.mock.restore();
}

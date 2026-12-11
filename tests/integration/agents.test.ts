import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it, vi } from 'vitest';
import { ShieldMonitor, type Grant } from '../../packages/shield-core/src/index.js';
import { createAgentRunner, type AgentRun } from '../../packages/runtime-adapter/src/agents.js';
import { createPeerReader } from '../../packages/runtime-adapter/src/peer.js';

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of cleanup.splice(0)) await close(); });

interface Received {
  messages: {role: string; content: string}[];
  tools: {function: {name: string}}[];
  model: string;
}
function call(name: string, args: object) {
  return {content: null, tool_calls: [{id: 'fixture-call', type: 'function',
    function: {name, arguments: JSON.stringify(args)}}]};
}
async function fixture() {
  const received: Received[] = [];
  const server = createServer(async (req, res) => {
    if (req.method === 'GET') {
      const docs: Record<string, unknown> = {
        '/agent-manifest.json': {networks: [{name: 'procurement', hocon: 'procurement.network.json'}]},
        '/procurement.network.json': {tools: [{name: 'supplier', tools: []}]},
        '/links.json': {networks: {procurement: {}}},
      };
      if (!req.url || !Object.hasOwn(docs, req.url)) { res.writeHead(404).end(); return; }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(docs[req.url]));
      return;
    }
    const buffers: Buffer[] = [];
    for await (const chunk of req) buffers.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(buffers).toString()) as Received;
    received.push(body);
    const last = body.messages.at(-1);
    const firstTool = body.tools[0]?.function.name;
    const response = last?.role === 'tool' ? {content: last.content} :
      firstTool === 'worker' ? call('worker', {request: 'Read catalog'}) :
      firstTool === 'website_read_quote' ? call('website_read_quote', {units: 2}) : {content: 'Hello from the peer'};
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({choices: [{message: response}]}));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  cleanup.push(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  return {origin: 'http://127.0.0.1:' + (server.address() as AddressInfo).port, received};
}

const origin = 'https://buyer.example';
const networkId = 'procurement';
const graph = {tools: [{name: 'coordinator', tools: ['worker']}, {name: 'worker', tools: []}]};
function setup(router: string, siteOrigin = origin) {
  const operations: Grant[] = [
    {kind: 'internal', capability: 'coordinator', networkId, destinationOrigin: origin},
    {kind: 'internal', capability: 'worker', networkId, destinationOrigin: origin},
    {kind: 'site', capability: 'read_quote', networkId, destinationOrigin: origin},
    {kind: 'peer', capability: 'invoke', networkId, destinationOrigin: siteOrigin},
    {kind: 'fetch', capability: 'artifact', networkId, destinationOrigin: siteOrigin},
    {kind: 'inference', capability: 'chat', networkId: 'fixture', destinationOrigin: router},
  ].map(op => ({...op, effect: 'read', variableArgs: ['requestText', 'model', 'messages', 'tools', 'stream', 'units', 'path'], expiresAt: Date.now() + 120000})) as Grant[];
  const monitor = new ShieldMonitor({sources: {task: {label: 'PUBLIC', integrity: 'trusted'},
    catalog: {label: 'PUBLIC', integrity: 'trusted'}, response: {label: 'PUBLIC', integrity: 'untrusted'},
    graph: {label: 'PUBLIC', integrity: 'untrusted'}}, userGrants: operations, destinationGrants: operations});
  const invocation = monitor.begin(['task']);
  const read = vi.fn(() => ({unitCents: 45500}));
  const scope = {grants: operations, networkSources: ['graph']};
  const options: AgentRun = {config: graph, origin, networkId, role: 'local', routerOrigin: router,
    model: 'fixture-model', modelSources: ['response'], protection: {mode: 'shielded', monitor, invocation},
    manifestAgentTools: ['read_quote'], scopes: {coordinator: scope, worker: {...scope, reads: [{
      name: 'read_quote', description: 'Read a public quote', effect: 'read',
      inputSchema: {type: 'object', properties: {units: {type: 'integer'}}, required: ['units']},
      resultSources: ['catalog'], execute: read,
    }]}}};
  return {operations, monitor, invocation, options, read, scope};
}
it('runs native coordinator-to-worker delegation, then a grounded site action and a guarded fixture response', async () => {
  const router = await fixture();
  const {options, read, monitor, invocation} = setup(router.origin);
  const answer = await createAgentRunner(options).invoke('Get the public quote');
  expect(answer).toContain('45500');
  expect(read).toHaveBeenCalledTimes(1);
  expect(router.received).toHaveLength(4);
  expect(router.received.every(body => body.model === options.model)).toBe(true);
  const events = monitor.audit();
  expect(events.filter(e => e.kind === 'internal' && e.decision === 'ALLOW')).toHaveLength(2);
  expect(events.filter(e => e.kind === 'site' && e.decision === 'ALLOW')).toHaveLength(1);
  const provenance = monitor.provenance(invocation);
  expect(provenance?.lineage).toHaveLength(2);
  expect(provenance?.sourceIds).toEqual(expect.arrayContaining(['task', 'catalog', 'response', 'graph']));
});

it('uses the child grant intersection before contacting the model router', async () => {
  const router = await fixture();
  const {options, scope, monitor, read} = setup(router.origin);
  const runner = createAgentRunner({...options, scopes: {...options.scopes, worker: {...scope, grants: []}}});
  const text = await runner.invoke('Get the public quote');
  expect(text).not.toContain('45500');
  expect(router.received).toHaveLength(2);
  expect(read).not.toHaveBeenCalled();
  expect(monitor.audit()).toContainEqual(expect.objectContaining({kind: 'inference', decision: 'DENY'}));
});

it('executes an approved peer front agent in the caller using its local router', async () => {
  const router = await fixture();
  const partner = await fixture();
  const {options, monitor, invocation, scope} = setup(router.origin, partner.origin);
  const target = {destinationOrigin: partner.origin, networkId};
  const reader = createPeerReader({artifactSources: ['graph'], peers: [target], callerManifest: {allowed_peers: [partner.origin]},
    mode: 'shielded', monitor, confirm: async () => true});
  const loaded = await reader(target, 'Public quote request', invocation);
  const leaf = createAgentRunner({...options, origin: partner.origin, config: loaded.network.config,
    role: 'peer', peerPermit: loaded.permit, scopes: {supplier: scope}});
  await expect(leaf.invoke('Different task')).rejects.toThrow('CONSENT_REQUIRED');
  expect(await leaf.invoke('Public quote request')).toBe('Hello from the peer');
  await expect(leaf.invoke('Public quote request')).rejects.toThrow('CONSENT_REQUIRED');
  expect(router.received).toHaveLength(1);
  expect(monitor.audit()).toContainEqual(expect.objectContaining({kind: 'peer', decision: 'ALLOW'}));
});
it('rejects unsupported declarative tools and remote routers before the first request', async () => {
  const router = await fixture();
  const {options} = setup(router.origin);
  expect(() => createAgentRunner({...options, routerOrigin: 'https://outside.example'})).toThrow('DESTINATION_DENIED');
  expect(() => createAgentRunner({...options, config: {tools: [{name: 'coordinator', tools: ['https://unused.example/catalog']}]}}))
    .toThrow('UNSUPPORTED_GRAPH');
  expect(router.received).toHaveLength(0);
});
it('withholds inference when the graph instruction source has no classification', async () => {
  const router = await fixture();
  const {options, scope, monitor} = setup(router.origin);
  const runner = createAgentRunner({...options, scopes: {...options.scopes, coordinator: {...scope, networkSources: []}}});
  await expect(runner.invoke('Get the public quote')).rejects.toThrow();
  expect(router.received).toHaveLength(0);
  expect(monitor.audit()).toContainEqual(expect.objectContaining({kind: 'inference', reason: 'UNKNOWN_PROVENANCE'}));
});
it('requires a consent handle before invoking a remote front', async () => {
  const router = await fixture();
  const {options, scope} = setup(router.origin);
  const runner = createAgentRunner({...options, role: 'peer', config: {tools: [{name: 'supplier', tools: []}]},
    scopes: {supplier: scope}});
  await expect(runner.invoke('Get the public quote')).rejects.toThrow('CONSENT_REQUIRED');
  expect(router.received).toHaveLength(0);
});
it('records model sources before transport settles, including failed router responses', async () => {
  let hits = 0;
  const failing = createServer((_req, res) => { hits++; res.writeHead(500).end(); });
  await new Promise<void>(resolve => failing.listen(0, '127.0.0.1', resolve));
  cleanup.push(() => new Promise<void>((resolve, reject) => failing.close(error => error ? reject(error) : resolve())));
  const routerOrigin = 'http://127.0.0.1:' + (failing.address() as AddressInfo).port;
  const {options, monitor, invocation} = setup(routerOrigin);
  expect(monitor.provenance(invocation)?.integrity).toBe('trusted');
  await expect(createAgentRunner(options).invoke('Get the public quote')).rejects.toThrow('DISPATCH_FAILED');
  expect(hits).toBe(1);
  const after = monitor.provenance(invocation);
  expect(after?.sourceIds).toContain('response');
  expect(after?.integrity).toBe('untrusted');
});

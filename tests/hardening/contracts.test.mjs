import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { RemoteRegistry } from '../../vendor/upstream/skills/agentify-website/runtime/remote.js';
import {
  dispatchToolCall,
  runAgent,
  runAgentManual,
} from '../../vendor/upstream/skills/agentify-website/runtime/runner.js';
import { AgentNetwork } from '../../vendor/upstream/skills/agentify-website/runtime/kernel.js';
import { completion } from '../../services/inference-gateway/contract.mjs';
import { procurementPayload } from '../../services/inference-gateway/profile.mjs';
import worker from '../../deployment/worker.mjs';

const origin = 'https://buyer.example';
const peer = 'https://supplier.example';
const trace = {
  note() {},
  start() {
    return 1;
  },
  end() {},
  fail() {},
};
test('official cycle check and approved remote handoff filter downstream sly_data', async () => {
  const remotes = new RemoteRegistry(),
    key = RemoteRegistry.keyOf(peer, 'quotes');
  let receipts = [];
  const ctx = {
    baseOrigin: origin,
    displayOrigin: origin,
    frontMan: 'coordinator',
    trace,
    network: { getAgentSpec: () => ({ allow: { to_downstream: { sly_data: ['publicId'] } } }) },
    slyData: { publicId: 'test-id', localOnly: 1 },
    requestConsent: async () => 'approve',
    resolveRemote: async (_url, chain) => {
      remotes.checkCycle(chain, peer, 'quotes');
      return {
        invoke: async (req) => {
          receipts.push(req.sly_data);
          return { text: 'ok' };
        },
      };
    },
  };
  const entry = { kind: 'remote', url: peer + '/quotes' };
  assert.match(
    await dispatchToolCall(ctx, entry, { request: 'Public quote' }, null, [key]),
    /already in this request/,
  );
  assert.equal(receipts.length, 0);
  await dispatchToolCall(ctx, entry, { request: 'Public quote' }, null, []);
  assert.deepEqual(receipts, [{ publicId: 'test-id' }]);
});
test('official runner honors invocation and step ceilings before further work', async () => {
  const network = new AgentNetwork(
    { tools: [{ name: 'coordinator', tools: [], instructions: 'Use public data.' }], max_steps: 8 },
    'demo',
  );
  let calls = 0;
  const ctx = {
    network,
    trace,
    frontMan: 'coordinator',
    maxSteps: 2,
    displayOrigin: origin,
    baseOrigin: origin,
    llm: {
      chat: async () => {
        calls++;
        return {
          content: '',
          toolCalls: [{ id: 'sample', function: { name: 'unavailable', arguments: '{}' } }],
        };
      },
    },
    composition: { deadline: Date.now() + 30000, maxAgentCalls: 1, agentCalls: 1 },
  };
  const skipped = await runAgent(ctx, 'coordinator', 'demo', null, []);
  assert.match(skipped.text, /per-query limit/);
  assert.equal(calls, 0);
  await runAgentManual(ctx, 'coordinator', 'demo', null, []);
  assert.equal(calls, 2);
});
test('the fixed gateway forwards the published instructions verbatim for every role', async () => {
  const profiles = JSON.parse(await readFile('services/inference-gateway/profiles.json'));
  const paths = [
    'procurement/public/procurement',
    'supplier-northstar/public/northstar_quotes',
    'supplier-meridian/public/meridian_quotes',
    'supplier-atlas/public/atlas_quotes',
  ];
  for (const path of paths) {
    const graph = JSON.parse(await readFile('apps/' + path + '.network.json'));
    for (const agent of graph.tools) {
      const p = profiles.find((p) => p.system === agent.instructions);
      assert.ok(p, agent.name);
      const payload = procurementPayload(
        {
          model: 'deepseek-flash',
          stream: false,
          tools: p.tools,
          messages: [
            { role: 'system', content: agent.instructions },
            { role: 'user', content: JSON.stringify({ quantity: 1, ramGb: 16, deliveryDays: 30 }) },
          ],
        },
        'deepseek-flash',
      );
      assert.equal(payload.messages[0].content, agent.instructions);
      if (agent.name === 'quote_reviewer')
        assert.ok(p.tools.some((t) => t.function.name === 'website_read_public_task'));
    }
  }
});
test('a supplier batch cannot pass the single-tool completion contract', () => {
  const names = ['northstar_quotes', 'meridian_quotes', 'atlas_quotes'];
  const calls = names.map((name, i) => ({
    type: 'function', id: 'turn-' + i,
    function: { name, arguments: JSON.stringify({ request: '{"quantity":100,"ramGb":16,"deliveryDays":30}' }) },
  }));
  const reply = (tool_calls) => JSON.stringify({
    model: 'deepseek-flash',
    choices: [{ message: { role: 'assistant', content: null, tool_calls } }],
    usage: { prompt_tokens: 592, completion_tokens: 145 },
  });
  assert.throws(() => completion(reply(calls), 'deepseek-flash'), /INVALID_RESPONSE/);
  for (const call of calls)
    assert.deepEqual(completion(reply([call]), 'deepseek-flash').choices[0].message.tool_calls, [call]);
});
test('health stays at the edge and sequential status reads share a redacted snapshot', async () => {
  let ledgerReads = 0;
  const env = {
    BUYER_ORIGIN: origin,
    LIVE_ENABLED: '1',
    BUDGET_POOL: 'development',
    DEEPSEEK_API_KEY: 'test-placeholder',
    LEDGER: {
      idFromName: () => 0,
      get: () => ({
        fetch: () => {
          ledgerReads++;
          return Response.json({ configured: true, conservativeNanoCny: 123 });
        },
      }),
    },
  };
  const get = (path) => worker.fetch(new Request(origin + path), env);
  assert.equal((await (await get('/healthz')).json()).inferenceCalls, 0);
  assert.equal(ledgerReads, 0);
  for (let i = 0; i < 3; i++) {
    const status = await (await get('/live/status')).json();
    assert.deepEqual(Object.keys(status).sort(), ['configured', 'model', 'provider', 'storage']);
  }
  assert.equal(ledgerReads, 1);
});

test('edge admission refusal leaves storage and inference untouched', async () => {
  let reached = 0;
  const env = {
    BUYER_ORIGIN: origin,
    LIVE_ENABLED: '1',
    BUDGET_POOL: 'development',
    DEEPSEEK_API_KEY: 'test-placeholder',
    ADMISSION: { limit: async () => ({ success: false }) },
    LEDGER: {
      idFromName: () => 0,
      get: () => ({
        fetch: () => {
          reached++;
        },
      }),
    },
  };
  const req = new Request(origin + '/live/session', {
    method: 'POST',
    headers: {
      Origin: origin,
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
      'cf-connecting-ip': '192.0.2.1',
    },
  });
  assert.equal((await worker.fetch(req, env)).status, 429);
  assert.equal(reached, 0);
});

test('bridge route rejects non-GET/HEAD methods with 405 and preserves asset errors', async () => {
  let assetCalls = 0;
  let assetResponse = () =>
    new Response('<!doctype html>', {
      status: 200,
      headers: { 'content-security-policy': "default-src 'self'; frame-ancestors 'none'" },
    });
  const env = {
    BUYER_ORIGIN: origin,
    BRIDGE_ANCESTORS: peer,
    ASSETS: {
      fetch: async () => {
        assetCalls++;
        return assetResponse();
      },
    },
  };
  const postRes = await worker.fetch(new Request(origin + '/bridge/action-bridge.html', { method: 'POST' }), env);
  assert.equal(postRes.status, 405);
  assert.equal((await postRes.json()).error, 'METHOD_DENIED');
  assert.equal(assetCalls, 0);
  for (const method of ['GET', 'HEAD']) {
    const ok = await worker.fetch(new Request(origin + '/bridge/action-bridge.html', { method }), env);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get('content-security-policy'), new RegExp('frame-ancestors ' + peer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }
  assetResponse = () => new Response('missing', { status: 404 });
  const missing = await worker.fetch(new Request(origin + '/bridge/action-bridge.html'), env);
  assert.equal(missing.status, 404);
  assetResponse = () => new Response('<!doctype html>', { status: 200 });
  const noCsp = await worker.fetch(new Request(origin + '/bridge/action-bridge.html'), env);
  assert.equal(noCsp.status, 503);
});

test('status cache misses honor edge admission limits before touching storage', async () => {
  let ledgerReads = 0;
  const limitKeys = [];
  let allow = false;
  const env = {
    BUYER_ORIGIN: origin,
    LIVE_ENABLED: '1',
    BUDGET_POOL: 'development',
    DEEPSEEK_API_KEY: 'test-placeholder',
    ADMISSION: {
      limit: async ({ key }) => {
        limitKeys.push(key);
        return { success: allow };
      },
    },
    LEDGER: {
      idFromName: () => 0,
      get: () => ({
        fetch: () => {
          ledgerReads++;
          return Response.json({ configured: true, conservativeNanoCny: 99 });
        },
      }),
    },
  };
  const statusReq = () => new Request(origin + '/live/status', { headers: { 'cf-connecting-ip': '2001:db8:1:2::9' } });
  const blocked = await worker.fetch(statusReq(), env);
  assert.equal(blocked.status, 429);
  assert.equal(ledgerReads, 0);
  assert.deepEqual(limitKeys, ['status:2001:db8:1:2::/64']);
  allow = true;
  assert.equal((await worker.fetch(statusReq(), env)).status, 200);
  assert.equal((await worker.fetch(statusReq(), env)).status, 200);
  assert.equal(ledgerReads, 1);
  assert.equal(limitKeys.length, 2);
});

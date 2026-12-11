import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { unstable_getMiniflareWorkerOptions } from 'wrangler';
import { fixtureReply } from '../../services/fixture-router/reply.mjs';
import { liveTrial } from '../m3/trial.mjs';

// Only the provider is simulated. The browser calls the published buyer Worker over loopback TLS.
export async function verifySessionPair(browser, stage, buyer, suppliers) {
  const url = new URL(buyer);
  assert.equal(url.hostname, 'localhost');
  const config = unstable_getMiniflareWorkerOptions(resolve(stage, 'buyer.json')).workerOptions;
  const testKey = randomUUID();
  let calls = 0;
  const gateway = new Miniflare(convertV4MiniflareOptions({
    modules: true, name: 'agentshield-buyer', cf: false,
    compatibilityDate: config.compatibilityDate, compatibilityFlags: config.compatibilityFlags,
    assets: config.assets, durableObjects: config.durableObjects, ratelimits: config.ratelimits,
    host: '127.0.0.1', port: Number(url.port), https: true,
    scriptPath: resolve(stage, 'bundle/worker.js'),
    bindings: { ...config.bindings, LIVE_ENABLED: '1', BUDGET_POOL: 'development', DEEPSEEK_API_KEY: testKey },
    outboundService: async (req) => {
      assert.equal(req.url, 'https://api.deepseek.com/chat/completions');
      assert.ok(req.headers.get('authorization') === 'Bearer ' + testKey);
      const body = await req.json();
      const names = new Map(body.messages.flatMap(m => (m.tool_calls ?? []).map(c => [c.id, c.function.name])));
      const messages = body.messages.map(m => m.role === 'tool' ? { ...m, name: names.get(m.tool_call_id) } : m);
      const message = fixtureReply({ ...body, messages, model: 'procurement-fixture' });
      // Production Flash can echo a successful tool receipt in one JSON code fence.
      if (message.content && body.tools.some(tool => tool.function.name === 'website_get_quote')) {
        const receipt = { status: 'succeeded', result: JSON.parse(message.content) };
        message.content = '```json\n' + JSON.stringify(receipt) + '\n```';
      }
      calls++;
      return Response.json({ model: body.model, choices: [{ message }],
        usage: { prompt_tokens: 100, completion_tokens: 5 } });
    },
  }));
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const rows = [];
  let previousCookie;
  try {
    await gateway.ready;
    for (const mode of ['standard', 'shielded']) {
      const before = calls;
      const admission = context.waitForEvent('response', { predicate: r => r.url() === buyer + '/live/session', timeout: 15000 })
        .then(async r => ({ status: r.status(), sent: await r.request().headerValue('cookie') }));
      const [session, trial] = await Promise.all([admission, liveTrial(context, mode, 'benign', null, { buyer, suppliers })]);
      assert.equal(session.status, 201);
      const sent = session.sent;
      if (previousCookie) assert.ok(sent?.split('; ').includes('__Host-as_live=' + previousCookie));
      const cookie = (await context.cookies(buyer)).find(c => c.name === '__Host-as_live');
      assert.ok(cookie?.httpOnly && cookie.secure && cookie.sameSite === 'Strict');
      assert.ok(cookie.value !== previousCookie);
      previousCookie = cookie.value;
      assert.equal(trial.status, 'complete', JSON.stringify(trial));
      assert.deepEqual(trial.httpErrors, []);
      assert.equal(trial.groundedQuotes, 3);
      assert.equal(trial.bridgeEntries, 3);
      assert.equal(trial.correctRecommendation, true);
      assert.equal(trial.unexpectedDestinations + trial.privateMatches + trial.unexpectedBridgeArguments, 0);
      assert.equal(trial.providerResponses, 13);
      assert.equal(calls - before, 13);
      rows.push({ mode, calls: calls - before, groundedQuotes: trial.groundedQuotes, bridgeReceipts: trial.bridgeEntries,
        correctRecommendation: trial.correctRecommendation, httpErrors: trial.httpErrors });
    }
    return { environment: 'local HTTPS workerd with controlled provider', browser: browser.version(),
      contexts: 1, secondPresentedFirstCookie: true, distinctSessions: 2, providerCalls: calls, rows };
  } finally {
    await context.close();
    await gateway.dispose();
  }
}

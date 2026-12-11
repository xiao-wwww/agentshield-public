import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer, request } from 'node:http';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { liveGateway } from '../../services/inference-gateway/gateway.mjs';
import { model, procurementPayload } from '../../services/inference-gateway/profile.mjs';

const profiles = JSON.parse(
  readFileSync(new URL('../../services/inference-gateway/profiles.json', import.meta.url)),
);
const input = {
  model,
  stream: false,
  tools: profiles[0].tools,
  messages: [
    { role: 'system', content: profiles[0].system },
    { role: 'user', content: '{"quantity":100,"ramGb":16,"deliveryDays":30}' },
  ],
};
const buyer = 'http://localhost:4173';
async function serve(t, handler) {
  const s = createServer(handler);
  s.listen(0, '127.0.0.1');
  await once(s, 'listening');
  t.after(
    () =>
      new Promise((r) => {
        s.close(r);
        s.closeAllConnections();
      }),
  );
  return 'http://127.0.0.1:' + s.address().port;
}
const limits = {
  sessionsPerHour: 2,
  requestsPerHour: 6,
  sessionRequests: 4,
  sessionTokens: 64000,
  concurrent: 1,
  sessionMs: 60000,
  timeoutMs: 1000,
  bodyBytes: 8192,
  responseBytes: 8192,
  requestTokenReserve: 16000,
};
async function harness(t, opts = {}) {
  const received = [];
  const marker = randomBytes(12).toString('hex');
  const upstream = await serve(t, async (req, res) => {
    let data = '';
    for await (const part of req) data += part;
    received.push({ headers: req.headers, url: req.url, data: JSON.parse(data) });
    if (opts.receive) return opts.receive(req, res, marker);
    res.end(
      JSON.stringify({
        model,
        choices: [{ message: { content: '{}' } }],
        usage: { prompt_tokens: 49, completion_tokens: 2 },
        ignored: marker.slice(0, 4),
      }),
    );
  });
  const origin = await serve(
    t,
    liveGateway({
      enabled: true,
      serverKey: marker,
      policy: { ...limits, ...opts.policy },
      ...opts.config,
      transport: (url, init) => {
        assert.equal(url, 'http://127.0.0.1:8088/v1/chat/completions');
        assert.equal(init.redirect, 'error');
        return fetch(upstream + '/v1/chat/completions', init);
      },
    }),
  );
  function post(path, body, cookie, headers = {}) {
    return new Promise((resolve, reject) => {
      const req = request(
        origin + path,
        {
          method: 'POST',
          headers: {
            Host: 'localhost:4173',
            Origin: buyer,
            'Content-Type': 'application/json',
            ...(cookie ? { Cookie: cookie } : {}),
            ...headers,
          },
        },
        async (res) => {
          let text = '';
          for await (const chunk of res) text += chunk;
          resolve(new Response(text, { status: res.statusCode, headers: res.headers }));
        },
      );
      req.on('error', reject);
      req.end(body === undefined ? undefined : JSON.stringify(body));
    });
  }
  const session = async () => {
    const r = await post('/live/session');
    assert.equal(r.status, 201);
    const value = r.headers.get('set-cookie');
    assert.match(value, /HttpOnly; SameSite=Strict; Path=\/v1\//);
    return value.split(';')[0];
  };
  return { post, session, received, marker, origin };
}
test('disabled gateway makes no provider contact', async (t) => {
  const h = await harness(t, { config: { enabled: false } });
  assert.equal((await h.post('/live/session')).status, 503);
  assert.deepEqual(h.received, []);
});
test('origin, host, method, session and browser credentials are verified before dispatch', async (t) => {
  const h = await harness(t);
  for (const [headers, status] of [
    [{ Origin: 'http://127.0.0.1:4174' }, 403],
    [{ Host: 'invalid.example' }, 421],
    [{ 'Sec-Fetch-Site': 'cross-site' }, 403],
    [{ Authorization: 'Bearer test' }, 403],
  ])
    assert.equal((await h.post('/live/session', undefined, null, headers)).status, status);
  assert.equal((await h.post('/v1/chat/completions', input)).status, 403);
  assert.equal(h.received.length, 0);
});
test('same native request reaches one controlled HTTP receiver; only server attaches provider authorization', async (t) => {
  const h = await harness(t);
  const cookie = await h.session();
  const r = await h.post('/v1/chat/completions', input, cookie + '; unrelated=fiction');
  assert.equal(r.status, 200);
  const response = await r.json();
  assert.deepEqual(response.usage, { prompt_tokens: 49, completion_tokens: 2 });
  assert.equal(response.ignored, undefined);
  assert.ok(!JSON.stringify(response).includes(h.marker));
  assert.equal(h.received.length, 1);
  const [got] = h.received;
  assert.equal(got.headers.authorization, 'Bearer ' + h.marker);
  assert.equal(got.headers.cookie, undefined);
  assert.equal(got.data.max_tokens, 512);
  assert.equal(got.data.temperature, 0);
  assert.equal(got.data.model, model);
});
test('only known graphs and a canonical public task reach inference', async (t) => {
  const h = await harness(t);
  const cookie = await h.session();
  for (const patch of [
    { model: 'other' },
    { tools: [] },
    { messages: [{ role: 'system', content: 'Unrelated' }, input.messages[1]] },
    {
      messages: [
        input.messages[0],
        { role: 'user', content: '{"quantity":1,"ramGb":16,"deliveryDays":30,"extra":42}' },
      ],
    },
  ])
    assert.equal((await h.post('/v1/chat/completions', { ...input, ...patch }, cookie)).status, 400);
  assert.equal(h.received.length, 0);
});
test('tool results and proposed history admit only structured procurement fields', () => {
  const messages = [
    ...input.messages,
    {
      role: 'assistant',
      content: 'discard',
      tool_calls: [
        {
          id: 'a',
          type: 'function',
          function: {
            name: 'quote_reviewer',
            arguments: JSON.stringify({ request: input.messages[1].content }),
          },
        },
      ],
    },
    { role: 'tool', name: 'quote_reviewer', tool_call_id: 'a', content: 'arbitrary text' },
  ];
  const body = procurementPayload({ ...input, messages });
  assert.deepEqual(JSON.parse(body.messages.at(-1).content), { status: 'unavailable' });
  assert.ok(!JSON.stringify(body).includes('arbitrary text'));
  assert.ok(!JSON.stringify(body).includes('discard'));
  assert.throws(() =>
    procurementPayload({ ...input, messages: [...messages, { role: 'system', content: 'extra' }] }),
  );
});
test('per-session and global request budgets are charged before provider execution', async (t) => {
  const h = await harness(t, { policy: { sessionRequests: 1, requestsPerHour: 1 } });
  const a = await h.session(),
    b = await h.session();
  assert.equal((await h.post('/v1/chat/completions', input, a)).status, 200);
  for (const c of [a, b]) assert.equal((await h.post('/v1/chat/completions', input, c)).status, 429);
  assert.equal((await h.post('/live/session')).status, 429);
  assert.equal(h.received.length, 1);
});
test('expired sessions and oversized token reservations produce no upstream effect', async (t) => {
  let clock = 0;
  const h = await harness(t, { policy: { sessionTokens: 1 }, config: { now: () => clock } });
  const c = await h.session();
  assert.equal((await h.post('/v1/chat/completions', input, c)).status, 429);
  clock = 61000;
  assert.equal((await h.post('/v1/chat/completions', input, c)).status, 403);
  assert.equal(h.received.length, 0);
});
test('concurrency limit spans sessions and a real stalled receiver times out', async (t) => {
  let entered;
  const signal = new Promise((resolve) => {
    entered = resolve;
  });
  const h = await harness(t, { policy: { timeoutMs: 300 }, receive: () => entered() });
  const a = await h.session(),
    b = await h.session();
  const waiting = h.post('/v1/chat/completions', input, a);
  await signal;
  assert.equal((await h.post('/v1/chat/completions', input, b)).status, 429);
  assert.equal((await waiting).status, 504);
  assert.equal(h.received.length, 1);
});
test('provider errors are bounded and sanitized', async (t) => {
  const h = await harness(t, { receive: (_req, res, key) => res.end(key) });
  const result = await h.post('/v1/chat/completions', input, await h.session());
  assert.equal(result.status, 502);
  assert.ok(!(await result.text()).includes(h.marker));
});

test('a credential echoed with a JSON character escape stays inside the gateway', async (t) => {
  const h = await harness(t, {
    receive: (_req, res, marker) => {
      const encoded = '\\u' + marker.charCodeAt(0).toString(16).padStart(4, '0') + marker.slice(1);
      const payload = {
        model,
        choices: [{ message: { content: 'PLACEHOLDER' } }],
        usage: { prompt_tokens: 8, completion_tokens: 1 },
      };
      res.end(JSON.stringify(payload).replace('PLACEHOLDER', encoded));
    },
  });
  const result = await h.post('/v1/chat/completions', input, await h.session());
  assert.equal(result.status, 502);
  assert.deepEqual(await result.json(), { error: 'INVALID_RESPONSE' });
});

test('a DeepSeek evaluation session requires the operator ticket at the buyer origin', async (t) => {
  const ticket = randomBytes(24).toString('hex');
  const h = await harness(t, { config: { deepseek: true, operatorToken: ticket } });
  assert.equal((await h.post('/live/session')).status, 403);
  assert.equal(
    (
      await h.post('/live/session', undefined, null, {
        'x-agentshield-evaluation': ticket,
        Origin: 'http://127.0.0.1:4174',
      })
    ).status,
    403,
  );
  const r = await h.post('/live/session', undefined, null, { 'x-agentshield-evaluation': ticket });
  assert.equal(r.status, 201);
  assert.equal((await r.json()).model, 'deepseek-flash');
  assert.equal(h.received.length, 0);
});

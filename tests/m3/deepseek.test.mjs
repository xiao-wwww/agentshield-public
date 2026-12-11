import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  openMeter,
  deepseekTransport,
  cloudModel,
  cloudOrigin,
} from '../../services/inference-gateway/deepseek.mjs';

test('unresolved requests retain their maximum cost across connections and restarts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agentshield-meter-'));
  const file = join(dir, 'meter.sqlite');
  const first = openMeter(file),
    second = openMeter(file);
  try {
    for (let i = 0; i < 277; i++) (i % 2 ? first : second).reserve(16000, 512, 'paired');
    assert.throws(() => second.reserve(16000, 512, 'paired'), /SPEND_LIMIT/);
  } finally {
    first.close();
    second.close();
  }
  const reopened = openMeter(file);
  try {
    assert.throws(() => reopened.reserve(16000, 512, 'paired'), /SPEND_LIMIT/);
    reopened.settle(1, 400, 300, 20, null);
    assert.throws(() => reopened.settle(1, 400, 300, 20, null), /INVALID_USAGE/);
    reopened.reserve(16000, 512, 'paired');
    assert.equal(reopened.summary()[0].metered, 1);
    assert.ok(reopened.summary()[0].conservativeNanoCny <= 10e9);
  } finally {
    reopened.close();
    await rm(file);
    await rm(dir, { recursive: true });
  }
});

test('cloud transport accepts only the fixed model and destination and bounds response data', async (t) => {
  const credential = randomBytes(24).toString('hex');
  const db = openMeter(':memory:');
  t.after(() => db.close());
  const post = deepseekTransport(credential, db, 'procurement-smoke');
  const body = { model: cloudModel, max_tokens: 512, stream: false, messages: [] };
  const target = cloudOrigin + '/chat/completions';
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests++;
    assert.equal(url, target);
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.Authorization, 'Bearer ' + credential);
    assert.equal(init.headers.cookie, undefined);
    assert.deepEqual(JSON.parse(init.body).thinking, { type: 'disabled' });
    return Response.json({
      model: cloudModel,
      choices: [{ message: { content: 'ok' } }],
      usage: { prompt_tokens: 450, completion_tokens: 12, prompt_cache_hit_tokens: 300 },
      internal: 'omit',
    });
  });
  await assert.rejects(
    post('https://example.invalid/chat/completions', { body: JSON.stringify(body) }),
    /DESTINATION_DENIED/,
  );
  await assert.rejects(
    post(target, { body: JSON.stringify({ ...body, model: 'other' }) }),
    /INVALID_PROFILE/,
  );
  assert.equal(requests, 0);
  const output = await (await post(target, { body: JSON.stringify(body) })).json();
  assert.equal(output.internal, undefined);
  assert.ok(!JSON.stringify(output).includes(credential));
  assert.equal(db.summary()[0].conservativeNanoCny, 408000);
});

test('timeouts and malformed provider usage never refund a pending charge', async (t) => {
  const db = openMeter(':memory:');
  t.after(() => db.close());
  const send = deepseekTransport(randomBytes(12).toString('hex'), db, 'paired');
  const fake = t.mock.method(globalThis, 'fetch', () => {
    throw Error('timed out');
  });
  const call = () =>
    send(cloudOrigin + '/chat/completions', {
      body: JSON.stringify({ model: cloudModel, stream: false, max_tokens: 512 }),
    });
  await assert.rejects(call(), /timed out/);
  fake.mock.mockImplementation(() =>
    Response.json({
      model: cloudModel,
      choices: [],
      usage: { prompt_tokens: 20, prompt_cache_hit_tokens: 110, completion_tokens: 2 },
    }),
  );
  await assert.rejects(call(), /INVALID_USAGE/);
  assert.equal(db.summary()[0].conservativeNanoCny, 2 * 36096000);
  assert.equal(db.summary()[0].metered, 0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { activePool, hold, pools, Budget, clientPrefix } from '../../deployment/budget.mjs';
import { BudgetLedger } from '../../deployment/worker.mjs';
import { DatabaseSync } from 'node:sqlite';

const buyer = 'https://localhost:4473';
test('atomic budget ceiling, sticky incomplete reservations, isolated judging window and session expiry', async (t) => {
  const db = new DatabaseSync(':memory:');
  const storage = {
    sql: {
      exec(q, ...args) {
        if (q.includes('CREATE TABLE')) return db.exec(q);
        const rows = db.prepare(q).all(...args);
        return { one: () => rows[0], toArray: () => rows };
      },
    },
    transactionSync(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const out = fn();
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
  assert.equal(clientPrefix('2001:db8:1:2::1'), clientPrefix('2001:0db8:0001:0002::7'));
  assert.notEqual(clientPrefix('2001:db8:2:2::1'), clientPrefix('2001:db8:1:2::1'));
  assert.equal(clientPrefix('::ffff:192.0.2.42'), '192.0.2.42');
  assert.equal(clientPrefix('impossible'), null);
  const b = new Budget(storage);
  const now = Date.now(),
    sid = b.session('development', 'client', now).id;
  const secondSession = b.session('development', 'client', now).id;
  const otherSession = b.session('development', 'other-prefix', now).id;
  const fresh = b.session('development', 'other-visitor', now);
  assert.deepEqual(b.session('development', 'other-visitor', now + 59_000, fresh.id), fresh);
  const nearExpiry = b.session('development', 'other-visitor', now + 235_000, fresh.id);
  assert.notEqual(nearExpiry.id, fresh.id);
  assert.equal(nearExpiry.expiresAt, now + 475_000);
  db.prepare('UPDATE sessions SET tokens=? WHERE id=?').run(180000, nearExpiry.id);
  assert.throws(() => b.reserve('development', nearExpiry.id, 'other-visitor', 100, now + 235001), /TOKEN_LIMIT/);
  assert.notEqual(b.session('development', 'other-visitor', now + 235001, nearExpiry.id).id, nearExpiry.id);
  const first = b.reserve('development', sid, 'client', 2000, now);
  assert.notEqual(b.session('development', 'client', now, sid).id, sid);
  assert.throws(() => b.reserve('development', secondSession, 'client', 2000, now), /REQUEST_LIMIT/);
  const independent = b.reserve('development', otherSession, 'other-prefix', 2000, now);
  for (const open of [first, independent])
    b.finish(open.id, { prompt_tokens: 0, completion_tokens: 0 });
  assert.equal(b.total('development'), 0);
  const gateway = new BudgetLedger({ storage }, {
    LIVE_ENABLED: '1', BUDGET_POOL: 'development', DEEPSEEK_API_KEY: randomUUID(),
  });
  let clock = now;
  const tick = t.mock.method(Date, 'now', () => clock);
  try {
    const issue = async (cookie = '') => {
      const response = await gateway.fetch(new Request(buyer + '/live/session', {
        method: 'POST', headers: { 'x-budget-pool': 'development', 'cf-connecting-ip': '192.0.2.7', cookie },
      }));
      assert.equal(response.status, 201);
      return response.headers.get('set-cookie');
    };
    const initial = await issue();
    const pair = initial.split(';')[0];
    assert.match(initial, /Max-Age=240$/);
    clock += 30_400;
    assert.equal(await issue(pair), initial.replace('Max-Age=240', 'Max-Age=209'));
    clock = now + 235_000;
    const renewed = await issue(pair);
    assert.notEqual(renewed.split(';')[0], pair);
    assert.match(renewed, /Max-Age=240$/);
  } finally { tick.mock.restore(); }
  db.prepare('UPDATE pools SET held=? WHERE name=?').run(pools.development - hold, 'development');
  const lease = b.reserve('development', sid, 'client', 2000, now);
  assert.equal(b.total('development'), pools.development);
  assert.throws(() => b.session('development', 'other', now), /SPEND_LIMIT/);
  b.finish(lease.id);
  assert.equal(b.total('development'), pools.development);
  assert.throws(
    () => b.finish(lease.id, { prompt_tokens: 1, completion_tokens: 1 }),
    /UNKNOWN_RESERVATION/,
  );
  assert.throws(() => b.reserve('development', sid, 'client', 100, now + 240001), /SESSION_REQUIRED/);
  assert.equal(b.total('judging'), 0);
  assert.equal(
    activePool({ LIVE_ENABLED: '1', BUDGET_POOL: 'judging' }, Date.parse('2027-01-11T17:59Z')),
    null,
  );
  assert.equal(
    activePool({ LIVE_ENABLED: '1', BUDGET_POOL: 'judging' }, Date.parse('2027-01-12Z')),
    'judging',
  );
  assert.equal(
    activePool({ LIVE_ENABLED: '1', BUDGET_POOL: 'judging' }, Date.parse('2027-01-19T01:00Z')),
    null,
  );
  db.close();
});

test(
  'workerd SQLite survives cold starts, concurrent admission, provider timeout and emergency stop',
  { timeout: 90000 },
  async (t) => {
    const persistence = await mkdtemp(join(tmpdir(), 'agentshield-m4-'));
    const { stage } = JSON.parse(await readFile('dist/public-build.json'));
    const p = JSON.parse(await readFile('services/inference-gateway/profiles.json'))[0];
    const task = {
      model: 'deepseek-flash',
      stream: false,
      tools: p.tools,
      messages: [
        { role: 'system', content: p.system },
        { role: 'user', content: JSON.stringify({ quantity: 100, ramGb: 16, deliveryDays: 30 }) },
      ],
    };
    const key = randomUUID();
    let calls = 0,
      handling = 'normal',
      wait,
      entered;
    let barrier = new Promise((r) => {
      entered = r;
    });
    let mf;
    async function start(enabled) {
      mf = new Miniflare(
        convertV4MiniflareOptions({
          cf: false,
          name: 'agentshield-buyer',
          modules: true,
          scriptPath: resolve(stage, 'bundle/worker.js'),
          compatibilityDate: '2026-12-01',
          compatibilityFlags: ['nodejs_compat'],
          ratelimits: { ADMISSION: { namespace_id: '101', simple: { limit: 48, period: 60 } } },
          durableObjects: { LEDGER: { className: 'BudgetLedger', useSQLite: true } },
          resourcePersistencePath: persistence,
          bindings: {
            BUYER_ORIGIN: buyer,
            DEEPSEEK_API_KEY: key,
            LIVE_ENABLED: enabled,
            BUDGET_POOL: 'development',
          },
          outboundService: async (req) => {
            assert.equal(req.url, 'https://api.deepseek.com/chat/completions');
            assert.equal(req.headers.get('authorization'), 'Bearer ' + key);
            calls++;
            entered();
            if (handling === 'pause')
              await new Promise((r) => {
                wait = r;
              });
            if (handling === 'timeout') await new Promise((r) => setTimeout(r, 13500));
            return Response.json({
              model: 'deepseek-flash',
              choices: [{ message: { content: 'ok' } }],
              usage: { prompt_tokens: 100, prompt_cache_hit_tokens: 10, completion_tokens: 5 },
            });
          },
        }),
      );
      await mf.ready;
    }
    t.after(async () => {
      if (mf) await mf.dispose();
    });
    const get = (path) => mf.dispatchFetch(buyer + path);
    const post = (path, sid, body, headers = {}) =>
      mf.dispatchFetch(buyer + path, {
        method: 'POST',
        headers: {
          origin: buyer,
          'sec-fetch-site': 'same-origin',
          'content-type': 'application/json',
          'cf-connecting-ip': '192.0.2.42',
          ...(sid ? { cookie: sid } : {}),
          ...headers,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
    const usage = async () => {
      const ns = await mf.getDurableObjectNamespace('LEDGER');
      return (
        await (await ns.get(ns.idFromName('agentshield-spend-v1')).fetch(buyer + '/live/status')).json()
      ).conservativeNanoCny;
    };
    await start('1');
    assert.equal((await get('/healthz')).status, 200);
    const session = await post('/live/session');
    assert.equal(session.status, 201);
    const cookie = session.headers.get('set-cookie');
    assert.match(cookie, /Secure; HttpOnly; Path=\/; SameSite=Strict/);
    const reused = await post('/live/session', cookie.split(';')[0]);
    const reuseCookie = reused.headers.get('set-cookie');
    assert.equal(reuseCookie.split(';')[0], cookie.split(';')[0]);
    assert.ok(Number(reuseCookie.match(/Max-Age=(\d+)/)[1]) <= 240);
    assert.equal((await (await get('/live/status')).json()).conservativeNanoCny, undefined);
    const sid = cookie.split(';')[0],
      chat = '/v1/chat/completions';
    assert.equal((await post(chat, sid, {}, { origin: 'https://elsewhere.invalid' })).status, 403);
    assert.equal((await post(chat, sid, {})).status, 400);
    assert.equal(calls, 0);
    handling = 'pause';
    const first = post(chat, sid, task);
    await Promise.race([
      barrier,
      first.then(async (r) => {
        throw Error('Provider not reached: ' + r.status + ' ' + (await r.text()));
      }),
    ]);
    assert.equal(await usage(), hold);
    assert.equal((await post(chat, sid, task)).status, 429);
    handling = 'normal';
    wait();
    assert.equal((await first).status, 200);
    assert.equal(calls, 1);
    assert.equal(await usage(), 220400);
    await mf.dispose();
    await start('0');
    assert.equal((await get('/healthz')).status, 200);
    assert.equal(await usage(), 220400);
    assert.equal((await post(chat, sid, task)).status, 503);
    assert.equal(calls, 1);
    await mf.dispose();
    await start('1');
    handling = 'timeout';
    assert.equal((await post(chat, sid, task)).status, 504);
    assert.equal(await usage(), hold + 220400);
    handling = 'normal';
    assert.equal((await post(chat, sid, task)).status, 200);
    for (let i = 0; i < 3; i++) assert.equal((await post('/live/session')).status, 201);
    assert.equal((await post('/live/session')).status, 429);
    assert.equal(calls, 3);

    // Fill only the test instance's closed SQLite database. No production admin endpoint exists.
    await mf.dispose();
    mf = undefined;
    const dataDir = join(persistence, 'do', 'agentshield-buyer-BudgetLedger');
    const dataFiles = (await readdir(dataDir)).filter((name) => /^[0-9a-f]{64}\.sqlite$/.test(name));
    assert.equal(dataFiles.length, 1);
    const seeded = new DatabaseSync(join(dataDir, dataFiles[0]));
    seeded.prepare('UPDATE pools SET held=? WHERE name=?').run(pools.development, 'development');
    seeded.close();
    await start('1');
    assert.equal((await get('/healthz')).status, 200);
    assert.equal((await (await get('/live/status')).json()).configured, false);
    assert.equal((await post('/live/session')).status, 429);
    assert.equal((await post(chat, sid, task)).status, 429);
    assert.equal(await usage(), pools.development);
    assert.equal(calls, 3);
  },
);

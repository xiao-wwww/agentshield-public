import { Budget, activePool, pools, hold, clientPrefix } from './budget.mjs';
import { procurementPayload } from '../services/inference-gateway/profile.mjs';
import { completion, limits } from '../services/inference-gateway/contract.mjs';
import { fixtureReply } from '../services/fixture-router/reply.mjs';

const model = 'deepseek-flash';
const cookie = '__Host-as_live';
function sessionId(req) {
  return (
    (req.headers.get('cookie') ?? '')
      .split(';')
      .map((v) => v.trim())
      .find((v) => v.startsWith(cookie + '='))
      ?.slice(cookie.length + 1) ?? ''
  );
}
const publicStatus = new WeakMap();
const respond = (status, value, headers = {}) =>
  Response.json(value, {
    status,
    headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });
const fail = (status, error) => respond(status, { error });
async function readBounded(body, cap) {
  if (!body) throw Error('MISSING_BODY');
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0,
    text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      if ((bytes += value.length) > cap) {
        await reader.cancel();
        throw Error('BODY_LIMIT');
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

export class BudgetLedger {
  constructor(ctx, env) {
    this.env = env;
    this.budget = new Budget(ctx.storage);
  }
  async fetch(req) {
    const path = new URL(req.url).pathname;
    const pool = activePool(this.env, Date.now());
    const enabled = Boolean(pool && this.env.DEEPSEEK_API_KEY);
    if (path === '/live/status' || path === '/healthz') {
      const used = this.budget.total(pool ?? 'development');
      return path === '/healthz'
        ? respond(200, { status: 'ok', storage: 'ready', inferenceCalls: 0 })
        : respond(200, {
            provider: 'DeepSeek',
            model,
            configured: enabled && used + hold <= pools[pool],
            pool,
            conservativeNanoCny: used,
            capNanoCny: pool ? pools[pool] : 0,
          });
    }
    if (!enabled || req.headers.get('x-budget-pool') !== pool) return fail(503, 'LIVE_DISABLED');
    const ip = req.headers.get('cf-connecting-ip');
    if (!ip || !/^[a-fA-F0-9:.]{2,45}$/.test(ip)) return fail(403, 'CLIENT_REQUIRED');
    const tag = await this.budget.ipTag(ip);
    let lease;
    try {
      if (path === '/live/session') {
        if (req.body && (await readBounded(req.body, 1)).length) return fail(400, 'EMPTY_BODY_REQUIRED');
        const session = this.budget.session(pool, tag, Date.now(), sessionId(req));
        const maxAge = Math.floor((session.expiresAt - Date.now()) / 1000);
        return respond(
          201,
          { provider: 'Live', model },
          { 'set-cookie': cookie + '=' + session.id + '; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age=' + maxAge },
        );
      }
      const session = sessionId(req);
      if (!/^[a-f0-9-]{36}$/.test(session)) return fail(403, 'SESSION_REQUIRED');
      let serialized;
      try {
        const body = procurementPayload(JSON.parse(await readBounded(req.body, limits.bodyBytes)), model);
        serialized = JSON.stringify({ ...body, thinking: { type: 'disabled' } });
      } catch {
        return fail(400, 'INVALID_PROFILE');
      }
      const tokens = new TextEncoder().encode(serialized).length + 1024 + 512;
      lease = this.budget.reserve(pool, session, tag, tokens, Date.now());
      const signal = AbortSignal.timeout(Math.max(1, lease.until - Date.now()));
      try {
        const upstream = await fetch('https://api.deepseek.com/chat/completions', {
          method: 'POST',
          redirect: 'manual',
          signal,
          headers: {
            'content-type': 'application/json',
            authorization: 'Bearer ' + this.env.DEEPSEEK_API_KEY,
          },
          body: serialized,
        });
        if (!upstream.ok) {
          await upstream.body?.cancel();
          return fail(502, 'PROVIDER_UNAVAILABLE');
        }
        const raw = await readBounded(upstream.body, limits.responseBytes);
        const result = completion(raw, model);
        if (
          raw.includes(this.env.DEEPSEEK_API_KEY) ||
          JSON.stringify(result).includes(this.env.DEEPSEEK_API_KEY) ||
          result.usage.prompt_tokens + result.usage.completion_tokens > tokens
        )
          throw Error('INVALID_RESPONSE');
        this.budget.finish(lease.id, JSON.parse(raw).usage);
        lease = undefined;
        return respond(200, result);
      } catch {
        return fail(
          signal.aborted ? 504 : 502,
          signal.aborted ? 'PROVIDER_TIMEOUT' : 'PROVIDER_UNAVAILABLE',
        );
      }
    } catch (err) {
      if (err.message === 'SESSION_REQUIRED') return fail(403, err.message);
      if (['TOKEN_LIMIT', 'REQUEST_LIMIT', 'SESSION_LIMIT', 'SPEND_LIMIT'].includes(err.message))
        return fail(429, err.message);
      return fail(503, 'GATEWAY_UNAVAILABLE');
    } finally {
      if (lease) this.budget.finish(lease.id);
    }
  }
}
const routes = new Set([
  '/healthz',
  '/live/status',
  '/live/session',
  '/v1/chat/completions',
  '/fixture/v1/chat/completions',
]);
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.origin !== env.BUYER_ORIGIN) return fail(421, 'HOST_DENIED');
    if (url.pathname === '/bridge/action-bridge.html' && env.ASSETS) {
      if (req.method !== 'GET' && req.method !== 'HEAD') return fail(405, 'METHOD_DENIED');
      const asset = await env.ASSETS.fetch(req);
      if (asset.status >= 400) return asset;
      const csp = asset.headers.get('content-security-policy');
      if (asset.status === 304 && !csp) return asset;
      if (!env.BRIDGE_ANCESTORS || !csp?.includes("frame-ancestors 'none'"))
        return fail(503, 'BRIDGE_UNAVAILABLE');
      const headers = new Headers(asset.headers);
      headers.set(
        'content-security-policy',
        csp.replace("frame-ancestors 'none'", 'frame-ancestors ' + env.BRIDGE_ANCESTORS),
      );
      return new Response(asset.body, { status: asset.status, headers });
    }
    if (!routes.has(url.pathname)) return env.ASSETS ? env.ASSETS.fetch(req) : fail(404, 'NOT_FOUND');
    if (url.search || req.headers.has('authorization')) return fail(403, 'REQUEST_DENIED');
    if (['/healthz', '/live/status'].includes(url.pathname)) {
      if (req.method !== 'GET') return fail(405, 'METHOD_DENIED');
      if (url.pathname === '/healthz')
        return respond(200, { status: 'ok', component: 'edge', inferenceCalls: 0 });
    } else if (
      req.method !== 'POST' ||
      req.headers.get('origin') !== env.BUYER_ORIGIN ||
      req.headers.get('sec-fetch-site') !== 'same-origin' ||
      req.headers.get('content-type') !== 'application/json'
    ) {
      return fail(403, 'ORIGIN_DENIED');
    }
    if (url.pathname.startsWith('/fixture/')) {
      if (req.headers.has('cookie')) return fail(403, 'CREDENTIALS_DENIED');
      try {
        const message = fixtureReply(JSON.parse(await readBounded(req.body, limits.bodyBytes)));
        return respond(200, { model: 'procurement-fixture', choices: [{ message }] });
      } catch {
        return fail(400, 'INVALID_FIXTURE');
      }
    }
    try {
      const ledger = env.LEDGER.get(env.LEDGER.idFromName('agentshield-spend-v1'));
      const now = Date.now();
      const pool = activePool(env, now);
      if (req.method === 'GET') {
        const cached = publicStatus.get(env);
        if (cached && cached.until > now && cached.pool === pool) return respond(200, cached.value);
        const statusPrefix = clientPrefix(req.headers.get('cf-connecting-ip'));
        if (
          env.ADMISSION &&
          statusPrefix &&
          !(await env.ADMISSION.limit({ key: 'status:' + statusPrefix })).success
        )
          return fail(429, 'REQUEST_LIMIT');
        const status = await ledger.fetch(req);
        if (!status.ok) return fail(503, 'STORAGE_UNAVAILABLE');
        const { configured } = await status.json();
        const value = {
          provider: 'DeepSeek',
          model,
          configured: Boolean(pool && env.DEEPSEEK_API_KEY && configured),
          storage: 'ready',
        };
        publicStatus.set(env, { until: now + 10000, pool, value });
        return respond(200, value);
      }
      if (!pool || !env.DEEPSEEK_API_KEY) return fail(503, 'LIVE_DISABLED');
      const prefix = clientPrefix(req.headers.get('cf-connecting-ip'));
      if (!prefix) return fail(403, 'CLIENT_REQUIRED');
      if (!(await env.ADMISSION.limit({ key: prefix })).success) return fail(429, 'REQUEST_LIMIT');
      // Compare the edge and storage versions' release controls during a rolling update.
      const internal = new Request(req);
      internal.headers.set('x-budget-pool', pool);
      return await ledger.fetch(internal);
    } catch {
      return fail(503, 'STORAGE_UNAVAILABLE');
    }
  },
};

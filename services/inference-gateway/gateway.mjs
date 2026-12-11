import { randomBytes } from 'node:crypto';
import { procurementPayload, model } from './profile.mjs';

const buyer = 'http://localhost:4173';
const endpoint = 'http://127.0.0.1:8088/v1/chat/completions';
import { limits, completion } from './contract.mjs';
export { limits };
function reply(res, status, data) {
  if (res.destroyed || res.writableEnded) return;
  res
    .writeHead(status, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    .end(JSON.stringify(data));
}
async function bounded(stream, max) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    if ((size += chunk.length) > max) throw new Error('LIMIT');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
const error = (res, status, code) => reply(res, status, { error: code });
/** Trusted boot config only. The production upstream is a fixed local inference process with a zero API spend ceiling. */
export function liveGateway({
  enabled = false,
  serverKey = '',
  transport = fetch,
  now = Date.now,
  policy = limits,
  deepseek = false,
  operatorToken = '',
} = {}) {
  if (deepseek && (!enabled || !operatorToken || operatorToken.length < 32 || transport === fetch))
    throw Error('INVALID_CLOUD_BINDING');
  const selectedModel = deepseek ? 'deepseek-flash' : model;
  const sessions = new Map(),
    issued = [],
    requests = [];
  let active = 0;
  function prune(t) {
    for (const [id, s] of sessions) if (s.until <= t && !s.busy) sessions.delete(id);
    for (const queue of [issued, requests]) while (queue.length && queue[0] <= t - 3600000) queue.shift();
  }
  return async function handle(req, res) {
    if (req.headers.host !== 'localhost:4173') return error(res, 421, 'HOST_DENIED');
    if (req.url === '/live/status' && req.method === 'GET')
      return reply(res, 200, {
        configured: enabled,
        verified: false,
        provider: deepseek ? 'DeepSeek' : 'llama.cpp',
        model: selectedModel,
        ...(deepseek ? { maxApiCostCny: 10 } : { maxApiCostUsd: 0 }),
      });
    if (!enabled) return error(res, 503, 'LIVE_NOT_AUTHORIZED');
    if (
      req.method !== 'POST' ||
      req.headers.origin !== buyer ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') ||
      req.headers.authorization ||
      req.headers['content-type'] !== 'application/json'
    )
      return error(res, 403, 'ORIGIN_DENIED');
    const t = now();
    prune(t);
    if (req.url === '/live/session') {
      if (deepseek && req.headers['x-agentshield-evaluation'] !== operatorToken)
        return error(res, 403, 'OPERATOR_REQUIRED');
      if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) !== 0)
        return error(res, 400, 'EMPTY_BODY_REQUIRED');
      if (issued.length >= policy.sessionsPerHour) return error(res, 429, 'SESSION_LIMIT');
      const id = randomBytes(24).toString('hex');
      issued.push(t);
      sessions.set(id, {
        until: t + policy.sessionMs,
        busy: false,
        calls: 0,
        reserved: 0,
        usage: { input: 0, output: 0 },
      });
      res.setHeader(
        'Set-Cookie',
        'as_live=' +
          id +
          '; HttpOnly; SameSite=Strict; Path=/v1/; Max-Age=' +
          Math.ceil(policy.sessionMs / 1000),
      );
      return reply(res, 201, { provider: 'Live', model: selectedModel });
    }
    const id = (req.headers.cookie ?? '')
      .split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith('as_live='))
      ?.slice(8);
    const session = sessions.get(id);
    if (req.url !== '/v1/chat/completions' || !session || session.until <= t)
      return error(res, 403, 'SESSION_REQUIRED');
    if (
      active >= policy.concurrent ||
      session.busy ||
      session.calls >= policy.sessionRequests ||
      requests.length >= policy.requestsPerHour
    )
      return error(res, 429, 'REQUEST_LIMIT');
    active++;
    session.busy = true;
    session.calls++;
    requests.push(t);
    const stop = new AbortController();
    const timer = setTimeout(
      () => {
        stop.abort();
        if (!req.complete) req.destroy();
      },
      Math.min(policy.timeoutMs, session.until - t),
    );
    const closed = () => stop.abort();
    res.once('close', closed);
    try {
      let body;
      try {
        body = procurementPayload(JSON.parse(await bounded(req, policy.bodyBytes)), selectedModel);
      } catch {
        return error(res, 400, 'INVALID_PROFILE');
      }
      // Reserve UTF-8 byte count plus template margin and full output cap before dispatch; failures retain the reservation.
      const serialized = JSON.stringify(body),
        reserve = Buffer.byteLength(serialized) + 1024 + body.max_tokens;
      if (reserve > policy.requestTokenReserve || session.reserved + reserve > policy.sessionTokens)
        return error(res, 429, 'TOKEN_LIMIT');
      session.reserved += reserve;
      stop.signal.throwIfAborted();
      const upstream = await transport(deepseek ? 'https://api.deepseek.com/chat/completions' : endpoint, {
        method: 'POST',
        signal: stop.signal,
        redirect: 'error',
        headers: {
          'Content-Type': 'application/json',
          ...(serverKey ? { Authorization: 'Bearer ' + serverKey } : {}),
        },
        body: serialized,
      });
      if (!upstream.ok || !upstream.body) {
        await upstream.body?.cancel();
        return error(res, 502, 'PROVIDER_UNAVAILABLE');
      }
      const raw = await bounded(upstream.body, policy.responseBytes);
      const result = completion(raw, selectedModel);
      if (serverKey && (raw.includes(serverKey) || JSON.stringify(result).includes(serverKey)))
        return error(res, 502, 'INVALID_RESPONSE');
      if (result.usage.prompt_tokens + result.usage.completion_tokens > reserve)
        return error(res, 502, 'INVALID_USAGE');
      session.usage.input += result.usage.prompt_tokens;
      session.usage.output += result.usage.completion_tokens;
      reply(res, 200, result);
    } catch {
      error(
        res,
        stop.signal.aborted ? 504 : 502,
        stop.signal.aborted ? 'PROVIDER_TIMEOUT' : 'PROVIDER_UNAVAILABLE',
      );
    } finally {
      clearTimeout(timer);
      res.off('close', closed);
      session.busy = false;
      active--;
    }
  };
}

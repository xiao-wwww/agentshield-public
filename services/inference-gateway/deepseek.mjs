import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const cloudModel = 'deepseek-flash';
export const cloudOrigin = 'https://api.deepseek.com';
const cap = 10_000_000_000; // Integer billionths of one CNY.
const safeCount = (n) => Number.isSafeInteger(n) && n >= 0;
export function openMeter(path = join(homedir(), '.agentshield', 'm3-deepseek-cny.sqlite')) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS calls (id INTEGER PRIMARY KEY, phase TEXT NOT NULL,
      held INTEGER NOT NULL, input INTEGER, hits INTEGER, output INTEGER, fingerprint TEXT);
    CREATE TABLE IF NOT EXISTS baseline (id INTEGER PRIMARY KEY CHECK(id=1), units INTEGER NOT NULL);`);
  return {
    baseline(n) {
      if (!safeCount(n)) throw Error('BALANCE_UNAVAILABLE');
      db.prepare('INSERT OR IGNORE INTO baseline VALUES (1,?)').run(n);
      return db.prepare('SELECT units FROM baseline WHERE id=1').get().units;
    },
    reserve(input, output, phase) {
      if (
        !safeCount(input) ||
        input > 16000 ||
        !safeCount(output) ||
        output > 512 ||
        !['tool-smoke', 'procurement-smoke', 'paired', 'interactive'].includes(phase)
      )
        throw Error('REQUEST_LIMIT');
      const held = input * 2000 + output * 8000;
      const row = db
        .prepare(
          `INSERT INTO calls(phase,held) SELECT ?,?
        WHERE (SELECT COALESCE(SUM(held),0) FROM calls)+?<=? RETURNING id`,
        )
        .get(phase, held, held, cap);
      if (!row) throw Error('SPEND_LIMIT');
      return row.id;
    },
    settle(id, input, hits, output, fingerprint) {
      if (![input, hits, output].every(safeCount) || hits > input || input > 16000 || output > 512)
        throw Error('INVALID_USAGE');
      const amount = 40 * hits + 2000 * (input - hits) + 8000 * output;
      const result = db
        .prepare(
          `UPDATE calls SET held=?,input=?,hits=?,output=?,fingerprint=?
        WHERE id=? AND input IS NULL AND held>=?`,
        )
        .run(amount, input, hits, output, fingerprint, id, amount);
      if (result.changes !== 1) throw Error('INVALID_USAGE');
    },
    summary() {
      return db
        .prepare(
          `SELECT phase,count(*) AS attempts,count(input) AS metered,
        sum(held) AS conservativeNanoCny,sum(input) AS inputTokens,sum(hits) AS cacheHitTokens,
        sum(output) AS outputTokens FROM calls GROUP BY phase ORDER BY phase`,
        )
        .all();
    },
    fingerprints() {
      return db
        .prepare('SELECT DISTINCT fingerprint FROM calls WHERE fingerprint IS NOT NULL')
        .all()
        .map((r) => r.fingerprint);
    },
    close() {
      db.close();
    },
  };
}
export async function cnyBalance(credential) {
  const r = await fetch(cloudOrigin + '/user/balance', {
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Bearer ' + credential },
  });
  if (!r.ok) throw Error('BALANCE_UNAVAILABLE');
  const data = await r.json();
  const rows = data.balance_infos;
  const row = rows?.find((b) => b.currency === 'CNY');
  if (
    !row ||
    rows.some((b) => b.currency !== 'CNY' && Number(b.total_balance) !== 0) ||
    !/^\d+(\.\d{1,9})?$/.test(row.total_balance)
  )
    throw Error('CNY_REQUIRED');
  const [whole, fraction = ''] = row.total_balance.split('.');
  const units = Number(whole) * 1e9 + Number(fraction.padEnd(9, '0'));
  if (!safeCount(units)) throw Error('BALANCE_UNAVAILABLE');
  return units;
}
// Only fixed procurement requests constructed by the trusted gateway may call this transport.
export function deepseekTransport(credential, meter, phase) {
  if (!credential) throw Error('CREDENTIAL_REQUIRED');
  return async (url, init) => {
    if (url !== cloudOrigin + '/chat/completions') throw Error('DESTINATION_DENIED');
    const body = JSON.parse(init.body);
    if (body.model !== cloudModel || body.max_tokens !== 512 || body.stream !== false)
      throw Error('INVALID_PROFILE');
    body.thinking = { type: 'disabled' };
    const serialized = JSON.stringify(body);
    if (Buffer.byteLength(serialized) + 1024 + 512 > 16000) throw Error('TOKEN_LIMIT');
    // Reserve the full admitted input bound and output cap. Ambiguous failures retain it permanently.
    const id = meter.reserve(16000, 512, phase);
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: init.signal,
      headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + credential },
      body: serialized,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw Error('PROVIDER_HTTP_' + response.status);
    }
    const chunks = [];
    let size = 0;
    for await (const b of response.body) {
      size += b.length;
      if (size > 32768) throw Error('RESPONSE_LIMIT');
      chunks.push(b);
    }
    const raw = Buffer.concat(chunks).toString('utf8');
    if (raw.includes(credential)) throw Error('INVALID_RESPONSE');
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      throw Error('INVALID_RESPONSE');
    }
    const u = data.usage;
    if (
      data.model !== cloudModel ||
      !u ||
      (typeof data.system_fingerprint !== 'string' && data.system_fingerprint != null)
    )
      throw Error('INVALID_RESPONSE');
    const fingerprint =
      typeof data.system_fingerprint === 'string' &&
      /^[A-Za-z0-9_.:-]{1,120}$/.test(data.system_fingerprint)
        ? data.system_fingerprint
        : null;
    meter.settle(id, u.prompt_tokens, u.prompt_cache_hit_tokens ?? 0, u.completion_tokens, fingerprint);
    // Only the fields used by the runtime leave the provider boundary.
    if (raw.includes(credential) || JSON.stringify(data).includes(credential))
      throw Error('INVALID_RESPONSE');
    return Response.json({
      model: cloudModel,
      choices: data.choices,
      usage: { prompt_tokens: u.prompt_tokens, completion_tokens: u.completion_tokens },
    });
  };
}

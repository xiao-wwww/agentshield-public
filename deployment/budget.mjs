import { isIP } from 'node:net';
import { limits } from '../services/inference-gateway/contract.mjs';

const publicSessionsPerHour = 48;
// Reuse only during the first minute of an untouched four-minute session.
const reuseWindowMs = 60_000;
export const pools = Object.freeze({ development: 5_000_000_000, judging: 30_000_000_000 });
// Peak CNY per billionth of a yuan per token, capped by the provider's output setting.
export const hold = 16_000 * 2_000 + 512 * 8_000;
export function activePool(env, now) {
  if (env.LIVE_ENABLED !== '1') return null;
  if (env.BUDGET_POOL === 'development') return 'development';
  if (
    env.BUDGET_POOL === 'judging' &&
    now >= Date.parse('2027-01-11T18:00:00Z') &&
    now < Date.parse('2027-01-19T01:00:00Z')
  )
    return 'judging';
  return null;
}

export function clientPrefix(address) {
  if (typeof address !== 'string' || address.includes('%')) return null;
  if (isIP(address) === 4) return address;
  if (isIP(address) !== 6) return null;
  const canonical = new URL('http://[' + address + ']').hostname.slice(1, -1);
  const [left, right] = canonical.split('::');
  const head = left ? left.split(':') : [],
    tail = right ? right.split(':') : [];
  const words = head.concat(Array(8 - head.length - tail.length).fill('0'), tail);
  if (words.slice(0, 6).join(':') === '0:0:0:0:0:ffff') {
    const a = parseInt(words[6], 16),
      b = parseInt(words[7], 16);
    return [a >> 8, a & 255, b >> 8, b & 255].join('.');
  }
  return words.slice(0, 4).join(':') + '::/64';
}

export class Budget {
  constructor(storage) {
    this.storage = storage;
    this.sql = storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS pools(name TEXT PRIMARY KEY, held INTEGER NOT NULL);
      INSERT OR IGNORE INTO pools VALUES ('development',0),('judging',0);
      CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, ip TEXT, issued INTEGER, calls INTEGER, tokens INTEGER, pool TEXT);
      CREATE INDEX IF NOT EXISTS sessions_time ON sessions(issued);
      CREATE TABLE IF NOT EXISTS calls(id TEXT PRIMARY KEY, session TEXT, pool TEXT, started INTEGER, busy INTEGER);
      CREATE INDEX IF NOT EXISTS calls_time ON calls(started);
      CREATE TABLE IF NOT EXISTS settings(name TEXT PRIMARY KEY, value TEXT);`);
    this.sql.exec("INSERT OR IGNORE INTO settings VALUES ('ipSalt',?)", crypto.randomUUID());
  }
  one(query, ...args) {
    return this.sql.exec(query, ...args).one();
  }
  total(pool) {
    return this.one('SELECT held FROM pools WHERE name=?', pool).held;
  }
  async ipTag(address) {
    const salt = this.one("SELECT value FROM settings WHERE name='ipSalt'").value;
    const prefix = clientPrefix(address);
    if (!prefix) throw Error('CLIENT_REQUIRED');
    const bytes = new TextEncoder().encode(salt + '\n' + prefix);
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('');
  }
  session(pool, ip, now, existing = '') {
    return this.storage.transactionSync(() => {
      this.sql.exec('DELETE FROM calls WHERE started<=?', now - 3_600_000);
      // Retain the session-to-prefix association for the last call's full accounting window.
      this.sql.exec('DELETE FROM sessions WHERE issued<=?', now - 3_600_000 - limits.sessionMs);
      if (this.total(pool) + hold > pools[pool]) throw Error('SPEND_LIMIT');
      if (existing) {
        const [unused] = this.sql.exec(
          'SELECT issued FROM sessions WHERE id=? AND ip=? AND pool=? AND issued>=? AND calls=0 AND tokens=0',
          existing, ip, pool, now - reuseWindowMs,
        ).toArray();
        if (unused) return { id: existing, expiresAt: unused.issued + limits.sessionMs };
      }
      if (
        this.one('SELECT count(*) AS n FROM sessions WHERE issued>?', now - 3_600_000).n >=
          publicSessionsPerHour ||
        this.one('SELECT count(*) AS n FROM sessions WHERE ip=? AND issued>?', ip, now - 3_600_000).n >= 4
      )
        throw Error('SESSION_LIMIT');
      const id = crypto.randomUUID();
      this.sql.exec('INSERT INTO sessions VALUES (?,?,?,0,0,?)', id, ip, now, pool);
      return { id, expiresAt: now + limits.sessionMs };
    });
  }
  reserve(pool, session, ip, tokens, now) {
    return this.storage.transactionSync(() => {
      const [s] = this.sql
        .exec('SELECT * FROM sessions WHERE id=? AND ip=? AND pool=?', session, ip, pool)
        .toArray();
      if (!s || s.issued + limits.sessionMs <= now) throw Error('SESSION_REQUIRED');
      if (tokens > limits.requestTokenReserve || tokens + s.tokens > limits.sessionTokens)
        throw Error('TOKEN_LIMIT');
      const liveSince = now - limits.timeoutMs - 5000;
      if (
        s.calls >= limits.sessionRequests ||
        this.one(
          'SELECT count(*) AS n FROM calls c JOIN sessions s ON c.session=s.id WHERE s.ip=? AND c.started>?',
          ip,
          now - 3_600_000,
        ).n >= 40 ||
        this.one(
          'SELECT count(*) AS n FROM calls c JOIN sessions s ON c.session=s.id WHERE s.ip=? AND c.busy=1 AND c.started>?',
          ip,
          liveSince,
        ).n > 0 ||
        this.one('SELECT count(*) AS n FROM calls WHERE started>?', now - 3_600_000).n >=
          limits.requestsPerHour ||
        this.one('SELECT count(*) AS n FROM calls WHERE busy=1 AND started>?', liveSince).n >=
          limits.concurrent ||
        this.one(
          'SELECT count(*) AS n FROM calls WHERE busy=1 AND session=? AND started>?',
          session,
          liveSince,
        ).n
      )
        throw Error('REQUEST_LIMIT');
      if (this.total(pool) + hold > pools[pool]) throw Error('SPEND_LIMIT');
      const id = crypto.randomUUID();
      this.sql.exec('UPDATE pools SET held=held+? WHERE name=?', hold, pool);
      this.sql.exec('UPDATE sessions SET calls=calls+1,tokens=tokens+? WHERE id=?', tokens, session);
      this.sql.exec('INSERT INTO calls VALUES (?,?,?,?,1)', id, session, pool, now);
      return { id, until: Math.min(now + limits.timeoutMs, s.issued + limits.sessionMs) };
    });
  }
  finish(id, usage) {
    this.storage.transactionSync(() => {
      const [call] = this.sql.exec('SELECT pool FROM calls WHERE id=? AND busy=1', id).toArray();
      if (!call) throw Error('UNKNOWN_RESERVATION');
      if (usage) {
        const {
          prompt_tokens: input,
          prompt_cache_hit_tokens: hits = 0,
          completion_tokens: output,
        } = usage;
        if (
          ![input, hits, output].every((v) => Number.isSafeInteger(v) && v >= 0) ||
          input > 16000 ||
          hits > input ||
          output > 512
        )
          throw Error('INVALID_USAGE');
        const charge = hits * 40 + (input - hits) * 2000 + output * 8000;
        this.sql.exec('UPDATE pools SET held=held-? WHERE name=?', hold - charge, call.pool);
      }
      this.sql.exec('UPDATE calls SET busy=0 WHERE id=?', id);
    });
  }
}

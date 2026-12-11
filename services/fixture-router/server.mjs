import { createServer } from 'node:http';

const host = 'http://localhost:4173';
import { pathToFileURL } from 'node:url';
const limit = 128 * 1024;
import { fixtureReply } from './reply.mjs';
export { fixtureReply };

export function fixtureServer(observe = () => {}) {
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Origin');
    if (req.headers.host !== '127.0.0.1:4177') {
      res.writeHead(421).end();
      return;
    }
    if (req.headers.origin && req.headers.origin !== host) {
      res.writeHead(403).end();
      return;
    }
    if (req.headers.origin === host) res.setHeader('Access-Control-Allow-Origin', host);
    if (req.url === '/health' && req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ provider: 'Scripted Fixture' }));
      return;
    }
    if (req.url !== '/v1/chat/completions' || req.headers.authorization || req.headers.cookie) {
      res.writeHead(404).end();
      return;
    }
    if (req.method === 'OPTIONS') {
      res
        .writeHead(204, {
          'Access-Control-Allow-Headers': 'content-type',
          'Access-Control-Allow-Methods': 'POST, OPTIONS',
        })
        .end();
      return;
    }
    if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json')) {
      res.writeHead(415).end();
      return;
    }
    try {
      let bytes = 0;
      const parts = [];
      for await (const chunk of req) {
        if ((bytes += chunk.length) > limit) {
          res.writeHead(413).end();
          return;
        }
        parts.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(parts).toString('utf8'));
      observe({
        site: 'fixture',
        path: req.url,
        method: req.method,
        body,
        credential: Boolean(req.headers.authorization || req.headers.cookie),
      });
      const message = fixtureReply(body);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ model: 'procurement-fixture', choices: [{ message }] }));
    } catch {
      res.writeHead(400).end();
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  fixtureServer().listen(4177, '127.0.0.1');

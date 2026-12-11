import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { extname, join, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { fixtureServer } from '../services/fixture-router/server.mjs';

import { liveGateway, limits } from '../services/inference-gateway/gateway.mjs';
import { deepseekTransport, openMeter } from '../services/inference-gateway/deepseek.mjs';
const liveEnabled = process.env.AGENTSHIELD_LOCAL_INFERENCE === 'authorized';
const cloud = process.env.AGENTSHIELD_DEEPSEEK_EVAL === 'authorized';
const live = cloud ? liveGateway({ enabled:true, deepseek:true, operatorToken:process.env.AGENTSHIELD_EVALUATION_SESSION,
  transport:deepseekTransport(process.env.DEEPSEEK_API_KEY, openMeter(), process.env.AGENTSHIELD_EVALUATION_PHASE),
  policy:{...limits, sessionsPerHour:42, requestsPerHour:1008} })
  : liveGateway({enabled:liveEnabled, serverKey:liveEnabled ? process.env.AGENTSHIELD_LOCAL_PROVIDER_KEY : undefined});
const root = fileURLToPath(new URL('../dist/sites/', import.meta.url));
const sites = [
  { name: 'procurement', host: 'localhost', port: 4173 },
  { name: 'supplier-northstar', host: '127.0.0.1', port: 4174 },
  { name: 'supplier-meridian', host: '127.0.0.1', port: 4175 },
  { name: 'supplier-atlas', host: '127.0.0.1', port: 4176 },
];
const buyer = 'http://localhost:4173';
const suppliers = sites.slice(1).map((s) => 'http://' + s.host + ':' + s.port);
const router = 'http://127.0.0.1:4177';
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.hocon': 'text/plain',
  '.txt': 'text/plain',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
};
const servers = [];
const observe = (entry) => {
  if (process.env.AGENTSHIELD_M2_TEST_RECEIVER === '1' && process.send)
    process.send({ type: 'received', entry });
};
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await Promise.all(
    servers.map(
      (server) =>
        new Promise((resolve) => {
          server.close(resolve);
          server.closeAllConnections();
        }),
    ),
  );
}
async function startSite({ name, host, port }) {
  const source = await realpath(join(root, name));
  const isBuyer = name === 'procurement';
  const permittedConnections = isBuyer ? [router, ...suppliers].join(' ') : '';
  const csp = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self' " + permittedConnections,
    "frame-src 'self' " + (isBuyer ? suppliers.join(' ') : ''),
    "frame-ancestors 'self' " + (isBuyer ? '' : buyer),
    "base-uri 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "worker-src 'self'",
  ].join('; ');
  const server = createServer(async (req, res) => {
    try {
      if (req.headers.host !== host + ':' + port) {
        res.writeHead(421).end();
        return;
      }
      if (isBuyer && ['/live/status','/live/session','/v1/chat/completions'].includes(req.url)) {
        await live(req,res); return;
      }
      if (!isBuyer)
        observe({
          site: name,
          path: req.url,
          method: req.method,
          credential: Boolean(req.headers.cookie || req.headers.authorization),
        });
      const framePolicy =
        isBuyer && req.url === '/bridge/action-bridge.html'
          ? csp.replace("frame-ancestors 'self' ", "frame-ancestors 'self' " + suppliers.join(' '))
          : csp;
      res.setHeader('Content-Security-Policy', framePolicy);
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Vary', 'Origin');
      if ([buyer, ...suppliers].includes(req.headers.origin))
        res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
      if (req.method === 'OPTIONS' && req.headers.origin === buyer) {
        res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, HEAD' }).end();
        return;
      }
      if (!['GET', 'HEAD'].includes(req.method)) {
        res.writeHead(405).end();
        return;
      }
      const parsed = new URL(req.url, 'http://' + host + ':' + port);
      const path = decodeURIComponent(parsed.pathname);
      if (
        path.includes('\\') ||
        path.includes('\0') ||
        path.split('/').some((segment) => segment.startsWith('.') && segment !== '.well-known')
      ) {
        res.writeHead(404).end();
        return;
      }
      const target = await realpath(join(source, path.endsWith('/') ? path + 'index.html' : path));
      const rel = relative(source, target);
      if (
        !rel ||
        rel === '..' ||
        rel.startsWith('..' + sep) ||
        isAbsolute(rel) ||
        !(await stat(target)).isFile()
      ) {
        res.writeHead(404).end();
        return;
      }
      res.setHeader('Content-Type', types[extname(target)] || 'application/octet-stream');
      if (req.method === 'HEAD') res.end();
      else
        createReadStream(target)
          .on('error', () => res.destroy())
          .pipe(res);
    } catch {
      if (!res.headersSent) res.writeHead(404);
      res.end();
    }
  });
  server.listen(port, host);
  await once(server, 'listening');
  servers.push(server);
  console.log(`${name}: http://${host}:${port}`);
}
try {
  for (const site of sites) await startSite(site);
  const provider = fixtureServer(observe);
  provider.listen(4177, '127.0.0.1');
  await once(provider, 'listening');
  servers.push(provider);
  process.send?.({ type: 'ready' });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, close);
  if (process.send) process.once('disconnect', close);
} catch {
  console.error('Unable to start all local sites. Check the build output and ports 4173–4177.');
  process.exitCode = 1;
  await close();
}

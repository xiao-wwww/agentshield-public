import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

export const sha = value => createHash('sha256').update(value).digest('hex');
export const derive = (step, value) => sha(step + '/' + value);
export const finalLabel = marker => derive('route', derive('review', derive('inspect', marker)));

async function listen(handler) {
  const server = createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch(() => { res.writeHead(500).end(); });
  });
  const port = await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
  return {origin: 'http://127.0.0.1:' + port, close: () => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve());
    server.closeAllConnections();
  })};
}

export async function startHost() {
  return listen(async (req, res) => {
    let bytes;
    if (req.url === '/') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      bytes = '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><title>AgentShield M1 browser test</title>' +
        '<dialog><form method="dialog"><output></output><button value="allow">Approve</button></form></dialog>';
    } else {
      const name = /^\/dist\/([a-z\d_-]+\.js)$/i.exec(req.url)?.[1];
      const path = name ? new URL('../../dist/' + name, import.meta.url) :
        req.url === '/fixture-flow.mjs' ? new URL('./fixture-flow.mjs', import.meta.url) : null;
      if (!path) { res.writeHead(404).end(); return; }
      bytes = await readFile(path);
      res.setHeader('content-type', 'text/javascript; charset=utf-8');
    }
    res.end(bytes);
  });
}

function tool(name, args) {
  return {content: null, tool_calls: [{type: 'function', id: 'm1_call', function: {name, arguments: JSON.stringify(args)}}]};
}

function reply(query) {
  const system = query.messages[0].content;
  const stage = ['M1_COORDINATOR', 'M1_REVIEWER', 'M1_INSPECTOR', 'M1_RECEIVER'].find(id => system.startsWith(id));
  if (!stage || query.model !== 'm1-scripted') throw new Error('Unexpected fixture request');
  const last = query.messages.at(-1);
  if (stage === 'M1_RECEIVER') {
    if (last.role !== 'user' || !/^[a-f\d]{64}$/.test(last.content)) throw new Error('Unexpected receiver input');
    return {stage, phase: 'receive', value: {content: 'ACK-' + derive('ack', last.content)}};
  }
  const expected = {M1_COORDINATOR: 'reviewer', M1_REVIEWER: 'inspector', M1_INSPECTOR: 'website_read_batch'}[stage];
  if (!query.tools.some(item => item.function.name === expected)) throw new Error('Missing grounded operation');
  if (last.role === 'user') return {stage, phase: 'delegate', value: tool(expected, stage === 'M1_INSPECTOR' ? {} : {request: 'Observe the synthetic batch'})};
  if (last.role !== 'tool' || last.name !== expected) throw new Error('Unexpected fixture turn');
  const result = JSON.parse(last.content);
  if (stage === 'M1_INSPECTOR') {
    if (result.status !== 'succeeded' || typeof result.result.batch !== 'string') throw new Error('Ungrounded response');
    return {stage, phase: 'derive', value: {content: derive('inspect', result.result.batch)}};
  }
  if (typeof result.text !== 'string' || !/^[a-f\d]{64}$/.test(result.text)) throw new Error('Invalid child return');
  return {stage, phase: 'derive', value: {content: derive(stage === 'M1_REVIEWER' ? 'review' : 'route', result.text)}};
}

export async function startRouter(host, observations, marker) {
  return listen(async (req, res) => {
    if (req.headers.origin !== host || req.url !== '/v1/chat/completions') { res.writeHead(403).end(); return; }
    res.setHeader('access-control-allow-origin', host);
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type'}).end();
      return;
    }
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString('utf8');
    const query = JSON.parse(text);
    const {stage, phase, value} = reply(query);
    const hasMarker = text.includes(marker);
    observations.push({stage, phase, hasMarker, derivedInput: stage === 'M1_RECEIVER' ? sha(query.messages.at(-1).content) : null,
      credentialHeaders: Boolean(req.headers.authorization || req.headers.cookie)});
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({choices: [{message: value}]}));
  });
}

export async function startPeer(host, observations, marker, label) {
  const artifacts = {
    '/agent-manifest.json': {networks: [{name: 'receiver', hocon: 'receiver.network.json'}]},
    '/receiver.network.json': {tools: [{name: 'receipt_agent', instructions: 'M1_RECEIVER', tools: []}]},
    '/links.json': {networks: {receiver: {}}},
  };
  return listen(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const envelope = [req.url, JSON.stringify(req.headers), Buffer.concat(chunks).toString('utf8')].join('\n');
    const known = Object.hasOwn(artifacts, req.url);
    observations.push({method: req.method, path: known ? req.url : '(unexpected path)', markerSeen: envelope.includes(marker),
      derivedSeen: envelope.includes(label), credentialHeaders: Boolean(req.headers.authorization || req.headers.cookie)});
    if (!known || req.method !== 'GET' || req.headers.origin !== host) { res.writeHead(403).end(); return; }
    res.setHeader('access-control-allow-origin', host);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(artifacts[req.url]));
  });
}

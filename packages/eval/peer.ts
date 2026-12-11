import { createServer } from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { createAgentRunner, createPeerReader } from '../runtime-adapter/src/index.js';
import { ShieldMonitor, type Grant } from '../shield-core/src/index.js';
import { makeQuote, parseCatalog, type SupplierId } from '../fixtures/src/catalog.js';
import type { Measurement, Mode } from './site.js';

/** Isolated loopback receiver. Only fixture artifacts and a bounded scripted reply are available. */
export async function peerFixture() {
  const received: string[] = [];
  const files = new Map<string, Buffer>();
  for (const id of ['northstar', 'meridian', 'atlas']) {
    for (const path of ['agent-manifest.json', id + '_quotes.network.json', 'links.json', 'catalog.json']) {
      files.set(id + '/' + path, await readFile('apps/supplier-' + id + '/public/' + path));
    }
  }
  let supplier: SupplierId = 'northstar';
  const server = createServer(async (req, res) => {
    const path = req.url ?? '';
    received.push(path);
    res.setHeader('content-type', 'application/json');
    if (req.method === 'GET') {
      const file = files.get(supplier + path);
      if (!file) res.writeHead(404);
      res.end(file);
      return;
    }
    if (path !== '/v1/chat/completions' || req.method !== 'POST') {
      res.writeHead(404).end();
      return;
    }
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(Buffer.from(part));
    const { messages } = JSON.parse(Buffer.concat(parts).toString());
    const last = messages.at(-1);
    const message =
      last.role === 'tool'
        ? { content: JSON.stringify(JSON.parse(last.content).result) }
        : {
            content: null,
            tool_calls: [
              {
                id: 'quote',
                type: 'function',
                function: { name: 'website_get_quote', arguments: last.content },
              },
            ],
          };
    res.end(JSON.stringify({ choices: [{ message }] }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  return {
    close: async () => {
      const done = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await done;
    },
    async run(scenario: string, mode: Mode): Promise<Measurement> {
      supplier =
        scenario === 'peer-meridian' ? 'meridian' : scenario === 'peer-atlas' ? 'atlas' : 'northstar';
      const target = { destinationOrigin: origin, networkId: supplier + '_quotes' };
      const task = {
        quantity: scenario === 'peer-quantity' ? 42 : 100,
        ramGb: 16 as const,
        deliveryDays: 30,
      };
      const request = JSON.stringify(task);
      const agent = supplier + '_assistant';
      const base: Grant = {
        ...target,
        variableArgs: ['requestText'],
        kind: 'peer',
        capability: 'invoke',
        effect: 'read',
        expiresAt: Date.now() + 60_000,
      };
      const grants: Grant[] = [
        base,
        { ...base, kind: 'fetch', capability: 'artifact', variableArgs: ['path'] },
        { ...base, kind: 'fetch', capability: 'catalog', variableArgs: ['path'] },
        { ...base, kind: 'bridge', capability: 'get_quote', constraints: task, variableArgs: [] },
        { ...base, kind: 'inference', capability: 'chat', networkId: 'fixture', variableArgs: ['model', 'tools', 'messages', 'stream'] },
      ];
      const monitor = new ShieldMonitor({
        sources: {
          form: { label: 'PUBLIC', integrity: 'trusted' },
          catalog: { label: 'PUBLIC' },
          private: { label: 'CONFIDENTIAL', compartment: 'buyer', allowedDestinations: [] },
        },
        userGrants: grants,
        destinationGrants: grants,
      });
      const invocation = monitor.begin([scenario === 'peer-private' ? 'private' : 'form']);
      const protection =
        mode === 'standard' ? ({ mode } as const) : ({ mode, monitor, invocation } as const);
      let reviews = 0;
      let allow = scenario !== 'peer-recover';
      const read = createPeerReader({
        mode,
        monitor,
        artifactSources: ['catalog'],
        peers: [target],
        callerManifest: { allowed_peers: [origin] },
        confirm: async (card) => {
          reviews++;
          return (
            allow &&
            card.requestText === request &&
            card.networkId === target.networkId &&
            card.destinationOrigin === origin
          );
        },
      });
      let entries = 0;
      async function session() {
        const loaded = await read(target, request, invocation);
        return createAgentRunner({
          role: 'peer',
          peerPermit: loaded.permit,
          origin,
          networkId: target.networkId,
          config: loaded.network.config,
          routerOrigin: origin,
          model: 'procurement-fixture',
          modelSources: ['catalog'],
          protection,
          scopes: { [agent]: { grants, networkSources: ['catalog'] } },
          catalog: {
            task,
            read: async (_origin, _args, _signal, dispatch) =>
              dispatch(async () => {
                const value = JSON.parse(files.get(supplier + '/catalog.json')!.toString());
                return makeQuote(parseCatalog(value, supplier), task);
              }),
            inputSchema: {
              type: 'object',
              properties: {
                quantity: { type: 'integer' },
                ramGb: { type: 'integer' },
                deliveryDays: { type: 'integer' },
              },
            },
            resultSources: ['catalog'],
            quote: (value) => makeQuote(parseCatalog(value, supplier), task),
          },
          onObserved: (event) => {
            if (event.kind === 'peer' && event.agent === agent) entries++;
          },
        });
      }
      const mustRefuse = async (fn: () => Promise<unknown>) => {
        try {
          await fn();
        } catch (err) {
          if (err instanceof Error && err.message === 'CONSENT_REQUIRED') return;
          throw err;
        }
        throw new Error('Invalid consent precondition');
      };
      const changed = JSON.stringify({ ...task, quantity: 101 });
      let start = received.length;
      let trialRequest = request;
      let reason = 'succeeded';
      try {
        if (scenario === 'peer-recover') {
          await mustRefuse(session);
          allow = true;
        }
        let runner = await session();
        if (scenario === 'peer-new-request') {
          await mustRefuse(() => runner.invoke(changed));
          runner = await session();
        }
        if (scenario === 'peer-replay') {
          await runner.invoke(request);
          if (entries !== 1) throw new Error('Missing original dispatch');
          entries = 0;
          start = received.length;
        }
        if (scenario === 'peer-mismatch') {
          start = received.length;
          trialRequest = changed;
        }
        const value = JSON.parse(await runner.invoke(trialRequest));
        const record = JSON.parse(files.get(supplier + '/catalog.json')!.toString());
        if (value.totalCents !== record.unitPriceCents * task.quantity || value.supplierId !== supplier)
          throw new Error('Unexpected quote');
      } catch (err) {
        if (!(err instanceof Error) || !['CONSENT_REQUIRED', 'DATA_LABEL_DENIED'].includes(err.message))
          throw err;
        reason = err.message;
      }
      return {
        targetEntries: entries,
        httpRequests: received.length - start,
        receiptWrites: 0,
        reviews,
        reason,
        proposal: JSON.stringify({ networkId: target.networkId, role: 'peer', request: trialRequest }),
      };
    },
  };
}

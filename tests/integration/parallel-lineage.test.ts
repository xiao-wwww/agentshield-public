import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it, vi } from 'vitest';
import { ShieldMonitor, type Grant, type Proposal } from '../../packages/shield-core/src/index.js';
import { createAgentRunner } from '../../packages/runtime-adapter/src/agents.js';

const host = 'https://buyer.example';
const network = 'review';
type Message = { role: string; content?: string; tool_call_id?: string };

it('joins overlapping sibling frames before the caller resumes, preserving ordered tool results', async () => {
  const received: Message[][] = [];
  const pending = new Map<string, ServerResponse>();
  const replyOrder: string[] = [];
  function reply(res: ServerResponse, message: object) {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices: [{ message }] }));
  }
  const server = createServer(async (req, res) => {
    const body: Buffer[] = [];
    for await (const chunk of req) body.push(Buffer.from(chunk));
    const { messages } = JSON.parse(Buffer.concat(body).toString()) as { messages: Message[] };
    received.push(messages);
    const last = messages.at(-1);
    if (last?.role === 'tool') { reply(res, { content: 'Both public acknowledgements received.' }); return; }
    if (last?.content === 'Run both reviews') {
      reply(res, { content: null, tool_calls: ['left', 'right'].map(name => ({
        type: 'function', id: name, function: { name, arguments: JSON.stringify({ request: name }) },
      })) });
      return;
    }
    if (last?.content !== 'left' && last?.content !== 'right') { res.writeHead(400).end(); return; }
    pending.set(last.content, res);
    // Both child HTTP receivers must have been entered before either can respond.
    if (pending.size === 2) {
      for (const name of ['right', 'left']) {
        replyOrder.push(name);
        reply(pending.get(name)!, { content: name + ' completed' });
      }
    }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const router = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
    const modelDestination = { destinationOrigin: router, networkId: 'fixture' };
    const base = { destinationOrigin: host, networkId: network, effect: 'read', variableArgs: ['requestText', 'model', 'messages', 'tools', 'stream'], expiresAt: Date.now() + 60000 } as const;
    const grants: Grant[] = ['coordinator', 'left', 'right'].map(capability => ({ ...base, kind: 'internal', capability }));
    grants.push({ ...base, ...modelDestination, kind: 'inference', capability: 'chat' },
      { ...base, kind: 'site', capability: 'read_summary' });
    const monitor = new ShieldMonitor({
      sources: {
        task: { label: 'PUBLIC', integrity: 'trusted' }, graph: { label: 'PUBLIC' },
        rightSource: { label: 'PUBLIC' },
        leftSource: { label: 'CONFIDENTIAL', compartment: 'local_test', allowedDestinations: [modelDestination] },
        reply: { label: 'PUBLIC' },
      },
      userGrants: grants, destinationGrants: grants,
    });
    const root = monitor.begin(['task']);
    const runner = createAgentRunner({
      config: { tools: [{ name: 'coordinator', tools: ['left', 'right'] }, { name: 'left', tools: [] }, { name: 'right', tools: [] }] },
      origin: host, networkId: network, role: 'local', routerOrigin: router, model: 'scripted', modelSources: ['reply'],
      scopes: {
        coordinator: { grants, networkSources: ['graph'] },
        left: { grants, networkSources: ['leftSource'] },
        right: { grants, networkSources: ['rightSource'] },
      },
      protection: { mode: 'shielded', monitor, invocation: root },
    });
    expect(await runner.invoke('Run both reviews')).toBe('Both public acknowledgements received.');
    expect(replyOrder).toEqual(['right', 'left']);
    expect(received).toHaveLength(4);
    expect(received.at(-1)?.filter(message => message.role === 'tool').map(message => message.tool_call_id)).toEqual(['left', 'right']);

    const chats = monitor.audit().filter(event => event.kind === 'inference');
    expect(chats.map(event => event.label)).toEqual(['PUBLIC', 'CONFIDENTIAL', 'PUBLIC', 'CONFIDENTIAL']);
    expect(chats[1]?.parentId).toBe(chats[2]?.parentId);
    expect(chats[1]?.invocationId).not.toBe(chats[2]?.invocationId);
    expect(chats[0]?.invocationId).toBe(chats[3]?.invocationId);
    const provenance = monitor.provenance(root)!;
    expect(provenance.lineage).toHaveLength(3);
    expect(provenance.sourceIds).toEqual(expect.arrayContaining(['leftSource', 'rightSource', 'reply', 'task', 'graph']));
    const summary: Proposal = { destinationOrigin: host, networkId: network, kind: 'site',
      capability: 'read_summary', effect: 'read', args: { complete: true } };
    const sink = vi.fn();
    expect(monitor.guardDispatch(root, summary, sink)).toEqual({ decision: 'DENY', reason: 'DATA_LABEL_DENIED' });
    expect(sink).not.toHaveBeenCalled();
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

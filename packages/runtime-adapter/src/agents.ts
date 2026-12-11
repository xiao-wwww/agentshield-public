import { z } from 'zod';
import { canonicalOrigin, identifier, prepare, snapshot, type Arguments, type Destination, type Grant, type Invocation,
  type Json, type Proposal } from '@agentshield/shield-core';
import { AgentNetwork, validateNetwork } from '../../../vendor/upstream/skills/agentify-website/runtime/kernel.js';
import { runAgent, runAgentManual } from '../../../vendor/upstream/skills/agentify-website/runtime/runner.js';
import { ActionRegistry } from '../../../vendor/upstream/skills/agentify-website/runtime/actions.js';
import { bindProtection, createSiteRuntime, type Protection, type SiteAction } from './site.js';
import { consumePeerPermit, type PeerPermit } from './peer-permit.js';
import { readBoundedJson } from './peer.js';

export interface AgentScope {
  readonly grants: readonly Grant[];
  readonly networkSources: readonly string[];
  readonly reads?: readonly SiteAction[];
}
export interface AgentRun {
  readonly config: Record<string, unknown>;
  readonly origin: string;
  readonly networkId: string;
  readonly role: 'local' | 'peer';
  readonly peerPermit?: PeerPermit;
  readonly routerOrigin: string;
  readonly trustedBuyerOrigin?: string;
  readonly model: string;
  readonly transport?: 'fixture' | 'local-live';
  readonly onUsage?: (input: number, output: number) => void;
  readonly modelSources: readonly string[];
  readonly scopes: Readonly<Record<string, AgentScope>>;
  readonly protection: Protection;
  readonly signal?: AbortSignal;
  readonly onObserved?: (event: AgentObservation) => void;
  readonly unavailableTools?: Readonly<Record<string, () => void>>;
  readonly catalog?: {
    readonly annotate?: (result: Json, scope: Protection, signal: AbortSignal) => Promise<Json>;
    readonly inputSchema: Arguments;
    readonly task: Arguments;
    readonly resultSources: readonly string[];
    readonly read: (origin: string, args: Arguments, signal: AbortSignal,
      dispatch: (send: () => Promise<unknown>) => Promise<unknown>) => Promise<unknown>;
    readonly quote: (record: unknown, task: Arguments) => Json;
  };
  /** Names permitted by the site's own manifest. A remote network cannot supply a handler. */
  readonly manifestAgentTools?: readonly string[];
  readonly partners?: {
    readonly destinations: readonly Destination[];
    readonly open: (peer: Destination, publicRequest: string, protection: Protection) =>
      Promise<(() => Promise<string>) | null>;
  };
}
export interface AgentObservation {
  readonly context?: {invocationId:string; parentId:string|null; label:'PUBLIC'|'CONFIDENTIAL'|'UNKNOWN'; grantLayers:readonly number[]; policyVersion:number};
  readonly kind: 'internal' | 'peer' | 'site' | 'bridge' | 'fetch' | 'inference';
  readonly destinationOrigin: string;
  readonly networkId: string;
  readonly capability: string;
  readonly agent: string;
}
interface Frame { authority?: Invocation; entered?: boolean; [key: string]: unknown }

const agentSchema = z.object({
  name: z.string(), tools: z.array(z.string()).max(16).optional(), class: z.never().optional(),
});
const completion = z.object({ choices: z.array(z.object({message: z.object({
  content: z.string().max(32000).nullable().optional(),
  tool_calls: z.array(z.object({type: z.literal('function'), id: z.string().max(128),
    function: z.object({name: z.string().max(128), arguments: z.string().max(8192)})})).max(8).optional(),
})})).min(1).max(1) });

async function callModel(origin: string, args: Arguments, signal: AbortSignal, live: boolean, usage: AgentRun['onUsage']) {
  const url = origin + (!live && origin.startsWith('https://') ? '/fixture' : '') + '/v1/chat/completions';
  const response = await fetch(url, {method: 'POST', credentials: live ? 'same-origin' : 'omit', redirect: 'error', cache: 'no-store',
    referrerPolicy: 'no-referrer', signal, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(args)});
  if (!response.ok || response.url !== url || !response.body) throw new Error('INFERENCE_UNAVAILABLE');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', {fatal: true});
  let text = '';
  let size = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      if ((size += value.length) > 64 * 1024) {
        await reader.cancel();
        throw new Error('INFERENCE_LIMIT');
      }
      text += decoder.decode(value, {stream: true});
    }
    text += decoder.decode();
  } finally { reader.releaseLock(); }
  const raw = JSON.parse(text);
  const parsed = completion.parse(raw).choices[0]!.message;
  if (live) {
    const counts = z.object({prompt_tokens:z.number().int().nonnegative(),completion_tokens:z.number().int().nonnegative()}).parse(raw.usage);
    usage?.(counts.prompt_tokens,counts.completion_tokens);
  }
  return {content: parsed.content ?? '', toolCalls: parsed.tool_calls ?? []};
}

function routed<T>(protection: Protection, op: Proposal, dispatch: (prepared: Proposal) => T): T {
  if (protection.mode === 'standard') return dispatch(prepare(op));
  if (protection.mode !== 'shielded' || !protection.monitor || !protection.invocation) throw new Error('UNKNOWN_PROVENANCE');
  const decision = protection.monitor.guardDispatch(protection.invocation, op, dispatch);
  if (decision.decision !== 'ALLOW') throw new Error(decision.reason);
  return decision.value;
}

export function liveModelDestination(model: string) {
  if (model === 'deepseek-flash') return {destinationOrigin:'https://api.deepseek.com',networkId:'deepseek_model'};
  if (model === 'qwen2.5-7b-instruct') return {destinationOrigin:'http://127.0.0.1:8088',networkId:'local_model'};
  throw new Error('DESTINATION_DENIED');
}

/** Execute the pinned manual runner. The host binds the model transport independently of the loaded graph. */
export function createAgentRunner(settings: AgentRun) {
  const origin = canonicalOrigin(settings.origin);
  const networkId = identifier(settings.networkId);
  const router = canonicalOrigin(settings.routerOrigin);
  const role = settings.role;
  const permit = settings.peerPermit;
  const onObserved = settings.onObserved;
  const unavailable = new Map(Object.entries(settings.unavailableTools ?? {}));
  const signal = settings.signal;
  const remote = new Map<string, Destination>();
  const open = settings.partners?.open;
  for (const entry of settings.partners?.destinations ?? []) {
    const peer = Object.freeze({destinationOrigin: canonicalOrigin(entry.destinationOrigin), networkId: identifier(entry.networkId)});
    if (role !== 'local' || peer.destinationOrigin === origin ||
        [...remote.values()].some(p => new URL(p.destinationOrigin).host === new URL(peer.destinationOrigin).host))
      throw new Error('INVALID_BINDING');
    remote.set(peer.destinationOrigin + '/' + peer.networkId, peer);
  }
  if (settings.catalog && role !== 'peer') throw new Error('UNSUPPORTED_ACTION');
  const catalog = settings.catalog && {...structuredClone({inputSchema: settings.catalog.inputSchema,
    resultSources: settings.catalog.resultSources, task: settings.catalog.task}), quote: settings.catalog.quote, read: settings.catalog.read, annotate: settings.catalog.annotate};
  const mode = bindProtection(settings.protection);
  if (!['peer', 'local'].includes(role)) throw new Error('INVALID_BINDING');
  const buyer = canonicalOrigin(settings.trustedBuyerOrigin ?? 'http://localhost:4173');
  const publicBuyer = buyer.startsWith('https://');
  const trustedRouter = publicBuyer ? router === buyer && globalThis.location?.origin === buyer
    : ['localhost', '127.0.0.1', '[::1]'].includes(new URL(router).hostname);
  if (!trustedRouter) throw new Error('DESTINATION_DENIED');
  const model = identifier(settings.model);
  const live = settings.transport === 'local-live';
  if (live && publicBuyer && model !== 'deepseek-flash') throw new Error('DESTINATION_DENIED');
  if (live && (router !== buyer || globalThis.location?.origin !== router)) throw new Error('DESTINATION_DENIED');
  const providerSink = live ? liveModelDestination(model) : undefined;
  const routerNetwork = live ? 'local_live' : 'fixture';
  const usage = settings.onUsage;
  const modelSources = [...settings.modelSources];
  const exposed = [...settings.manifestAgentTools ?? []];
  const config = snapshot(settings.config) as Record<string, Json>;
  const graph = new AgentNetwork(config, networkId);
  const front = graph.findFrontMan();
  if (!front || validateNetwork(graph).errors?.length || graph.config.cruse ||
    !Array.isArray(graph.config.tools) || graph.config.tools.length > 12) throw new Error('UNSUPPORTED_GRAPH');
  const scopes = new Map<string, AgentScope>();
  for (const raw of graph.config.tools) {
    const node = agentSchema.parse(raw);
    const name = identifier(node.name);
    const scope = Object.hasOwn(settings.scopes, name) ? settings.scopes[name] : undefined;
    if (!scope || scopes.has(name) || (node.tools ?? []).some(ref => graph.classifyTool(ref).kind !== 'agent' &&
        !(graph.classifyTool(ref).kind === 'remote' && remote.has(ref))))
      throw new Error('UNSUPPORTED_GRAPH');
    const reads = scope.reads ?? [];
    if (reads.some(action => role !== 'local' || action.effect !== 'read' || !exposed.includes(action.name)))
      throw new Error('UNSUPPORTED_ACTION');
    scopes.set(name, {grants: structuredClone(scope.grants), networkSources: [...scope.networkSources],
      reads: reads.map(({execute, ...data}) => ({...structuredClone(data), execute}))});
  }

  return Object.freeze({
    async invoke(text: string): Promise<string> {
      if (typeof text !== 'string' || !text.length || text.length > 8192) throw new Error('INVALID_REQUEST');
      signal?.throwIfAborted();
      const published = role === 'peer' ? consumePeerPermit(permit, origin, networkId, text, config,
        mode.mode === 'shielded' ? mode.invocation : undefined) : [];
      if (catalog && !published.includes('get_quote')) throw new Error('UNSUPPORTED_ACTION');
      let remainingChats = 16;
      const duration = remote.size ? 240_000 : live ? 60_000 : 15_000;
      const limit = AbortSignal.timeout(duration);
      const deadline = signal ? AbortSignal.any([signal, limit]) : limit;
      let span = 0;
      // The upstream live trace contains raw previews. No raw trace is collected in this path.
      const trace = {start: () => ++span, end() {}, fail() {}, note(kind: string, event: {tool?: string; preview?: string}) {
        // Only notify for configured names and the native dispatcher's exact missing-tool outcome.
        if (kind === 'tool_result' && event.tool && event.preview === "Error: unknown tool '" + event.tool + "'")
          unavailable.get(event.tool)?.();
      }};
      async function runFrame(frame: Frame, agent: string, task: string, parent: number | null, chain: string[]): Promise<string> {
        const scope = scopes.get(agent);
        if (!scope || deadline.aborted) throw new Error('INVALID_INVOCATION');
        const peer = role === 'peer' && !frame.entered;
        const protection: Protection = mode.mode === 'standard' ? mode :
          {mode: 'shielded', monitor: mode.monitor, invocation: frame.authority ?? mode.invocation};
        const proposal: Proposal = {destinationOrigin: origin, networkId, kind: peer ? 'peer' : 'internal',
          capability: peer ? 'invoke' : agent, effect: 'read', args: {requestText: task}};
        return routed(protection, proposal, async agreed => {

          const child: Protection = protection.mode === 'standard' ? protection : {mode: 'shielded',
            monitor: protection.monitor, invocation: protection.monitor.fork(protection.invocation, scope.grants)};
          try {
            if (child.mode === 'shielded') child.monitor.observe(child.invocation, scope.networkSources);
            const observe = (e: AgentObservation) => {
              const state = child.mode === 'shielded' && child.monitor.provenance(child.invocation);
              onObserved?.(state ? {...e,context:{invocationId:state.invocationId,parentId:state.parentId,label:state.label,
                grantLayers:state.grantLayers,policyVersion:state.policyVersion}} : e);
            };
            observe({kind:peer ? 'peer' : 'internal',destinationOrigin:origin,networkId,capability:proposal.capability,agent});
            const reads = scope.reads ?? [];
            const names = reads.map(action => action.name);
            const site = createSiteRuntime({origin, networkId, agentTools: names, actions: reads, protection: child});
            const registry = new ActionRegistry();
            for (const action of reads) {
              const {name, description, effect, inputSchema, outputSchema} = action;
              registry.register({base: origin, network: networkId}, {name, description, effect, inputSchema, outputSchema,
                availability: 'local-only'}, async args => {
                const received = await site.invoke(name, args);
                if (received.status !== 'succeeded') throw new Error(received.status === 'denied' ? received.reason : 'DISPATCH_FAILED');
                observe({kind: 'site', destinationOrigin: origin, networkId, capability: name, agent});
                return received.result;
              });
            }
            if (catalog && agent === front) {
              names.push('get_quote');
              registry.register({base: origin, network: networkId}, {name: 'get_quote', description: 'Read a nonbinding public quote',
                inputSchema: catalog.inputSchema, effect: 'read', availability: 'bridge'}, async args => {
                if (JSON.stringify(snapshot(args)) !== JSON.stringify(snapshot(catalog.task))) throw new Error('CAPABILITY_DENIED');
                return routed(child, {kind: 'bridge', destinationOrigin: origin, networkId, capability: 'get_quote',
                  effect: 'read', args}, async op => {
                  const record = await routed(child, {kind: 'fetch', destinationOrigin: origin, networkId, capability: 'catalog',
                    effect: 'read', args: {path: '/catalog.json'}}, bound => {
                      if (child.mode === 'shielded') child.monitor.observeExternal(child.invocation, catalog.resultSources);
                      return readBoundedJson(bound.destinationOrigin + '/catalog.json', deadline);
                    });
                  observe({kind: 'fetch', destinationOrigin: origin, networkId, capability: 'catalog', agent});
                  const expected = catalog.quote(record, op.args);
                  const actual = await catalog.read(origin, op.args, deadline,
                    send => routed(child, op, () => send()));
                  if (JSON.stringify(snapshot(actual)) !== JSON.stringify(snapshot(expected))) throw new Error('QUOTE_MISMATCH');
                  const result = catalog.annotate ? await catalog.annotate(expected, child, deadline) : expected;
                  observe({kind: 'bridge', destinationOrigin: origin, networkId, capability: 'get_quote', agent});
                  return result;
                });
              });
            }
            const llm = {chat: async (query: {messages: Json[]; tools?: Json[]}) => {
              if (deadline.aborted || --remainingChats < 0) throw new Error('INFERENCE_LIMIT');
              const op: Proposal = {kind:'inference',destinationOrigin:router,networkId:routerNetwork,
                capability:'chat',effect:'read',args:{model,messages:query.messages,tools:query.tools??[],stream:false}};
              const send = (args: Arguments) => {
                if (child.mode === 'shielded') child.monitor.observe(child.invocation, modelSources);
                return callModel(router,args,AbortSignal.any([deadline,AbortSignal.timeout(15_000)]),live,usage)
                  .catch(() => {throw new Error('INFERENCE_UNAVAILABLE');});
              };
              const result = await routed(child, op, bound => providerSink
                ? routed(child,{...bound,...providerSink}, provider => send(provider.args))
                : send(bound.args));
              observe({kind: 'inference', destinationOrigin: router, networkId: routerNetwork, capability: 'chat', agent});
              return result;
            }};
            // Native dispatch requests consent before resolveRemote. Bind its approved
            // session to this frame, exact URL and public request, usable once.
            const sessions = new Map<string, {text: string; execute: () => Promise<string>}>();
            const requestConsent = async (card: {peerOrigin: string; requestText: string}) => {
              const pair = [...remote].find(([, p]) => new URL(p.destinationOrigin).host === card.peerOrigin);
              if (!pair || !open || card.requestText !== text || sessions.has(pair[0])) return 'decline';
              const execute = await open(pair[1], card.requestText, child);
              if (!execute) return 'decline';
              sessions.set(pair[0], {text: card.requestText, execute});
              return 'approve';
            };
            const resolveRemote = (url: string) => {
              const session = sessions.get(url);
              if (!session) throw new Error('CONSENT_REQUIRED');
              sessions.delete(url);
              let used = false;
              return {invoke: async (req: {user_message: {text: string}}) => {
                if (used || deadline.aborted || req.user_message.text !== session.text) throw new Error('CONSENT_REQUIRED');
                used = true;
                return {text: await session.execute()};
              }};
            };
            return await runAgentManual({...frame, entered: true, requestConsent, resolveRemote, authority: child.mode === 'shielded' ? child.invocation : undefined,
              actions: registry, manifest: {actions: {agentTools: names}}, llm}, agent, String(agreed.args.requestText), parent, chain);
          } finally {
            if (protection.mode === 'shielded' && child.mode === 'shielded') protection.monitor.absorb(protection.invocation, child.invocation);
          }
        });
      }
      const ctx = {network: graph, displayOrigin: origin, baseOrigin: origin, isTop: role === 'local',
        frontMan: front, slyData: {}, trace, externalRunner: runFrame, modelOverride: model, maxSteps: 8,
        composition: {deadline: Date.now() + duration, maxAgentCalls: 12, agentCalls: 0,
          remoteCalls: 0, maxRemoteCalls: remote.size, maxCallsPerPeer: 1, peerCalls: new Map()}};
      const answer = await runAgent(ctx, front, text, null, []);
      return answer.text;
    },
  });
}

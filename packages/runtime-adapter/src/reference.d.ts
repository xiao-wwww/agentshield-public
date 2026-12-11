// Narrow declarations for the unmodified upstream modules used by the adapter.
declare module '*vendor/upstream/skills/agentify-website/runtime/actions.js' {
  import type { Arguments as Data } from '@agentshield/shield-core';
  export class ActionRegistry {
    register(scope: {base: string; network: string}, definition: object,
      handler: (args: Data, context: {requestId: string; signal: AbortSignal}) => unknown): string;
    prepare(component: {kind: 'action'; action: string; arguments: Data}): {args: Data}[];
  }
}
declare module '*vendor/upstream/skills/agentify-website/runtime/runner.js' {
  import type { Arguments, Json } from '@agentshield/shield-core';
  export function runAgent(ctx: object, agent: string, task: string, parent: number | null, chain: string[]): Promise<{text: string}>;
  export function runAgentManual(ctx: object, agent: string, task: string, parent: number | null, chain: string[]): Promise<string>;
  export function dispatchToolCall(context: object, entry: {kind: 'website'; ref: string},
    args: Arguments, parent: null, chain: string[]): Promise<{
      status: 'succeeded' | 'unknown' | 'cancelled'; result?: Json;
    }>;
}

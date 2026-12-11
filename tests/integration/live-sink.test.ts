import { it, expect, vi } from 'vitest';
import { ShieldMonitor, type Grant } from '../../packages/shield-core/src/index';
import { createAgentRunner } from '../../packages/runtime-adapter/src/agents';

it.each(['qwen2.5-7b-instruct', 'deepseek-flash'])(
  'withholds model transport when %s lacks a downstream grant',
  async (model) => {
    const origin = 'http://localhost:4173',
      networkId = 'buyer';
    const entry: Grant = {
      destinationOrigin: origin,
      networkId,
      kind: 'internal',
      capability: 'coordinator',
      effect: 'read',
      variableArgs: ['requestText', 'model', 'messages', 'tools', 'stream'],
      expiresAt: Date.now() + 60000,
    };
    const grants: Grant[] = [
      entry,
      { ...entry, kind: 'inference', networkId: 'local_live', capability: 'chat' },
    ];
    const monitor = new ShieldMonitor({
      sources: { form: { label: 'PUBLIC', integrity: 'trusted' } },
      userGrants: grants,
      destinationGrants: grants,
    });
    const invocation = monitor.begin(['form'], grants);
    const transport = vi.fn(() => {
      throw Error('UNEXPECTED_TRANSPORT');
    });
    vi.stubGlobal('location', { origin });
    vi.stubGlobal('fetch', transport);
    try {
      const runner = createAgentRunner({
        role: 'local',
        origin,
        networkId,
        routerOrigin: origin,
        model,
        transport: 'local-live',
        modelSources: ['form'],
        config: { tools: [{ name: 'coordinator', tools: [] }] },
        protection: { mode: 'shielded', monitor, invocation },
        scopes: { coordinator: { networkSources: ['form'], grants } },
      });
      await expect(runner.invoke('Public request')).rejects.toThrow();
      expect(transport).not.toHaveBeenCalled();
      expect(monitor.audit().some((e) => e.decision === 'DENY' && e.reason === 'DESTINATION_DENIED')).toBe(
        true,
      );
    } finally {
      vi.unstubAllGlobals();
    }
  },
);

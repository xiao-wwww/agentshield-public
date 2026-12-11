import { snapshot, type Invocation } from '@agentshield/shield-core';

declare const brand: unique symbol;
export type PeerPermit = { readonly [brand]: true };
interface Binding {
  origin: string;
  network: string;
  request: string;
  graph: string;
  invocation: Invocation | undefined;
  expiresAt: number;
  agentTools: readonly string[];
}
const records = new WeakMap<PeerPermit, Binding>();

// Only the consented artifact reader issues these handles. Neither function is a public entry point.
export function issuePeerPermit(origin: string, network: string, request: string,
  graph: unknown, invocation: Invocation | undefined, agentTools: readonly string[]): PeerPermit {
  const permit = Object.freeze({}) as PeerPermit;
  records.set(permit, { origin, network, request, graph: JSON.stringify(snapshot(graph)),
    invocation, expiresAt: Date.now() + 60_000, agentTools: Object.freeze([...agentTools]) });
  return permit;
}
export function consumePeerPermit(permit: PeerPermit | undefined, origin: string, network: string,
  request: string, graph: unknown, invocation: Invocation | undefined): readonly string[] {
  const binding = permit && records.get(permit);
  if (!binding || binding.expiresAt <= Date.now() || binding.origin !== origin ||
    binding.network !== network || binding.request !== request || binding.invocation !== invocation ||
    binding.graph !== JSON.stringify(snapshot(graph))) throw new Error('CONSENT_REQUIRED');
  records.delete(permit);
  return binding.agentTools;
}

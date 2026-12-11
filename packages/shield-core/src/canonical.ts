import type { Arguments, Destination, Grant, Json, Operation, Proposal } from './types.js';

export function canonicalOrigin(value: string): string {
  if (typeof value !== 'string' || !/^https?:\/\/[^\s\\/?#@]+\/?$/i.test(value)) throw new Error('Invalid origin');
  const url = new URL(value);
  if (url.hostname.includes('*')) throw new Error('Exact origin required');
  if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('HTTPS required');
  return url.origin;
}

export function identifier(value: string): string {
  if (typeof value !== 'string' || !/^[a-z\d][a-z\d_.:-]{0,127}$/i.test(value)) throw new Error('Invalid identifier');
  return value;
}

export function destination(value: Destination): Destination {
  return { destinationOrigin: canonicalOrigin(value.destinationOrigin), networkId: identifier(value.networkId) };
}

function operation(value: Operation): Operation {
  if (!['internal', 'peer', 'mcp', 'site', 'bridge', 'inference', 'fetch', 'export', 'audit', 'policy'].includes(value.kind) ||
      !['read', 'write', 'irreversible'].includes(value.effect)) throw new Error('Invalid operation');
  return { ...destination(value), kind: value.kind, capability: identifier(value.capability), effect: value.effect };
}

/** Accept the JSON data model. Accessors, sparse arrays, cycles and ambiguous values have no wire representation here. */
export function snapshot(value: unknown): Json {
  let nodes = 0;
  const path = new WeakSet<object>();
  function copy(input: unknown, depth: number): Json {
    if (++nodes > 32768 || depth > 64) throw new Error('Argument limit exceeded');
    if (input === null || typeof input === 'boolean') return input;
    if (typeof input === 'string' && input.length <= 262144) return input;
    if (typeof input === 'number' && Number.isFinite(input)) return Object.is(input, -0) ? 0 : input;
    if (typeof input !== 'object' || input === null || path.has(input)) throw new Error('Invalid argument');
    path.add(input);
    let result: Json;
    const descriptors = Object.getOwnPropertyDescriptors(input);
    if (Object.getOwnPropertySymbols(input).length) throw new Error('Invalid argument');
    if (Array.isArray(input)) {
      const array: Json[] = [];
      if (Object.keys(descriptors).length !== input.length + 1) throw new Error('Invalid array');
      for (let i = 0; i < input.length; i++) {
        const field = descriptors[String(i)];
        if (!field || !field.enumerable || !Object.hasOwn(field, 'value')) throw new Error('Invalid array element');
        array.push(copy(field.value, depth + 1));
      }
      result = Object.freeze(array);
    } else {
      const proto = Object.getPrototypeOf(input);
      if (proto !== Object.prototype && proto !== null) throw new Error('Invalid object');
      const object: Record<string, Json> = Object.create(null);
      for (const key of Object.keys(descriptors).sort()) {
        const field = descriptors[key]!;
        if (!field.enumerable || !Object.hasOwn(field, 'value')) throw new Error('Invalid object field');
        object[key] = copy(field.value, depth + 1);
      }
      result = Object.freeze(object);
    }
    path.delete(input);
    return result;
  }
  return copy(value, 0);
}

// Only maps constructed by this module contain recursively immutable canonical JSON.
const boundMaps = new WeakSet<object>();
function argumentMap(value: unknown): Arguments {
  if (value && typeof value === 'object' && boundMaps.has(value)) return value as Arguments;
  const result = snapshot(value);
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Arguments must be an object');
  boundMaps.add(result);
  return result as Arguments;
}

export function prepare(value: Proposal): Proposal {
  return Object.freeze({ ...operation(value), args: argumentMap(value.args) });
}

export function copyGrant(value: Grant): Grant {
  if (!Number.isFinite(value.expiresAt) || value.kind === 'policy') throw new Error('Invalid grant');
  const fields = value.variableArgs === undefined ? [] : value.variableArgs;
  if (!Array.isArray(fields)) throw new Error('Invalid variable argument fields');
  const variableArgs = Object.freeze(Array.from(fields, identifier));
  return Object.freeze({ ...operation(value), expiresAt: value.expiresAt, variableArgs,
    constraints: argumentMap(value.constraints === undefined ? {} : value.constraints) });
}

export function grantsMatch(layer: readonly Grant[], proposal: Proposal, now: number): boolean {
  return layer.some(grant => grant.expiresAt > now &&
    grant.destinationOrigin === proposal.destinationOrigin && grant.networkId === proposal.networkId &&
    grant.kind === proposal.kind && grant.capability === proposal.capability && grant.effect === proposal.effect &&
    Object.keys(proposal.args).every(key => Object.hasOwn(grant.constraints ?? {}, key) || grant.variableArgs?.includes(key)) &&
    Object.entries(grant.constraints ?? {}).every(([field, value]) =>
      Object.hasOwn(proposal.args, field) && JSON.stringify(proposal.args[field]) === JSON.stringify(value)));
}

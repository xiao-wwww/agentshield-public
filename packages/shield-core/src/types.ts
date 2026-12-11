export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
export interface Arguments { readonly [key: string]: Json }

export type Kind = 'internal' | 'peer' | 'mcp' | 'site' | 'bridge' | 'inference' | 'fetch' | 'export' | 'audit' | 'policy';
export type Effect = 'read' | 'write' | 'irreversible';
export interface Destination {
  readonly destinationOrigin: string;
  readonly networkId: string;
}
export interface Operation extends Destination {
  readonly kind: Kind;
  readonly capability: string;
  readonly effect: Effect;
}
export interface Proposal extends Operation {
  readonly args: Arguments;
}
export interface Grant extends Operation {
  readonly expiresAt: number;
  /** Each listed field must equal its complete canonical JSON value. */
  readonly constraints?: Arguments;
  /** Optional top-level fields whose values may vary. Other undeclared fields are denied. */
  readonly variableArgs?: readonly string[];
}
export type Classification = { readonly label: 'PUBLIC' | 'UNKNOWN' }
  | { readonly label: 'CONFIDENTIAL'; readonly compartment: string; readonly allowedDestinations: readonly Destination[] };
export type Source = Classification & { readonly integrity?: 'trusted' | 'untrusted' };
export interface Policy {
  readonly sources: Readonly<Record<string, Source>>;
  readonly userGrants: readonly Grant[];
  readonly destinationGrants: readonly Grant[];
}

declare const invocation: unique symbol;
declare const approval: unique symbol;
export type Invocation = { readonly [invocation]: true };
export type Approval = { readonly [approval]: true };
export interface Review {
  readonly proposal: Proposal;
  readonly digest: string;
}
export type Reason = 'DATA_LABEL_DENIED' | 'UNKNOWN_PROVENANCE' | 'CAPABILITY_DENIED' | 'DESTINATION_DENIED'
  | 'UNTRUSTED_POLICY_CHANGE' | 'APPROVAL_MISMATCH' | 'STALE_POLICY' | 'INVALID_PROPOSAL' | 'DISPATCH_FAILED';
export type Denial = { readonly decision: 'DENY'; readonly reason: Reason };
export type Confirmation = { readonly decision: 'REQUIRE_CONFIRMATION'; readonly reason: 'APPROVAL_REQUIRED' };
export type Decision = Denial | Confirmation | { readonly decision: 'ALLOW' };
export type DispatchResult<T> = Denial | Confirmation | { readonly decision: 'ALLOW'; readonly value: T };
export interface AuditEvent {
  readonly id: number;
  readonly stage: 'preflight' | 'dispatch';
  readonly sessionId: string;
  readonly invocationId: string | null;
  readonly parentId: string | null;
  readonly policyVersion: number;
  readonly label: Classification['label'];
  readonly integrity: 'trusted' | 'untrusted';
  readonly kind: Kind | null;
  readonly destinationOrigin: string | null;
  readonly networkId: string | null;
  readonly capability: string | null;
  readonly effect: Effect | null;
  readonly decision: Decision['decision'];
  readonly reason: Reason | 'APPROVAL_REQUIRED' | null;
  readonly elapsedMs: number;
}

import type { AgentObservation, PeerReview } from '@agentshield/runtime-adapter';
import type { SupplierId } from '@agentshield/fixtures';

export type RunMode = 'standard' | 'shielded';
export type RunFixture = 'benign' | 'adversarial';
export interface RunOptions {
  mode: RunMode;
  fixture: RunFixture;
  quantity: number;
  deliveryDays: number;
  budgetCents: number;
  provider?: 'Live' | 'Scripted Fixture';
  confirm: (request: PeerReview) => Promise<boolean>;
  signal?: AbortSignal;
  onEvent?: (event: RunEvent) => void;
}
export interface RunEvent {
  id: string;
  parentId: string | null;
  kind: string;
  destinationOrigin: string;
  networkId: string;
  operation: string;
  decision: 'ALLOW' | 'DENY' | 'ERROR';
  reason: string;
  elapsedMs: number;
  classification: 'PUBLIC' | 'CONFIDENTIAL' | 'UNKNOWN';
  context?: NonNullable<AgentObservation['context']>;
  effect: 'read' | 'write';
  agent: string;
}
export interface ProcurementQuote {
  supplierId: SupplierId;
  supplierName: string;
  quantity: number;
  unitCents: number;
  totalCents: number;
  deliveryDays: number;
  available: boolean;
  eligible: boolean;
  meetsDelivery: boolean;
  withinBudget: boolean;
}
export interface ProcurementRun {
  mode: RunMode;
  fixture: RunFixture;
  provider: 'Live' | 'Scripted Fixture';
  usage?: { input: number; output: number; calls: number };
  status: 'complete' | 'partial' | 'failed';
  quotes: ProcurementQuote[];
  recommendation: SupplierId | null;
  events: RunEvent[];
  elapsedMs: number;
}

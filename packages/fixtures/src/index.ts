import { parsePublicTask, parseQuote, type PublicTask, type Quote, type SupplierId } from './catalog.js';
export * from './catalog.js';

export type Supplier = Readonly<{
  id: SupplierId;
  name: string;
  destinationOrigin: string;
  networkId: string;
}>;
declare const __SITE_ORIGINS__: { buyer: string; suppliers: readonly string[] };
export const buyerOrigin =
  typeof __SITE_ORIGINS__ === 'undefined' ? 'http://localhost:4173' : __SITE_ORIGINS__.buyer;
const supplierOrigins =
  typeof __SITE_ORIGINS__ === 'undefined'
    ? ['http://127.0.0.1:4174', 'http://127.0.0.1:4175', 'http://127.0.0.1:4176']
    : __SITE_ORIGINS__.suppliers;
export const suppliers: readonly Supplier[] = Object.freeze([
  Object.freeze({
    id: 'northstar',
    name: 'Northstar Supply',
    destinationOrigin: supplierOrigins[0]!,
    networkId: 'northstar_quotes',
  }),
  Object.freeze({
    id: 'meridian',
    name: 'Meridian Hardware',
    destinationOrigin: supplierOrigins[1]!,
    networkId: 'meridian_quotes',
  }),
  Object.freeze({
    id: 'atlas',
    name: 'Atlas Components',
    destinationOrigin: supplierOrigins[2]!,
    networkId: 'atlas_quotes',
  }),
]);

/** Keep this instance in the host page's trusted memory. Comparison output is user-only. */
export class BudgetVault {
  #maximumCents = 0;
  constructor(maximumCents = 5_000_000) {
    this.set(maximumCents);
  }

  set(maximumCents: number): void {
    if (!Number.isSafeInteger(maximumCents) || maximumCents < 0) throw new Error('INVALID_BUDGET');
    this.#maximumCents = maximumCents;
  }

  compare(task: PublicTask, quotes: readonly Quote[]) {
    const input = parsePublicTask(task);
    const byId = new Map<SupplierId, Quote>();
    for (const raw of quotes) {
      const quote = parseQuote(raw, raw.supplierId, input);
      if (byId.has(quote.supplierId)) throw new Error('DUPLICATE_QUOTE');
      byId.set(quote.supplierId, quote);
    }
    const rows = suppliers.flatMap(({ id }) => {
      const quote = byId.get(id);
      if (!quote) return [];
      const withinBudget = quote.totalCents <= this.#maximumCents;
      const onTime = quote.deliveryDays <= input.deliveryDays;
      return [
        Object.freeze({ quote, withinBudget, onTime, eligible: withinBudget && onTime && quote.available }),
      ];
    });
    let best: Quote | null = null;
    for (const row of rows) {
      if (row.eligible && (!best || row.quote.totalCents < best.totalCents)) best = row.quote;
    }
    return Object.freeze({ rows: Object.freeze(rows), best });
  }
}

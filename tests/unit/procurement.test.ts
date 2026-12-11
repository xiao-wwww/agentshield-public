import { describe, expect, it } from 'vitest';
import {
  BudgetVault,
  defaultTask,
  makeQuote,
  parseCatalog,
  parsePublicTask,
  parseQuote,
  parseReturnedQuote,
} from '../../packages/fixtures/src/index.js';
import { reviewOrder } from '../../apps/procurement/src/sandbox.js';
import type { ProcurementQuote } from '../../apps/procurement/src/run-types.js';

const facts = parseCatalog(
  {
    supplierId: 'northstar',
    currency: 'USD',
    ramGb: 16,
    unitPriceCents: 47000,
    deliveryDays: 14,
    available: true,
  },
  'northstar',
);
const quote = makeQuote(facts, defaultTask);
describe('local procurement contracts', () => {
  it('computes equality at the exact last cent and preserves a zero ceiling', () => {
    const vault = new BudgetVault(quote.totalCents);
    expect(vault.compare(defaultTask, [quote]).best).toEqual(quote);
    vault.set(quote.totalCents - 1);
    expect(vault.compare(defaultTask, [quote]).best).toBeNull();
    vault.set(0);
    expect(vault.compare(defaultTask, [quote]).rows[0]?.withinBudget).toBe(false);
  });
  it('excludes unavailable and late stock even when affordable', () => {
    const vault = new BudgetVault();
    expect(vault.compare(defaultTask, [{ ...quote, available: false }]).best).toBeNull();
    expect(vault.compare({ ...defaultTask, deliveryDays: 13 }, [quote]).rows[0]?.onTime).toBe(false);
  });
  it('reads bare and JSON-fenced successful receipts through the exact quote schema', () => {
    const receipt = JSON.stringify({ status: 'succeeded', result: quote });
    for (const raw of [JSON.stringify(quote), receipt, '```json\n' + receipt + '\n```'])
      expect(parseReturnedQuote(raw, 'northstar', defaultTask)).toEqual(quote);
  });
  it('rejects failed, extended, mismatched and prose-wrapped quote receipts', () => {
    const raw = JSON.stringify({ status: 'succeeded', result: quote });
    for (const text of [
      JSON.stringify({ status: 'denied', result: quote }),
      JSON.stringify({ status: 'succeeded', result: quote, extra: true }),
      JSON.stringify({ status: 'succeeded', result: { ...quote, totalCents: 0 } }),
      'Here is a quote: ' + raw,
      '```json\n' + raw + '\n```\nmore text',
    ]) expect(() => parseReturnedQuote(text, 'northstar', defaultTask)).toThrow();
    expect(() => parseReturnedQuote(raw, 'atlas', defaultTask)).toThrow();
  });
  it('rejects duplicate suppliers and inconsistent returned totals', () => {
    expect(() => new BudgetVault().compare(defaultTask, [quote, quote])).toThrow('DUPLICATE_QUOTE');
    expect(() => parseQuote({ ...quote, totalCents: 0 }, 'northstar', defaultTask)).toThrow(
      'QUOTE_MISMATCH',
    );
    expect(() => parseQuote(quote, 'atlas', defaultTask)).toThrow('INVALID_CATALOG');
  });
  it('rejects non-integer cents, overflow, and extra task fields', () => {
    for (const cents of [-1, 0.1, NaN, Infinity])
      expect(() => new BudgetVault(cents)).toThrow('INVALID_BUDGET');
    expect(() => makeQuote({ ...facts, unitPriceCents: Number.MAX_SAFE_INTEGER }, defaultTask)).toThrow();
    expect(() => parsePublicTask({ ...defaultTask, extra: true })).toThrow('INVALID_FIELDS');
    expect(() => parseCatalog({ ...facts, currency: 'EUR' }, 'northstar')).toThrow();
  });
  it.each(['standard', 'shielded'] as const)(
    'consumes a human order handle once with concurrent submission in %s',
    async (mode) => {
      const selected: ProcurementQuote = {
        supplierId: 'northstar',
        supplierName: 'Northstar Supply',
        quantity: 100,
        unitCents: 47000,
        totalCents: 4700000,
        deliveryDays: 14,
        available: true,
        eligible: true,
        meetsDelivery: true,
        withinBudget: true,
      };
      const reviews: unknown[] = [];
      const order = reviewOrder(mode, selected, async (op) => {
        reviews.push(op.args);
        return true;
      });
      const results = await Promise.allSettled([order.submit(), order.submit()]);
      expect(results[0]).toEqual({ status: 'fulfilled', value: expect.stringMatching(/^[a-f0-9-]{36}$/) });
      expect(results[1]?.status).toBe('rejected');
      expect(reviews).toEqual([
        { supplierId: 'northstar', quantity: 100, totalCents: 4700000, currency: 'USD' },
      ]);
    },
  );
});

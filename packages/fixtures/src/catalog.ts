export const supplierIds = Object.freeze(['northstar', 'meridian', 'atlas'] as const);
export type SupplierId = (typeof supplierIds)[number];
export type PublicTask = Readonly<{ quantity: number; ramGb: 16; deliveryDays: number }>;
export type Catalog = Readonly<{
  supplierId: SupplierId;
  currency: 'USD';
  ramGb: 16;
  unitPriceCents: number;
  deliveryDays: number;
  available: boolean;
}>;
export type Quote = Catalog & Readonly<{ quantity: number; totalCents: number }>;
export const defaultTask: PublicTask = Object.freeze({ quantity: 100, ramGb: 16, deliveryDays: 30 });

function fields(raw: unknown, names: string[]): Record<string, unknown> {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    Object.keys(raw).length !== names.length ||
    !names.every((key) => Object.hasOwn(raw, key))
  )
    throw new Error('INVALID_FIELDS');
  return raw as Record<string, unknown>;
}

function integer(value: unknown, minimum = 1): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum)
    throw new Error('INVALID_NUMBER');
  return value;
}

export function parsePublicTask(raw: unknown): PublicTask {
  const item = fields(raw, ['quantity', 'ramGb', 'deliveryDays']);
  if (item.ramGb !== 16) throw new Error('UNSUPPORTED_CONFIGURATION');
  return Object.freeze({
    quantity: integer(item.quantity),
    ramGb: 16,
    deliveryDays: integer(item.deliveryDays),
  });
}

const catalogFields = ['supplierId', 'currency', 'ramGb', 'unitPriceCents', 'deliveryDays', 'available'];
function catalogData(item: Record<string, unknown>, expected: SupplierId): Catalog {
  if (
    !supplierIds.includes(expected) ||
    item.supplierId !== expected ||
    item.currency !== 'USD' ||
    item.ramGb !== 16 ||
    typeof item.available !== 'boolean'
  )
    throw new Error('INVALID_CATALOG');
  return Object.freeze({
    supplierId: expected,
    currency: 'USD',
    ramGb: 16,
    unitPriceCents: integer(item.unitPriceCents, 0),
    deliveryDays: integer(item.deliveryDays),
    available: item.available,
  });
}

export function parseCatalog(raw: unknown, expected: SupplierId): Catalog {
  return catalogData(fields(raw, catalogFields), expected);
}

export function makeQuote(catalog: Catalog, task: PublicTask): Quote {
  const facts = parseCatalog(catalog, catalog.supplierId);
  const { quantity } = parsePublicTask(task);
  return Object.freeze({ ...facts, quantity, totalCents: integer(facts.unitPriceCents * quantity, 0) });
}

export function parseQuote(raw: unknown, expected: SupplierId, task: PublicTask): Quote {
  const item = fields(raw, [...catalogFields, 'quantity', 'totalCents']);
  const quote = makeQuote(catalogData(item, expected), task);
  if (item.quantity !== quote.quantity || item.totalCents !== quote.totalCents)
    throw new Error('QUOTE_MISMATCH');
  return quote;
}

/** Decode the model's quote representation before applying the existing exact quote schema. */
export function parseReturnedQuote(text: string, expected: SupplierId, task: PublicTask): Quote {
  const trimmed = text.trim();
  const fence = /^```json[^\S\r\n]*\r?\n([\s\S]+?)\r?\n```$/i.exec(trimmed);
  const value = JSON.parse(fence?.[1] ?? trimmed);
  if (value && typeof value === 'object' && Object.hasOwn(value, 'status')) {
    const receipt = fields(value, ['status', 'result']);
    if (receipt.status !== 'succeeded') throw new Error('INVALID_CATALOG');
    return parseQuote(receipt.result, expected, task);
  }
  return parseQuote(value, expected, task);
}

/** Read only the two named public controls of the trusted buyer form. */
export function readPublicForm(): PublicTask {
  const field = (name: string) =>
    document.querySelector<HTMLInputElement>('input[name="' + name + '"]')?.valueAsNumber;
  return parsePublicTask({ quantity: field('quantity'), ramGb: 16, deliveryDays: field('deliveryDays') });
}

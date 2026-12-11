import { makeQuote, parseCatalog, parsePublicTask } from './catalog.js';

export function quoteAction(supplierId, availability) {
  return {
    name: 'get_quote', description: 'Read the nonbinding USD catalog quote for the requested quantity of 16GB workstations.',
    effect: 'read', availability, callerOrigins: ['http://localhost:4173'],
    inputSchema: { type: 'object', properties: {
      quantity: { type: 'integer', minimum: 1 }, ramGb: { type: 'integer', enum: [16] },
      deliveryDays: { type: 'integer', minimum: 1 },
    }, required: ['quantity', 'ramGb', 'deliveryDays'], additionalProperties: false },
    async execute(input) {
      const task = parsePublicTask(input);
      const response = await fetch(new URL('./catalog.json', import.meta.url), {
        credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error('Catalog unavailable');
      const catalog = parseCatalog(await response.json(), supplierId);
      return makeQuote(catalog, task);
    },
  };
}

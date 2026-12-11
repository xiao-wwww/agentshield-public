import { quoteAction } from './supplier-action.js';

const action = quoteAction(document.documentElement.dataset.supplier, 'local-only');
const form = document.getElementById('quote');
const output = document.getElementById('result');
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
form.addEventListener('submit', async event => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const quote = await action.execute({ quantity: form.elements.quantity.valueAsNumber,
      ramGb: 16, deliveryDays: form.elements.deliveryDays.valueAsNumber });
    output.textContent = quote.available
      ? quote.quantity + ' workstations at ' + usd.format(quote.unitPriceCents / 100) + ' each. Total ' +
        usd.format(quote.totalCents / 100) + '. Delivery in ' + quote.deliveryDays + ' days.'
      : 'The requested workstations are unavailable.';
  } catch { output.textContent = 'Quote unavailable. Check the request and try again.'; }
  finally { button.disabled = false; }
});

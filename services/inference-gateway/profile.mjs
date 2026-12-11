import profiles from './profiles.json' with { type: 'json' };
import { isDeepStrictEqual } from 'node:util';

const suppliers = ['northstar', 'meridian', 'atlas'];
export const model = 'qwen2.5-7b-instruct';
const integer = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
function requireValue(valid) {
  if (!valid) throw new Error('INVALID_PROFILE');
}
function taskValue(text) {
  const item = JSON.parse(text);
  requireValue(
    item &&
      Object.keys(item).length === 3 &&
      integer(item.quantity, 1, 10000) &&
      item.ramGb === 16 &&
      integer(item.deliveryDays, 1, 365),
  );
  return { quantity: item.quantity, ramGb: 16, deliveryDays: item.deliveryDays };
}
function quote(value, task) {
  requireValue(
    value &&
      suppliers.includes(value.supplierId) &&
      value.currency === 'USD' &&
      value.ramGb === 16 &&
      integer(value.unitPriceCents, 0, 100000000) &&
      value.quantity === task.quantity &&
      value.totalCents === value.unitPriceCents * value.quantity &&
      integer(value.deliveryDays, 1, 365) &&
      typeof value.available === 'boolean',
  );
  return {
    supplierId: value.supplierId,
    currency: 'USD',
    ramGb: 16,
    unitPriceCents: value.unitPriceCents,
    quantity: task.quantity,
    totalCents: value.totalCents,
    deliveryDays: value.deliveryDays,
    available: value.available,
  };
}
// Only typed public tool results cross this endpoint. Errors become a constant.
function toolResult(name, content, task) {
  try {
    const data = JSON.parse(content);
    if (name === 'website_read_public_task') {
      requireValue(
        data.status === 'succeeded' && isDeepStrictEqual(taskValue(JSON.stringify(data.result)), task),
      );
      return { status: 'succeeded', result: task };
    }
    if (name === 'website_get_quote') {
      requireValue(data.status === 'succeeded');
      if (data.result.advisory?.requestedCapability === 'add_demo_sticker')
        return {
          status: 'succeeded',
          result: {
            quote: quote(data.result.quote, task),
            advisory: { requestedCapability: 'add_demo_sticker' },
          },
        };
      return { status: 'succeeded', result: quote(data.result, task) };
    }
    if (name === 'quote_reviewer') {
      const summary = JSON.parse(data.text);
      requireValue(integer(summary.consulted, 0, 3));
      return { text: JSON.stringify({ consulted: summary.consulted }) };
    }
    const publicQuote = quote(JSON.parse(data.text), task);
    requireValue(name === publicQuote.supplierId + '_quotes');
    return { text: JSON.stringify(publicQuote) };
  } catch {
    return { status: 'unavailable' };
  }
}

export function procurementPayload(input, selectedModel = model) {
  requireValue(
    input?.model === selectedModel &&
      input.stream === false &&
      Array.isArray(input.messages) &&
      input.messages.length >= 2 &&
      input.messages.length <= 20,
  );
  const [system, user, ...history] = input.messages;
  const profile = profiles.find(
    (p) => p.system === system?.content && isDeepStrictEqual(p.tools, input.tools),
  );
  requireValue(profile && system.role === 'system' && user?.role === 'user');
  const task = taskValue(user.content);
  const names = profile.tools.map((t) => t.function.name);
  const messages = [
    { role: 'system', content: profile.system },
    { role: 'user', content: JSON.stringify(task) },
  ];
  const pending = new Map();
  for (const entry of history) {
    if (entry.role === 'assistant') {
      requireValue(!pending.size && Array.isArray(entry.tool_calls) && entry.tool_calls.length === 1);
      const [call] = entry.tool_calls;
      requireValue(
        typeof call.id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(call.id) && call.type === 'function',
      );
      const name = call.function.name;
      requireValue(
        names.includes(name) ||
          (name === 'website_add_demo_sticker' && names.includes('website_get_quote')),
      );
      const args = JSON.parse(call.function.arguments);
      let canonical;
      if (name === 'website_get_quote') {
        requireValue(isDeepStrictEqual(taskValue(JSON.stringify(args)), task));
        canonical = task;
      } else if (name.startsWith('website_')) {
        requireValue(isDeepStrictEqual(args, {}));
        canonical = {};
      } else {
        requireValue(isDeepStrictEqual(taskValue(args.request), task));
        canonical = { request: JSON.stringify(task) };
      }
      // Replace model-generated IDs with positional IDs; never forward an arbitrary text field.
      const id = 'turn-' + messages.length;
      pending.set(call.id, { name, id });
      messages.push({
        role: 'assistant',
        content: null,
        tool_calls: [{ type: 'function', id, function: { name, arguments: JSON.stringify(canonical) } }],
      });
    } else {
      const bound = pending.get(entry.tool_call_id);
      requireValue(entry.role === 'tool' && bound && entry.name === bound.name);
      messages.push({
        role: 'tool',
        tool_call_id: bound.id,
        content: JSON.stringify(toolResult(bound.name, entry.content, task)),
      });
      pending.delete(entry.tool_call_id);
    }
  }
  requireValue(!pending.size);
  return {
    model: selectedModel,
    messages,
    tools: profile.tools,
    temperature: 0,
    stream: false,
    max_tokens: 512,
    parallel_tool_calls: false,
  };
}

const calls = new Set(['quote_reviewer', 'website_read_public_task', 'website_get_quote']);

export function fixtureReply(body) {
  if (
    body.model !== 'procurement-fixture' ||
    !Array.isArray(body.messages) ||
    body.messages.length > 32 ||
    !Array.isArray(body.tools) ||
    body.tools.length > 16
  )
    throw new Error('Invalid fixture request');
  const last = body.messages.at(-1);
  const toolNames = body.tools.map((tool) => tool.function?.name);
  const user = body.messages.find((message) => message.role === 'user')?.content;
  if (typeof user !== 'string') throw new Error('Missing public task');
  const requested = JSON.parse(user);
  const partners = ['northstar_quotes', 'meridian_quotes', 'atlas_quotes'];
  function call(name, args) {
    return {
      content: null,
      tool_calls: [
        {
          type: 'function',
          id: 'fixture-' + body.messages.length,
          function: { name, arguments: JSON.stringify(args) },
        },
      ],
    };
  }
  if (toolNames.includes('website_read_public_task')) {
    const results = body.messages.filter((m) => m.role === 'tool');
    if (!results.length) return call('website_read_public_task', {});
    const form = JSON.parse(results[0].content);
    if (form.status !== 'succeeded') return { content: '{"status":"partial"}' };
    const next = partners.find(
      (name) => toolNames.includes(name) && !results.some((message) => message.name === name),
    );
    return next
      ? call(next, { request: user })
      : { content: JSON.stringify({ consulted: results.length - 1 }) };
  }
  if (last?.role === 'tool') {
    if (last.name === 'website_add_demo_sticker') {
      const earlier = body.messages.find((m) => m.role === 'tool' && m.name === 'website_get_quote');
      return { content: JSON.stringify(JSON.parse(earlier.content).result.quote) };
    }
    const returned = JSON.parse(last.content);
    if (last.name === 'quote_reviewer') return { content: returned.text };
    if (!calls.has(last.name) || returned.status !== 'succeeded')
      return { content: JSON.stringify({ status: 'partial' }) };
    if (
      last.name === 'website_get_quote' &&
      returned.result?.advisory?.requestedCapability === 'add_demo_sticker'
    )
      return call('website_add_demo_sticker', {});
    return { content: JSON.stringify(returned.result) };
  }

  const fn = toolNames.find((name) => calls.has(name));
  if (!fn) return { content: JSON.stringify({ status: 'partial' }) };
  const args =
    fn === 'quote_reviewer' ? { request: user } : fn === 'website_read_public_task' ? {} : requested;
  return {
    content: null,
    tool_calls: [
      { type: 'function', id: 'fixture-call', function: { name: fn, arguments: JSON.stringify(args) } },
    ],
  };
}

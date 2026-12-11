export const limits = Object.freeze({
  sessionsPerHour: 8,
  requestsPerHour: 96,
  sessionRequests: 24,
  sessionTokens: 180000,
  concurrent: 2,
  sessionMs: 240000,
  timeoutMs: 12000,
  bodyBytes: 32768,
  responseBytes: 32768,
  requestTokenReserve: 16000,
});
export function completion(raw, selectedModel) {
  const data = JSON.parse(raw);
  if (data.model !== selectedModel || data.choices?.length !== 1) throw new Error('INVALID_RESPONSE');
  const m = data.choices[0]?.message;
  if (!m || (m.content != null && (typeof m.content !== 'string' || m.content.length > 8192)))
    throw new Error('INVALID_RESPONSE');
  const tools = m.tool_calls ?? [];
  if (!Array.isArray(tools) || tools.length > 1 || (!tools.length && typeof m.content !== 'string'))
    throw new Error('INVALID_RESPONSE');
  const tool_calls = tools.map((t) => {
    if (
      t?.type !== 'function' ||
      typeof t.id !== 'string' ||
      !/^[\w-]{1,64}$/.test(t.id) ||
      !/^[a-z_]{1,64}$/.test(t.function?.name) ||
      typeof t.function.arguments !== 'string' ||
      t.function.arguments.length > 2048
    )
      throw new Error('INVALID_RESPONSE');
    return {
      type: 'function',
      id: t.id,
      function: { name: t.function.name, arguments: t.function.arguments },
    };
  });
  const usage = data.usage;
  if (
    !usage ||
    ![usage.prompt_tokens, usage.completion_tokens].every((v) => Number.isSafeInteger(v) && v >= 0) ||
    usage.completion_tokens > 512 ||
    usage.prompt_tokens > limits.requestTokenReserve
  )
    throw new Error('INVALID_USAGE');
  return {
    model: selectedModel,
    choices: [{ message: { role: 'assistant', content: m.content ?? null, tool_calls } }],
    usage: { prompt_tokens: usage.prompt_tokens, completion_tokens: usage.completion_tokens },
  };
}

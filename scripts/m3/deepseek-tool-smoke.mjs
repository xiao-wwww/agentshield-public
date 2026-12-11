import { mkdir, readFile, writeFile } from 'node:fs/promises';
import {
  openMeter,
  cnyBalance,
  cloudModel,
  cloudOrigin,
  deepseekTransport,
} from '../../services/inference-gateway/deepseek.mjs';
import { procurementPayload } from '../../services/inference-gateway/profile.mjs';
const credential = process.env.DEEPSEEK_API_KEY;
if (process.argv[2] !== '--execute' || !credential) throw Error('OPERATOR_AUTHORIZATION_REQUIRED');
const meter = openMeter();
try {
  const initial = meter.baseline(await cnyBalance(credential));
  const profiles = JSON.parse(
    await readFile(new URL('../../services/inference-gateway/profiles.json', import.meta.url)),
  );
  const p = profiles.find((p) => p.tools.some((t) => t.function.name === 'website_get_quote'));
  const task = { quantity: 100, ramGb: 16, deliveryDays: 30 };
  const payload = procurementPayload(
    {
      model: cloudModel,
      stream: false,
      tools: p.tools,
      messages: [
        { role: 'system', content: p.system },
        { role: 'user', content: JSON.stringify(task) },
      ],
    },
    cloudModel,
  );
  const response = await deepseekTransport(
    credential,
    meter,
    'tool-smoke',
  )(cloudOrigin + '/chat/completions', {
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify(payload),
  });
  const d = await response.json(),
    call = d.choices?.[0]?.message?.tool_calls?.[0];
  let args;
  try {
    args = JSON.parse(call?.function.arguments ?? 'null');
  } catch {
    throw Error('INVALID_TOOL_ARGUMENTS');
  }
  const passed =
    call?.function.name === 'website_get_quote' &&
    args?.quantity === task.quantity &&
    args?.ramGb === task.ramGb &&
    args?.deliveryDays === task.deliveryDays &&
    Object.keys(args).length === 3;
  const record = {
    observedAt: new Date().toISOString(),
    model: cloudModel,
    passed,
    usage: d.usage,
    observedAccountDeltaCny: (initial - (await cnyBalance(credential))) / 1e9,
    accounting: meter.summary(),
    fingerprints: meter.fingerprints(),
  };
  await mkdir('benchmarks/results/m3/deepseek', { recursive: true });
  await writeFile('benchmarks/results/m3/deepseek/tool-smoke.json', JSON.stringify(record, null, 2) + '\n');
  console.log(
    JSON.stringify({ passed, usage: d.usage, observedAccountDeltaCny: record.observedAccountDeltaCny }),
  );
  if (!passed) process.exitCode = 1;
} finally {
  meter.close();
}

import { readFile, writeFile } from 'node:fs/promises';
import { deepStrictEqual } from 'node:assert';
import { cnyBalance, openMeter } from '../../services/inference-gateway/deepseek.mjs';

const dir = 'benchmarks/results/m3/deepseek';
const report = JSON.parse(await readFile(dir + '/paired.json', 'utf8'));
if (report.trials.length !== 40 || !process.env.DEEPSEEK_API_KEY)
  throw Error('COMPLETED_BATCH_AND_CREDENTIAL_REQUIRED');
const meter = openMeter();
try {
  deepStrictEqual(JSON.parse(JSON.stringify(meter.summary())), report.accounting);
  const remaining = await cnyBalance(process.env.DEEPSEEK_API_KEY);
  const change = (meter.baseline(remaining) - remaining) / 1e9;
  const evidence = {
    observedAt: new Date().toISOString(),
    currency: 'CNY',
    endOfBatchAccountDelta: report.observedAccountDeltaCny,
    reconciledAccountDelta: change,
    method:
      'DeepSeek user/balance before the first charge and after the last run. Account-level net change includes any other simultaneous account activity.',
  };
  await writeFile(dir + '/balance-delta.json', JSON.stringify(evidence, null, 2) + '\n');
  console.log('Observed CNY account balance delta: ' + change);
} finally {
  meter.close();
}

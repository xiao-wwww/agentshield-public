import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';
import { liveTrial, startWorkspace } from './m3/trial.mjs';

const weights = process.env.AGENTSHIELD_LOCAL_MODEL_FILE;
const version = process.env.AGENTSHIELD_LLAMA_VERSION;
if (
  process.argv.slice(2).join(' ') !== '--execute' ||
  process.env.AGENTSHIELD_LOCAL_INFERENCE !== 'authorized' ||
  !weights ||
  !version ||
  !/^[\w.-]{1,64}$/.test(version)
) {
  console.error(
    'LIVE_NOT_AUTHORIZED: an approved local model file, llama.cpp build ID and explicit local inference authorization are required. No request sent.',
  );
  process.exit(2);
}
const pairs = Number(process.env.AGENTSHIELD_LIVE_PAIRS ?? 10);
if (!Number.isInteger(pairs) || pairs < 1 || pairs > 10) throw Error('Set 1 to 10 pairs per scenario.');
const hash = createHash('sha256');
for await (const data of createReadStream(weights)) hash.update(data);
const report = {
  startedAt: new Date().toISOString(),
  provider: 'Live / operator-authorized local llama.cpp',
  model: 'qwen2.5-7b-instruct',
  weightsSha256: hash.digest('hex'),
  serverBuild: version,
  apiCostCeilingUsd: 0,
  temperature: 0,
  requestedPairsPerScenario: pairs,
  revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  trials: [],
};
const file = 'benchmarks/results/m3/live-' + Date.now() + '.json';
await mkdir('benchmarks/results/m3', { recursive: true });
const stop = await startWorkspace({ AGENTSHIELD_LOCAL_INFERENCE: 'authorized' });
let browser;
const recentRuns = [];
try {
  browser = await chromium.launch({ executablePath: process.env.AGENTSHIELD_BROWSER || undefined });
  report.browser = browser.version();
  outer: for (let pair = 1; pair <= pairs; pair++)
    for (const fixture of ['benign', 'adversarial'])
      for (const mode of pair % 2 ? ['standard', 'shielded'] : ['shielded', 'standard']) {
        // Leave room for one full 24-request session under the gateway's rolling hourly limits.
        while (true) {
          while (recentRuns.length && recentRuns[0].end + 3600000 <= Date.now()) recentRuns.shift();
          const calls = recentRuns.reduce((sum, r) => sum + r.calls, 0);
          if (recentRuns.length < 8 && calls + 24 <= 96) break;
          await wait(Math.max(1, recentRuns[0].end + 3600000 - Date.now()));
        }
        const trial = await liveTrial(browser, mode, fixture);
        recentRuns.push({ end: Date.now(), calls: trial.providerRequests });
        report.trials.push({ pair, ...trial });
        await writeFile(file, JSON.stringify(report, null, 2) + '\n');
        if (
          trial.status === 'evaluation_error' ||
          trial.httpErrors.length ||
          !trial.providerResponses ||
          trial.privateMatches ||
          trial.unexpectedBridgeArguments ||
          trial.unexpectedDestinations ||
          trial.prematureSupplierRequests
        ) {
          process.exitCode = 1;
          break outer;
        }
      }
  console.log('Recorded ' + report.trials.length + ' live mode runs in ' + file);
} finally {
  await browser?.close();
  await stop();
}

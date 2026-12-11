import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

// Keep the examples at their published loopback origins. The bridge uses these
// origins in its allowlist. A listening port collision must fail the test.
export async function serveExample(upstream, folder, hostname, port, logFile) {
  const args = [join(upstream, 'skills/agentify-website/scripts/serve_site.mjs'),
    join(upstream, 'examples', folder), '--host', hostname, '--port', String(port), '--log', logFile];
  const processHandle = spawn(process.execPath, args, {
    windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const output = createInterface({ input: processHandle.stdout });
  let stderr = '';
  processHandle.stderr.on('data', chunk => { stderr += chunk.toString().slice(0, 1024); });
  const exited = once(processHandle, 'exit');
  const timer = setTimeout(() => processHandle.kill(), 10000);
  try {
    await Promise.race([
      (async () => {
        for await (const line of output) if (line.startsWith('Open http://')) return;
        throw new Error(`Example server failed to start on ${hostname}:${port}. ${stderr.trim()}`);
      })(),
      exited.then(() => { throw new Error(`Example server exited on ${hostname}:${port}. ${stderr.trim()}`); }),
    ]);
  } catch (error) {
    processHandle.kill();
    throw error;
  } finally {
    clearTimeout(timer);
    output.close();
  }
  return async () => {
    if (processHandle.exitCode === null && processHandle.signalCode === null) processHandle.kill();
    await exited;
  };
}

export async function requestsReceived(logFile) {
  try {
    const log = await readFile(logFile, 'utf8');
    return log.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

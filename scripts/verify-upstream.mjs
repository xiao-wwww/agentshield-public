import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const upstream = resolve(process.env.UPSTREAM_DIR || resolve(root, "vendor/upstream"));
const revision = "7d99d6361743812963d071c65705a151e1e09293";
const scripts = "skills/agentify-website/scripts/";
const sites = [
  ["examples/guesthouse_agentified", "tidewhistle_guesthouse"],
  ["examples/harbor_tours_agentified", "marrow_point_harbor_tours"],
  ["examples/marrow_point_pizza_agentified", "little_oven_pizza"],
];

function git(...args) {
  const result = spawnSync("git", args, { cwd: upstream, encoding: "utf8", windowsHide: true });
  if (result.status !== 0) throw new Error("Cannot inspect Git checkout at UPSTREAM_DIR");
  return result.stdout.trim();
}

function check(args) {
  const result = spawnSync(process.execPath, args, {
    cwd: upstream, encoding: "utf8", timeout: 30_000, windowsHide: true,
  });
  // Commands read only the pinned public example files. Remove the local checkout path.
  const sanitize = (output) => (output || "").replaceAll(upstream, "<upstream>").trimEnd();
  return {
    command: ["node", ...args],
    exitCode: result.status,
    error: result.error?.code ?? null,
    stdout: sanitize(result.stdout),
    stderr: sanitize(result.stderr),
  };
}

async function serve(directory, servers) {
  const args = [scripts + "serve_site.mjs", directory, "--host", "127.0.0.1", "--port", "0"];
  const child = spawn(process.execPath, args, {
    cwd: upstream, stdio: ["ignore", "pipe", "inherit"], windowsHide: true,
  });
  const closed = once(child, "close");
  servers.push({ child, closed });
  const lines = createInterface({ input: child.stdout });
  const timeout = setTimeout(() => child.kill(), 10_000);
  try {
    for await (const line of lines) {
      const match = /^Open (http:\/\/127\.0\.0\.1:\d+)\/$/.exec(line);
      if (match) return { command: ["node", ...args], origin: match[1] };
    }
    throw new Error("Official server did not announce a loopback origin for " + directory);
  } finally {
    clearTimeout(timeout);
    lines.close();
  }
}

const args = process.argv.slice(2);
if (args.length > 1 || (args.length && args[0] !== "--evidence")) {
  throw new Error("Usage: node scripts/verify-upstream.mjs [--evidence]");
}
if (git("rev-parse", "HEAD") !== revision || git("rev-parse", "--show-prefix") !== "" ||
    git("status", "--porcelain", "--untracked-files=all") !== "") {
  throw new Error("Expected a clean checkout of the pinned upstream revision at UPSTREAM_DIR");
}

const report = {
  startedAt: new Date().toISOString(), revision, node: process.version,
  platform: process.platform, architecture: process.arch, servers: [], checks: [],
};
const servers = [];
try {
  for (const [directory, network] of sites) {
    report.checks.push(check([scripts + "build_network.mjs", directory + "/" + network + ".hocon",
      "--manifest", directory + "/agent-manifest.json", "--check"]));
    report.servers.push(await serve(directory, servers));
  }
  for (const [index, [, network]] of sites.entries()) {
    const partner = report.servers[index].origin;
    const caller = report.servers[(index + 1) % sites.length].origin;
    report.checks.push(check([scripts + "check_partner.mjs", partner + "/" + network, "--origin", caller]));
  }
} finally {
  for (const { child } of servers) child.kill();
  await Promise.all(servers.map(({ closed }) => closed));
}

for (const result of report.checks) {
  console.log(result.command.join(" ") + " -> " + (result.exitCode ?? result.error ?? "interrupted"));
  if (result.exitCode !== 0) console.error(result.stderr || result.stdout);
}
if (args.includes("--evidence")) {
  const directory = resolve(root, "benchmarks/results/m0");
  await mkdir(directory, { recursive: true });
  await writeFile(resolve(directory, "upstream-checks.json"), JSON.stringify(report, null, 2) + "\n");
}
if (report.checks.some((result) => result.exitCode !== 0)) process.exitCode = 1;

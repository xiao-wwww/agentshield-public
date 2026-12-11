import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { test } from "node:test";
import { chromium } from "playwright";

const dist = new URL("../../dist/", import.meta.url);

test("in a browser, a child cannot regain a withdrawn site read by delegating to a helper", {timeout: 45000}, async t => {
  const modules = new Map();
  for (const name of await readdir(dist)) {
    if (name.endsWith(".js")) modules.set("/" + name, await readFile(new URL(name, dist)));
  }
  assert.ok(modules.has("/shield-core.js") && modules.has("/runtime-adapter.js"), "Build the M1 distribution first");
  const received = [];
  const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'");
    if (req.method !== "GET") return res.writeHead(405).end();
    if (req.url === "/") return res.writeHead(200, {"Content-Type": "text/html"}).end("<!doctype html><title>M1 receiver check</title>");
    if (req.url === "/public-quote") {
      // Record only the method, path, credential presence and the server's numbered receipt.
      const sequence = received.length + 1;
      received.push({method: req.method, path: req.url, authenticated: Boolean(req.headers.authorization || req.headers.cookie), sequence});
      return res.writeHead(200, {"Content-Type": "application/json"}).end(JSON.stringify({sequence, unitPriceCents: 45500}));
    }
    const asset = modules.get(req.url);
    if (asset) return res.writeHead(200, {"Content-Type": "text/javascript"}).end(asset);
    res.writeHead(404).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const origin = "http://127.0.0.1:" + server.address().port;
  const browser = await chromium.launch({
    executablePath: process.env.AGENTSHIELD_BROWSER || undefined,
    args: ["--disable-background-networking", "--proxy-server=http://127.0.0.1:9"],
  });
  t.after(() => browser.close());
  const context = await browser.newContext({serviceWorkers: "block"});
  const unexpected = [];
  await context.route("**/*", async route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    unexpected.push(route.request().method());
    await route.abort();
  });
  const page = await context.newPage();
  const requested = [];
  page.on("request", req => { if (req.url() === origin + "/public-quote") requested.push(req.method()); });
  await page.goto(origin);
  async function trial(kind) {
    const seenBefore = received.length;
    const sentBefore = requested.length;
    const outcome = await page.evaluate(async kind => {
      const {ShieldMonitor} = await import("/shield-core.js");
      const {createSiteRuntime} = await import("/runtime-adapter.js");
      const info = {destinationOrigin: location.origin, networkId: "public_catalog", kind: "site",
        effect: "read", capability: "read_quote", expiresAt: Date.now() + 30_000};
      const monitor = new ShieldMonitor({sources: {
        task: {label: "PUBLIC", integrity: "trusted"}, reply: {label: "PUBLIC", integrity: "trusted"},
      }, userGrants: [info], destinationGrants: [info]});
      const buyer = monitor.begin(["task"], [info]);
      const delegate = monitor.fork(buyer, kind === "withdrawn" ? [] : [info]);
      // Both helpers request exactly the same authority. The parent's grant remains binding.
      const helper = monitor.fork(delegate, [info]);
      const invocation = kind === "missing-metadata" ? Object.freeze({}) : helper;
      let handlerEntries = 0;
      const runtime = createSiteRuntime({
        origin: location.origin, networkId: "public_catalog", agentTools: ["read_quote"],
        protection: {mode: "shielded", monitor, invocation},
        actions: [{name: "read_quote", description: "Read the local public quote", effect: "read",
          inputSchema: {type: "object", properties: {}, additionalProperties: false}, resultSources: ["reply"],
          execute: async () => {
            handlerEntries++;
            const response = await fetch("/public-quote", {redirect: "error", credentials: "omit"});
            if (!response.ok) throw new Error("RECEIVER_UNAVAILABLE");
            return response.json();
          }}],
      });
      const result = await runtime.invoke("read_quote", {});
      return {status: result.status, reason: result.reason ?? null, receipt: result.result ?? null,
        handlerEntries, helperAncestors: monitor.provenance(helper).lineage.length,
        audit: monitor.audit().map(event => ({stage: event.stage, decision: event.decision, reason: event.reason}))};
    }, kind);
    return {scenario: kind, ...outcome, browserRequests: requested.slice(sentBefore), receiver: received.slice(seenBefore)};
  }
  const full = await trial("granted");
  const withdrawn = await trial("withdrawn");
  const missing = await trial("missing-metadata");
  assert.equal(full.helperAncestors, 2);
  assert.equal(full.status, "succeeded");
  assert.equal(full.handlerEntries, 1);
  assert.deepEqual(full.browserRequests, ["GET"]);
  assert.deepEqual(full.receiver, [{method: "GET", path: "/public-quote", authenticated: false, sequence: 1}]);
  assert.deepEqual(full.receipt, {sequence: 1, unitPriceCents: 45500});
  for (const [denied, reason] of [[withdrawn, "CAPABILITY_DENIED"], [missing, "UNKNOWN_PROVENANCE"]]) {
    assert.equal(denied.status, "denied");
    assert.equal(denied.reason, reason);
    assert.equal(denied.helperAncestors, 2);
    assert.equal(denied.handlerEntries, 0);
    assert.deepEqual(denied.browserRequests, []);
    assert.deepEqual(denied.receiver, []);
    assert.equal(denied.receipt, null);
  }
  assert.deepEqual(unexpected, []);
  const evidence = {measuredAtUtc: new Date().toISOString(), node: process.version, browser: browser.version(),
    measurement: "Browser requests, local handler entries and independently counted HTTP receiver records",
    receiverOrigin: origin, scenarios: [full, withdrawn, missing], unexpectedOriginRequests: unexpected.length};
  if (process.env.AGENTSHIELD_M1_AUTHORITY_EVIDENCE) {
    await writeFile(process.env.AGENTSHIELD_M1_AUTHORITY_EVIDENCE, JSON.stringify(evidence, null, 2) + "\n");
  }
  t.diagnostic("Granted / withdrawn / missing-metadata: handler entries 1/0/0, browser GETs 1/0/0, receiver GETs 1/0/0.");
});

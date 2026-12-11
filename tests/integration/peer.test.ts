import { createServer } from "node:http";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createPeerReader } from "../../packages/runtime-adapter/src/peer.js";
import type { PeerReview } from "../../packages/runtime-adapter/src/peer.js";
import { ShieldMonitor } from "../../packages/shield-core/src/index.js";
import type { Grant } from "../../packages/shield-core/src/index.js";

const name = "tidewhistle_guesthouse";
const example = new URL("../../vendor/upstream/examples/guesthouse_agentified/", import.meta.url);
const stop: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of stop.splice(0)) await close(); });

async function site(overrides: Record<string, string> = {}, redirect?: string) {
  const received: string[] = [];
  const paths = ["/agent-manifest.json", "/" + name + ".network.json", "/links.json"];
  const server = createServer(async (req, res) => {
    const path = req.url ?? "";
    received.push(path);
    if (!paths.includes(path)) { res.writeHead(404).end(); return; }
    if (redirect && path === paths[0]) { res.writeHead(302, { Location: redirect }).end(); return; }
    res.setHeader("content-type", "application/json");
    res.end(overrides[path] ?? await readFile(new URL(path.slice(1), example)));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  stop.push(() => new Promise<void>((done, fail) => {
    server.close(err => err ? fail(err) : done());
    server.closeAllConnections();
  }));
  const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const peer = { destinationOrigin: origin, networkId: name };
  return { origin, received, paths, peer, settings: { peers: [peer], callerManifest: { allowed_peers: [origin] } } };
}

describe("consented peer artifacts", () => {
  it("requires a positive decision before the first GET and displays full immutable arguments", async () => {
    const fixture = await site();
    const message = "Please return public facts. ".repeat(9);
    const confirm = async (review: PeerReview) => {
      expect(review).toEqual({ ...fixture.peer, requestText: message });
      expect(Object.isFrozen(review)).toBe(true);
      expect(fixture.received).toEqual([]);
      return true;
    };
    const read = createPeerReader({ ...fixture.settings, mode: "standard", confirm });
    const peer = await read(fixture.peer, message);
    expect(peer.network.name).toBe(name);
    expect(peer.network.findFrontMan()).toBeTruthy();
    expect(fixture.received).toEqual(fixture.paths);
  });
  it("leaves a declined origin untouched", async () => {
    const fixture = await site();
    const read = createPeerReader({ ...fixture.settings, mode: "standard", confirm: async () => false });
    await expect(read(fixture.peer, "Public read")).rejects.toThrow("CONSENT_REQUIRED");
    expect(fixture.received).toEqual([]);
  });
  it("requires the immediate caller manifest and a registered named network", async () => {
    const fixture = await site();
    const read = createPeerReader({ ...fixture.settings, callerManifest: {}, mode: "standard", confirm: async () => true });
    await expect(read(fixture.peer, "Public read")).rejects.toThrow("DESTINATION_DENIED");
    await expect(read({ ...fixture.peer, networkId: "other" }, "Public read")).rejects.toThrow("DESTINATION_DENIED");
    expect(fixture.received).toEqual([]);
  });
  it("rejects redirects without contacting the new origin", async () => {
    const second = await site();
    const first = await site({}, second.origin + "/agent-manifest.json");
    const read = createPeerReader({ ...first.settings, mode: "standard", confirm: async () => true });
    await expect(read(first.peer, "Public read")).rejects.toThrow("ARTIFACT_UNAVAILABLE");
    expect(second.received).toEqual([]);
  });
  it("only loads the approved root-published graph", async () => {
    const fixture = await site({ "/agent-manifest.json": JSON.stringify({ networks: [{ name, hocon: "different.json" }] }) });
    const read = createPeerReader({ ...fixture.settings, mode: "standard", confirm: async () => true });
    await expect(read(fixture.peer, "Public read")).rejects.toThrow("DESTINATION_DENIED");
    expect(fixture.received).toEqual(["/agent-manifest.json"]);
  });
  it("uses the official graph validator", async () => {
    const fixture = await site({ ["/" + name + ".network.json"]: JSON.stringify({ tools: [] }) });
    const read = createPeerReader({ ...fixture.settings, mode: "standard", confirm: async () => true });
    await expect(read(fixture.peer, "Public read")).rejects.toThrow("INVALID_NETWORK");
  });
  it("checks the SDK at the actual HTTP boundary after consent", async () => {
    const fixture = await site();
    const grant: Grant = { ...fixture.peer, kind: "peer", capability: "invoke", effect: "read", variableArgs: ["requestText", "path"], expiresAt: Date.now() + 60_000 };
    const monitor = new ShieldMonitor({ sources: { task: { label: "PUBLIC" } }, userGrants: [grant], destinationGrants: [grant] });
    const scope = monitor.begin(["task"]);
    const read = createPeerReader({ ...fixture.settings, mode: "shielded", monitor, artifactSources: ["task"], confirm: async () => true });
    await expect(read(fixture.peer, "Public read", scope)).rejects.toThrow(/CAPABILITY_DENIED|DESTINATION_DENIED/);
    expect(fixture.received).toEqual([]);
  });
  it("accepts a public invocation with both the peer and artifact grants", async () => {
    const fixture = await site();
    const grant: Grant = { ...fixture.peer, kind: "peer", capability: "invoke", effect: "read", variableArgs: ["requestText", "path"], expiresAt: Date.now() + 60_000 };
    const grants: Grant[] = [grant, { ...grant, kind: "fetch", capability: "artifact" }];
    const monitor = new ShieldMonitor({ sources: { task: { label: "PUBLIC", integrity: "trusted" } }, userGrants: grants, destinationGrants: grants });
    const read = createPeerReader({ ...fixture.settings, mode: "shielded", monitor, artifactSources: ["task"], confirm: async () => true });
    const scope=monitor.begin(["task"]);
    const result = await read(fixture.peer, "Public read", scope);
    expect(monitor.provenance(scope)?.integrity).toBe('untrusted');
    expect(result.network.name).toBe(name);
    expect(fixture.received).toEqual(fixture.paths);
  });
  it("fails closed on missing, empty or unregistered artifactSources before consent or HTTP contact", async () => {
    const fixture = await site();
    const grant: Grant = { ...fixture.peer, kind: "peer", capability: "invoke", effect: "read", variableArgs: ["requestText", "path"], expiresAt: Date.now() + 60_000 };
    const grants: Grant[] = [grant, { ...grant, kind: "fetch", capability: "artifact" }];
    const monitor = new ShieldMonitor({ sources: { task: { label: "PUBLIC", integrity: "trusted" } }, userGrants: grants, destinationGrants: grants });
    let confirmations = 0;
    const confirm = async () => { confirmations++; return true; };
    expect(() => createPeerReader({ ...fixture.settings, mode: "shielded", monitor, artifactSources: [], confirm })).toThrow("UNKNOWN_PROVENANCE");
    expect(() => createPeerReader({ ...fixture.settings, mode: "shielded", monitor, artifactSources: ["  "], confirm })).toThrow("UNKNOWN_PROVENANCE");
    expect(() => createPeerReader({ ...fixture.settings, mode: "shielded", monitor, confirm } as unknown as Parameters<typeof createPeerReader>[0])).toThrow("UNKNOWN_PROVENANCE");
    const unregistered = createPeerReader({ ...fixture.settings, mode: "shielded", monitor, artifactSources: ["unregistered"], confirm });
    const scope = monitor.begin(["task"]);
    await expect(unregistered(fixture.peer, "Public read", scope)).rejects.toThrow("UNKNOWN_PROVENANCE");
    expect(confirmations).toBe(0);
    expect(fixture.received).toEqual([]);
  });
});

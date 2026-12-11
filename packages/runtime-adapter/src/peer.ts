import { z } from "zod";
import { issuePeerPermit } from "./peer-permit.js";
import { manifestAllowsPeer } from "../../../vendor/upstream/skills/agentify-website/runtime/engine.js";
import { AgentNetwork, validateNetwork } from "../../../vendor/upstream/skills/agentify-website/runtime/kernel.js";
import { canonicalOrigin } from "@agentshield/shield-core";
import type { Destination, Invocation, Proposal, ShieldMonitor } from "@agentshield/shield-core";

type Mode =
  | { mode: "standard" }
  | { mode: "shielded"; monitor: ShieldMonitor; artifactSources: readonly string[] };

export interface PeerReview extends Destination {
  readonly requestText: string;
}

export interface PeerReaderSettings {
  readonly artifactSources?: readonly string[];
  readonly expectedDigests?: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly peers: readonly Destination[];
  readonly callerManifest: Readonly<Record<string, unknown>>;
  readonly confirm: (request: PeerReview) => Promise<boolean>;
  readonly signal?: AbortSignal;
  readonly onArtifact?: (peer: Destination, path: string) => void;
}

const manifestSchema = z.object({
  networks: z.array(z.object({ name: z.string(), hocon: z.string() })).max(128),
  coded_tools: z.object({ bundle: z.unknown().optional() }).nullish(),
  actions: z.object({version: z.number().optional(), bridge: z.string().optional(), agentTools: z.array(z.string().max(80)).max(100).optional()}).optional(),
});
const object = z.record(z.string(), z.unknown());
const linksSchema = z.object({ networks: z.record(z.string(), object) });
const maxBytes = 512 * 1024;

function peerKey(peer: Destination) {
  let origin: string;
  try { origin = canonicalOrigin(peer.destinationOrigin); } catch { throw new Error("DESTINATION_DENIED"); }
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,79}$/.test(peer.networkId)) {
    throw new Error("DESTINATION_DENIED");
  }
  return origin + "/" + peer.networkId;
}

async function readBoundedBytes(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    method: "GET", credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
    mode: "cors", cache: "no-store", signal,
  });
  if (!response.ok || response.url !== url || !response.body) throw new Error("ARTIFACT_UNAVAILABLE");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > maxBytes) {
        await reader.cancel();
        throw new Error("ARTIFACT_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

function decodeArtifact(bytes: Uint8Array): unknown {
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes), (key, value: unknown) => {
    if (["__proto__", "prototype", "constructor"].includes(key)) throw new Error("INVALID_ARTIFACT");
    return value;
  });
}

export async function readBoundedJson(url: string, signal: AbortSignal): Promise<unknown> {
  return decodeArtifact(await readBoundedBytes(url, signal));
}

/** Trusted host entry for the root-published JSON profile. Returns data to the host for local execution. */
export function createPeerReader(settings: PeerReaderSettings & Mode) {
  const permitted = new Map(settings.peers.map(peer => [peerKey(peer), Object.freeze({ ...peer,destinationOrigin:canonicalOrigin(peer.destinationOrigin) })]));
  const callerManifest = structuredClone(settings.callerManifest);
  const confirm = settings.confirm;
  const signal = settings.signal;
  const pins = settings.expectedDigests && structuredClone(settings.expectedDigests);
  const artifactSources = Object.freeze([...(settings.artifactSources ?? [])]);
  const onArtifact = settings.onArtifact;
  const monitor = settings.mode === "shielded" ? settings.monitor : null;
  if (settings.mode !== "standard" && !monitor) throw new Error("MISSING_POLICY");
  if (monitor && (!artifactSources.length || artifactSources.some(id => typeof id !== "string" || !id.trim()))) {
    throw new Error("UNKNOWN_PROVENANCE");
  }

  return async (target: Destination, requestText: string, scope?: Invocation) => {
    const peer = permitted.get(peerKey(target));
    if (!peer || !manifestAllowsPeer(peer.destinationOrigin, callerManifest)) throw new Error("DESTINATION_DENIED");
    if (typeof requestText !== "string" || !requestText.length || requestText.length > 8192) throw new Error("INVALID_REQUEST");
    const request = Object.freeze({ ...peer, requestText });
    const proposed: Proposal = { ...peer, kind: "peer", capability: "invoke", effect: "read", args: { requestText } };
    function checkRequest() {
      signal?.throwIfAborted();
      if (monitor) {
        if (!scope) throw new Error("UNKNOWN_PROVENANCE");
        if (monitor.provenance(monitor.begin(artifactSources))?.label === "UNKNOWN") throw new Error("UNKNOWN_PROVENANCE");
        const result = monitor.preflight(scope, proposed);
        if (result.decision !== "ALLOW") throw new Error(result.reason);
      }
    }
    checkRequest();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const denied = new Promise<false>(resolve => { timeout = setTimeout(() => resolve(false), 60_000); });
      const answer = await Promise.race([confirm(request), denied]);
      if (answer !== true) throw new Error("CONSENT_REQUIRED");
    } catch { throw new Error("CONSENT_REQUIRED"); }
    finally { clearTimeout(timeout); }

    const deadline = signal ? AbortSignal.any([signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000);
    const artifact = async (path: string) => {
      checkRequest();
      const url = peer.destinationOrigin + path;
      if (monitor) {
        if (!scope) throw new Error("UNKNOWN_PROVENANCE");
        const expected = pins?.[peerKey(peer)]?.[path];
        if (pins && !expected?.match(/^[a-f0-9]{64}$/)) throw new Error('INTEGRITY_MISMATCH');
        const result = monitor.guardDispatch(scope,
          { ...peer, kind: "fetch", capability: "artifact", effect: "read", args: { path } },
          prepared => {
            monitor.observeExternal(scope, artifactSources);
            return readBoundedBytes(prepared.destinationOrigin + String(prepared.args.path), deadline);
          });
        if (result.decision !== "ALLOW") throw new Error(result.reason);
        let bytes;
        try { bytes = await result.value; } catch { throw new Error('ARTIFACT_UNAVAILABLE'); }
        onArtifact?.(peer, path);
        if (expected) {
          const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
          const actual = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
          if (actual !== expected) throw new Error('INTEGRITY_MISMATCH');
        }
        try { return decodeArtifact(bytes); } catch { throw new Error('ARTIFACT_UNAVAILABLE'); }
      }
      try { const value = await readBoundedJson(url, deadline); onArtifact?.(peer, path); return value; } catch { throw new Error("ARTIFACT_UNAVAILABLE"); }
    };
    const manifest = manifestSchema.safeParse(await artifact("/agent-manifest.json"));
    if (!manifest.success || manifest.data.coded_tools?.bundle) throw new Error("UNSUPPORTED_MANIFEST");
    const entries = manifest.data.networks.filter(entry => entry.name === peer.networkId);
    const path = "/" + peer.networkId + ".network.json";
    if (entries.length !== 1 || ![path, "." + path, path.slice(1)].includes(entries[0]!.hocon)) {
      throw new Error("DESTINATION_DENIED");
    }
    const config = object.safeParse(await artifact(path));
    const links = linksSchema.safeParse(await artifact("/links.json"));
    if (!config.success || !links.success) throw new Error("INVALID_ARTIFACT");
    const declaredLinks = object.safeParse(config.data.links ?? {});
    if (!declaredLinks.success) throw new Error("INVALID_ARTIFACT");
    checkRequest();
    try {
      const network = new AgentNetwork({ ...config.data, links: {
        ...declaredLinks.data, ...links.data.networks[peer.networkId],
      } }, peer.networkId);
      if (validateNetwork(network).errors?.length || !network.findFrontMan()) throw new Error();
      const permit = issuePeerPermit(peer.destinationOrigin, peer.networkId, requestText, network.config,
        monitor ? scope : undefined, manifest.data.actions?.version === 1 &&
          manifest.data.actions.bridge === './bridge/action-bridge.html' ? manifest.data.actions.agentTools ?? [] : []);
      return { network, review: request, permit };
    } catch { throw new Error("INVALID_NETWORK"); }
  };
}

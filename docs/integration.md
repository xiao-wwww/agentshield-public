# Integrating AgentShield

Initialize the pinned runtime and install the workspace dependencies. Use Node 22.24.0 and pnpm 11.25.0. The two TypeScript packages resolve within this workspace. The adapter imports the pinned official runtime from the submodule. Keep the three components together when reproducing this example.

```sh
git submodule update --init vendor/upstream
pnpm install --frozen-lockfile
pnpm exec vitest run tests/integration/sdk-example.test.ts
```

## One public site read

The complete example installs a trusted handler that returns a public quantity. Its grant names the exact origin, network, capability, effect and expiry. The monitor registers the public form as its source. It creates a parent invocation and forks a child with only the read grant. The adapter invokes the handler through the official website dispatcher. The integration test verifies both the returned value and the handler's entry count after an undeclared write request. [Example implementation](../packages/runtime-adapter/examples/public-read.ts) · [Executable integration test](../tests/integration/sdk-example.test.ts)

```ts
import { createPublicReader } from '@agentshield/runtime-adapter/public-read';

const site = createPublicReader('https://buyer.example', () => 100);
const receipt = await site.invoke('read_quantity', {});
if (receipt.status === 'succeeded') {
  // Use the trusted handler's public result in the caller's scope.
  console.log(receipt.result);
}
```

Move the declaration and handler into a trusted site module for your application. Bind the actual origin, declared network, valid native schema and the IDs of **all** possible result sources. Source classifications come from host registration. An unknown source is denied at an external sink. A write needs exact-argument review and a single-use approval. If dispatch returns an unknown effect, reconcile the receiver before attempting another write.

## Browser agents and suppliers

Use `createAgentRunner` with the restricted graph and a trusted invocation. Bind the native dispatcher's supported partners and site actions. In Shielded mode, derive child authority with `monitor.fork` at each delegation. Retain the monitor across internal calls, tool results and subsequent model turns. For an independent public task, start from canonical typed public inputs with `beginPublic`. The production procurement integration shows source registration, sink grants, fresh public routing, actual dispatch checks and receiver observation. [Adapter contract](../packages/runtime-adapter/README.md) · [Working procurement integration](../apps/procurement/src/run.ts)

For the published suppliers the host supplies a trusted digest table to `createPeerReader`. Build the table from reviewed publication bytes. An intentional publisher update requires reviewing those bytes, rebuilding the buyer and obtaining a fresh user consent. The browser uses secure-context Web Crypto and credentialless iframes. The candidate exercised the challenge in Edge, Firefox and Playwright WebKit. Firefox and WebKit used the restricted-procurement fallback. The buyer offers an interactive local challenge, playback and benchmarks when the required isolation features are unavailable. Earlier public acceptance used Edge over HTTPS. A desktop mobile viewport does not verify physical mobile devices or shipping Safari. [Browser results](../benchmarks/results/v1.0.1/challenge-browsers.json) · [Public HTTPS acceptance](m4-verification.md)

## Errors and telemetry

Check the typed receipt and observe the receiver independently. A successful dispatch, a user decline, a denied preflight and an unknown post-dispatch result have different meanings. Export the redacted trace through the buyer UI. The export includes event IDs, reason codes, labels, destination identifiers and policy versions when available. Keep form values, raw prompts, tool results, credentials and authorization headers outside telemetry. [Threat model](threat-model.md) · [Architecture](architecture.md)

## Compiled imports and grant migration

Run `pnpm build` before importing the compiled example above. Workspace consumers can import `@agentshield/shield-core/built` and `@agentshield/runtime-adapter/built` under Node ESM. Both exports include declarations. Run `node scripts/verify-sdk.mjs` to compile and execute a [strict NodeNext consumer](../apps/procurement/examples/compiled-sdk.mts). It binds a compiled monitor to a separately imported site adapter, checks the receiver count and exercises the public-read example. Source entry points remain available to TypeScript bundlers. The general-purpose site adapter takes host-supplied actions. The higher-level graph runner has a restricted procurement transport/catalog profile. Arbitrary remote models and catalogs are outside its supported surface.

Replace implicit argument wildcards with named `variableArgs` fields. Constraints must match the complete canonical value, including nested keys. An omitted argument policy admits only empty arguments. When binding a peer reader, supply trusted registry IDs in `artifactSources`. An omitted declaration marks the result unknown, and any external input has untrusted integrity. [Dispatch semantics](threat-model.md)

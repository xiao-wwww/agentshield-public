# Runtime adapter

This package calls the unchanged reference code pinned at `vendor/upstream`. Both modes use the same graph validator, native agent execution loop and site action registry. The application supplies the host-owned source classifications, destination policies, scoped handlers and trusted consent UI.

## Supported entry points

| Entry point | Execution and checks |
| --- | --- |
| `createSiteRuntime(...).invoke(name, args)` | Calls the pinned `dispatchToolCall` website branch and `ActionRegistry.prepare/execute`. The host binds one invocation's site origin, network, permitted action names, definitions and result classifications. Both modes validate inputs and require positive exact-argument review for each write or irreversible action. Shield checks the actual operation immediately before entering the registered handler. Indeterminate handler failures return an unknown outcome. |
| `createPeerReader(...)(target, requestText, invocation)` | Reviews the exact configured origin, network and request. The reader fetches the peer's manifest, canonical network JSON and links using bounded, credential-free requests with redirects refused, then compiles the graph using the upstream validator. It returns a one-use permit tied to the loaded graph, request, destination and invocation. |
| `createAgentRunner(...).invoke(requestText)` | Uses the upstream runner hook to bind authority for each agent invocation before calling the reference manual loop. The host supplies the scopes for all agents. Shield forks each scope and joins returned provenance, including tool results and provider responses. The runner dispatches internal agents and host-approved local read actions. A peer root requires the permit from the approved reader. |

The runner supports a bounded OpenAI-compatible, non-streaming **loopback fixture** at `/v1/chat/completions`. It fixes the model and endpoint in trusted configuration and performs a fresh check before each model request. The M1 adapter accepts declarative internal-agent graphs. It rejects MCP, REST, coded tools, third-party tools embedded in a graph and CRUSE graphs. Remote front agents have no access to host site actions. A host can compose an approved peer through the explicit reader and runner.

Keep monitor instances, invocation handles, handler registration, grant assignment, setting the runtime mode and optional write review inside trusted host code. Bind source IDs for all inputs represented in the request. The `networkSources` and `modelSources` must include the integrity and confidentiality classifications of the graph instructions and provider output. An empty or unregistered source produces unknown provenance in Shield.

## Evidence and remaining boundaries

The integration tests invoke real registered handlers, exercise a native coordinator and child agent with a read tool, and issue HTTP requests to instrumented local peer and model fixture servers. Tests also cover refused and expired authorization, failed handlers, source propagation, exact argument review and single-use peer consent. The source of a pre-dispatch refusal is the returned result or the monitor's preflight event. The audit's dispatch events record calls to guarded sinks.

At the M1 checkpoint the adapter covered fixture inference and a restricted graph. Later sections describe the M2 bridge and M3 gateway extensions. Arbitrary cross-agent graphs and public deployment remain outside the verified surface. The M0 example uses the unmodified full upstream runtime for protocol evidence. Applications claiming covered Shield behavior must enter through the restricted adapter. No runtime patches or modifications to generated files are required.

## M2 procurement integration

An optional trusted partners binding accepts named, exact remote graph references for the local role. The native dispatcher owns tool selection, per-peer limits, consent and session invocation. The application verifies the fixed public task, grounds it in the local form, narrows each supplier scope and uses the consented reader. The peer role may expose one reviewed get_quote action through the published bridge profile. Each actual execute message gets a second dispatch check after catalog discovery. The peer cannot attach a handler or add a write grant. See the [working host integration](../../apps/procurement/src/run.ts) and [read-only browser bridge](../../apps/procurement/src/bridge.ts).

## M3 local model and artifact checks

The procurement runner now accepts a second, restricted model binding for the buyer's same-origin gateway. Its model and underlying provider origin are fixed by the host. Shield needs grants for both sinks. The gateway implements the corresponding transport boundary on the server. A recorded usage event confirms a bounded provider response; external model efficacy is a separate measurement. [Live sink regression](../../tests/integration/live-sink.test.ts) · [Operator limits](../../docs/local-inference.md)

For the three reviewed suppliers, the buyer passes `expectedDigests` to the Shielded peer reader. Validate exact destination and native consent before the artifact requests, verify raw SHA-256 before parsing and stop on a changed document. Other embedders must provide their own reviewed artifact registry to opt into that continuity guarantee. Start with the [runnable public-read example](examples/public-read.ts) and [integration guide](../../docs/integration.md).

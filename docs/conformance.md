# Protocol conformance and runtime integration

All paths below are relative to [the pinned runtime](https://github.com/cognizant-ai-labs/agentic-web/tree/7d99d6361743812963d071c65705a151e1e09293/skills/agentify-website/runtime). Line numbers refer to the unchanged implementation snapshot. These findings come from static inspection. Browser evidence and coverage of individual fixes must be recorded separately.

| Boundary | Actual source entry points | Integration requirement |
| --- | --- | --- |
| Host and network compilation | engine.js Engine.loadTop (175), _compile (218), _loadPublishedLinks (270), kernel.js validateNetwork (218) | Keep the upstream parser and validator. Check artifact destinations and redirects before fetching. [Compilation and validation](https://github.com/cognizant-ai-labs/agentic-web/blob/7d99d6361743812963d071c65705a151e1e09293/skills/agentify-website/runtime/engine.js#L175-L252) |
| Tool discovery and model proposals | runner.js buildToolTable (173), executeToolCalls (311), dispatchToolCall (361) | Guard discovery as well as actual dispatch. The catalog is scoped to network and manifest agentTools. Within a network the same catalog is offered to each agent. |
| Internal delegation and model context | runner.js runAgent (518), runAgentManual (571), engine.js _makeCtx (369) | Bind policy metadata to each invocation, including concurrent siblings, model history and returned results. |
| Remote delegation | runner.js dispatchToolCall, engine.js requestConsent (148), resolveRemote (433), Session.invoke (611) | Validate exact origin and network before fetching. Preserve per-hop allowed_peers, exact entry lookup, cycle, depth, count and private-field filters. Session.invoke starts local execution in the caller's browser. [Dispatch](https://github.com/cognizant-ai-labs/agentic-web/blob/7d99d6361743812963d071c65705a151e1e09293/skills/agentify-website/runtime/runner.js#L445-L506) · [Local peer session](https://github.com/cognizant-ai-labs/agentic-web/blob/7d99d6361743812963d071c65705a151e1e09293/skills/agentify-website/runtime/engine.js#L611-L645) |
| MCP | runner.js buildToolTable and dispatchToolCall, engine.js resolveMcp (475), mcp.js McpClient methods ensureInit (70), listTools (83), callTool (89) and HTTP at 38 | Gate every permitted endpoint and operation. Discovery performs I/O before ordinary tool dispatch. |
| Site actions and cross-origin bridge | actions.js ActionRegistry.execute (133), engine.js submitActions (499), action-transport.js ActionBridgeClient.request (124), registerRemoteActions (142), serveActionBridge (183) | Cover model tool calls, user-submitted presentation actions, bridge catalog lookup and messages. Validate destination and reviewed arguments before any write. [Action execution](https://github.com/cognizant-ai-labs/agentic-web/blob/7d99d6361743812963d071c65705a151e1e09293/skills/agentify-website/runtime/actions.js#L133-L158) · [Bridge transport](https://github.com/cognizant-ai-labs/agentic-web/blob/7d99d6361743812963d071c65705a151e1e09293/skills/agentify-website/runtime/action-transport.js#L124-L175) |
| Inference | engine.js selectTopRouter (65), selectPeerRouter (104), llm.js LlmClient.chat (69) and fetch (127). Optional langchain-runner.mjs constructs ChatOpenAI (60) | Keep the caller's selected router and prevent private-budget or credential forwarding. Instrument each enabled runner. |
| Optional executables, REST and dynamic links | runner.js dispatchToolCall for coded, toolbox and link entries, dispatchRest (644), engine.js resolveLink (332) | Prevent unsupported routes from becoming reachable. Use verified artifact destinations, fail closed on redirects and disallow executable peer bundles. |
| Traces and storage | trace.js TraceBus.start (26) and export (61), engine.js Session.invoke (611), byok.js profile and setup storage | Raw runtime events include payload previews. Derive safe metadata at the source. Upstream BYOK persistence includes browser storage and a loopback-cookie mode. Only use ephemeral credentials where implemented and tested. |

## Common-base acceptance work

The official skill documents automatic write actions, network-wide website-tool exposure, a truncated peer request preview, host-only remembered consent and pending requests without a complete timeout. Source inspection confirms the local write branch in runner.js, the consent UI in ui.js (962–975), and the approval cache in engine.js. [Official limitations](https://github.com/cognizant-ai-labs/agentic-web/blob/7d99d6361743812963d071c65705a151e1e09293/skills/agentify-website/SKILL.md#L209-L229)

1. Require a positive user decision before third-party contact. Display the canonical origin, named network, purpose and exact arguments. Bind remembered decisions to the intended scope. Handle missing handlers and rejected or expired decisions explicitly.
2. Review every local write and irreversible action with its destination and exact arguments. Bind effects to the approved proposal once and treat ambiguous post-write outcomes as unknown.
3. Bound pending artifact, model, bridge and action I/O. Recheck stops and deadlines before additional dispatch. Enforce an authorized destination at every physical request. Constrain dynamic links, redirects and optional paths before use.
4. Preserve runtime-native validation, logical private-field filtering, routing, caller-owned resource limits and peer/action scoping across both modes. Limit trace fields before export. Test enabled capabilities at their actual receiving scope. Record observed behavior separately from these remediation requirements.

The read-only procurement path can exercise a restricted surface while conformance work proceeds. Unverified write, MCP, bridge, inference, trace and redirect paths remain release gates where enabled. [Published profile](https://github.com/cognizant-ai-labs/agentic-web/blob/7d99d6361743812963d071c65705a151e1e09293/docs/worldwide_agentic_web_mvp_spec.md)

The baseline profile and implementation profile have the same operational requirements for the checks above. The two version identifiers, the exact file comparison and the upstream toolchain attribution are recorded in [Upstream provenance](upstream-provenance.md).

## M1 restricted adapter

Both modes share exact origin/network/request consent, one-shot peer execution and immutable argument review for write actions. The adapter calls the pinned reference graph validator, agent loop and site action dispatcher. Shield checks are made on the actual registered handler, peer invocation and enabled HTTP sink. The supported routes, disabled paths and test coverage are documented in the [adapter contract](../packages/runtime-adapter/README.md). These results apply to the adapter's entry points. The M0 upstream example runs the original upstream code.

## M2 four-site profile

The buyer and three suppliers use the official builder's resolved networks, discovery manifests and bridge assets. All four pass the pinned partner checker from another configured loopback origin. The buyer's empty bridge may be framed by the configured supplier origins. The buyer page itself retains its own framing restriction.

Both modes use the native remote tool table, requestConsent, resolveRemote, manual runner and supplier-owned serveActionBridge. The common host binding matches origin, network, exact task, graph and invocation to the single-use consent permit. M2 enables the reviewed get_quote bridge for these suppliers. Its caller uses an ephemeral credentialless frame and refuses unsupported environments. Shield adds grants at peer entry, inference, artifact fetch, catalog read and bridge dispatch, with a fresh check before the execute message. Remote coded tools, arbitrary destinations, unreviewed actions and CRUSE remain unavailable. [Browser and partner evidence](m2-verification.md)

## M4 public surfaces

The buyer and three supplier HTTPS origins serve the reviewed networks and native runtime. The official partner checker accepted all three supplier endpoints from the buyer origin. Clean browsers observed actual provider responses, consented supplier calls and local comparisons. Public metadata, gateway control changes and observed browser compatibility are recorded separately from M2/M3 controlled experiments. [M4 verification](m4-verification.md)

## M3 verified surfaces

The product still uses the pinned manual runner and website dispatcher. Each interactive challenge executes the M2 case harness in both modes with an identical proposal. Native declines and accepted controls are visible. Shield's information-flow and attenuated-grant decisions additionally guard receiver entry. The browser observes network traffic independently and captures the console against the served production build.

The browser remains responsible for orchestration in Live. It submits only model completions through the buyer gateway. Standard and Shield use the same model, registered tools, consent, scoped site actions and prompt profile. Shield additionally checks both the browser-facing and downstream inference sinks. A controlled HTTP double verified the browser-to-gateway-to-provider transport and exercised all four scenario/mode combinations. The [DeepSeek acceptance](deepseek-evaluation.md) records live inference through the production browser. Public judge access remains a deployment gate.

The build-time digest pin is an original Shield control. A changed publisher graph terminates the guarded read before peer entry. Native consent, schema validation, write review and tool scoping remain present in the Standard control. [M3 evidence and limits](m3-verification.md) · [SDK example](integration.md)

## M5 release review

On December 11, 2026 the upstream head was `a83e23aa299fb863167b6d11838ca3903fbd4a96`. Compared with the implementation pin, the only changed file was `docs/agentic_websites.md`. The normative profile, generator and runtime are unchanged. M5 repeated the three official public partner checks, verified 24 public protocol file digests and completed both scripted browser procurements. Current Chrome or Edge is recommended on the English homepage and in the entry. The official rules and owner-controlled video and submission steps are in the [release checklist](../submission/release-checklist.md). [Upstream comparison](https://github.com/cognizant-ai-labs/agentic-web/compare/7d99d6361743812963d071c65705a151e1e09293...a83e23aa299fb863167b6d11838ca3903fbd4a96) · [Public observations](../benchmarks/results/m5/public-scripted.json)

## Candidate interoperability

The v1.0.1 candidate checks the buyer and all three suppliers with the pinned official Partner Checker. A supplier embeds the buyer bridge and reads its empty catalog through the native message channel. An independent browser origin reads the four public manifests. Procurement and the model transport retain their own authorization checks. The native cycle, call and step limits and downstream public-data filtering have separate contract tests. [Four-origin receipts](../benchmarks/results/v1.0.1/https-browser.json) · [Native controls](../tests/hardening/contracts.test.mjs)

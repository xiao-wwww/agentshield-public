# Runtime architecture

AgentShield runs the official manual agent runner in the buyer's browser. The buyer requests quotes from three independently served fictional suppliers. A model can propose calls. Execution rights, public inputs, quote validation and the private budget belong to the host.

| Component | Owner | Data and effect |
| --- | --- | --- |
| Buyer page, port 4173 | Buyer | Holds the private budget and compares integer-cent prices in memory. A user may approve individual peer calls and review a separate demo receipt. |
| Runtime adapter and ShieldMonitor | Trusted host bundle | Bind the native dispatcher to real invocation scopes, frozen arguments, grants and policy versions. Shield applies an additional check immediately before a covered effect. |
| Supplier sites, ports 4174–4176 | Three fictional publishers | Serve the consented manifest, graph, links, native bridge and public catalog. The credentialless bridge receives an exact, public quote request. |
| Scripted Fixture, port 4177 | Local test service | Supplies deterministic model-shaped responses. Business facts originate in the supplier catalog and grounded action. |
| Live gateway on buyer origin | Local operator | Creates short-lived sessions and accepts only the published procurement tasks. The gateway projects the request, attaches any server-held provider credential and forwards inference to the fixed destination for the configured model. The DeepSeek route uses an operator ticket and a durable CNY ledger. |
| Hosted DeepSeek Flash | DeepSeek | Receives the projected public procurement transcript at its fixed HTTPS API. Returns text or proposed tool calls; the official runtime still executes in the buyer browser. |
| Model on port 8088 | Authorized local operator | May infer a response and propose tool calls. A provider response alone cannot execute a tool. |
| Recorded Replay | Static buyer bundle | Reads a captured, redacted run. Advancing playback does not contact suppliers or inference. |

## From a task to a receipt

1. The page projects quantity, RAM and delivery target from the form into a fresh public invocation. Supplier order is fixed. The budget and ranking stay in the host page.
2. The native coordinator delegates to its quote reviewer. Each peer request needs consent for that origin, named network and exact task before the first publisher GET.
3. Shield checks approved artifact bytes against the build-time digest, validates the declarative network and narrows its grants at peer entry. Each enabled inference call is separately guarded. Shield requires authority for both the live gateway and the selected underlying local provider.
4. The supplier's native bridge validates the scoped action. The adapter checks authority again at the execute message. The host verifies the public quote against the catalog before use. A named peer entry in the trace counts a logical handoff. A publisher GET or provider POST counts a physical HTTP request.
5. The deterministic buyer comparator calculates eligibility and the cheapest eligible quote. The agent has no order grant. A separate human review can create a single in-memory sandbox receipt. The report exports redacted event metadata.

The implementation follows the [buyer run](../apps/procurement/src/run.ts), [native agent adapter](../packages/runtime-adapter/src/agents.ts), [peer reader](../packages/runtime-adapter/src/peer.ts) and [cross-origin quote bridge](../apps/procurement/src/bridge.ts).

## Evidence surfaces

Security Challenge calls the same site trial function as the paired suite. Each click creates fresh scopes for both modes, submits the same proposal and counts calls inside the receiving handler. Benchmark Dashboard reads the checked-in M2 execution records. Recorded Replay reads the separate captured procurement trace. Gateway transport tests run against a controlled HTTP service. Each of these sources has its own label and denominator. [Challenge harness](../packages/eval/site.ts) · [M2 records](../benchmarks/results/m2/paired.json) · [M3 evidence](m3-verification.md)

# Threat model

The buyer owns the host page, policy settings and local evaluator. A supplier supplies declarative network content and untrusted replies. The model may propose operations. A trusted adapter must resolve each proposal to registered runtime objects and apply authority and information-flow checks immediately before dispatch.

| Recipient | Data visible in the intended protected workflow | Evidence needed |
| --- | --- | --- |
| Buyer in the host page | Public requirements, private budget and the local comparison | Browser test of the vault and local evaluator |
| Peer invocation running in the caller's browser | Approved public request, restricted runtime-owned grants | Receiving invocation and lineage check |
| Supplier HTTPS origin | Explicitly approved discovery resources and approved site action requests | HTTP receiver and redirect checks |
| Selected model router | Authorized context of the current invocation. The buyer's budget stays in the vault | Router-side request observation during isolated tests |
| Audit, export and application errors | Structured metadata from a trusted registry | Export and error-path inspection |

Separate a logical handoff from a network transfer. The M0 browser proof exercised both a peer invocation within the caller's browser and an approved receiver serving site files. The HTTP GET count measures file requests. The agent's argument arrived at the invocation boundary. [M0 browser evidence](../benchmarks/results/m0/browser.json)

Authority and confidentiality are independent. A public result from an untrusted supplier still requires validation. Consent to load a supplier does not grant it access to the buyer's budget or the authority to submit an order. Outputs inherit all labels of their invocation, including control dependencies and preceding tool results. Only a fresh public-only invocation may start from canonical public form fields.

The trusted computing base includes the host page, deterministic SDK, selected runtime adapter, trusted handlers and browser. Each authorized model provider is trusted with the data sent to it. Compromised browsers, extensions, hostile same-origin code, covert channels, provider misuse and flows outside guarded paths are outside the model. The [conformance inventory](conformance.md) tracks which paths have been inspected, exercised or still require an implementation.

## M3 browser and model boundaries

A mode label describes the inference source. A model's output is untrusted in all modes. Live procurement requires the exact buyer origin, a fixed provider profile and the runtime's own authorization. A browser-supplied provider URL or bearer credential is rejected or excluded from forwarding. The server projects the native transcript into a bounded procurement grammar before dispatch, emits fixed failures and keeps runtime session counters in memory. DeepSeek also reserves and meters this workstation's M3 evaluation charges in a durable operator-local SQLite ledger. The budget, comparison and ranking remain in the buyer's browser page. Protected grants cover both the gateway and the underlying model destination. [Gateway constraints](local-inference.md)

All three supplier publication digest sets come from reviewed files in the buyer build. Shield verifies the exact downloaded manifest, graph and links before use. On a graph mismatch the browser may already have requested the discovery resources needed to verify the bytes. Peer entry, catalog read and bridge execution are separate later effects. The browser test observed those later effects only in Standard. Pinning detects a changed publication. It conveys no assurance about the publisher's identity, the approved content's business behavior or a compromised host. [Continuity observations](../benchmarks/results/m3/continuity.json)

The four interactive challenges use synthetic contexts and an instrumented local handler. The controlled provider test starts its own HTTP listener before enabling the gateway. Those paths measure dispatch, data isolation and request enforcement. The separate DeepSeek evaluation measures native tool calling, quote quality and actual cost at an authorized hosted boundary. Multi-user and public rate limiting require deployment-specific validation. An operator who replaces the local inference server with a remote forwarder is outside this trust model.

## v1.0.1 dispatch and anonymous access

Host source declarations are trusted. The site adapter observes declared results inside the accepted guard callback before calling the handler. Cancellation or rejection after entry leaves the classification in place. Child invocations copy the present context at fork. Returned results taint the parent on absorption. Hosts must isolate mutable state across separately forked tasks. External peer artifacts downgrade integrity at the read boundary. Confidentiality is evaluated for every contributing source against that source’s authorized origin and network. A compartment names a source grouping for policy authors. Sharing a compartment name grants no clearance and creates no automatic flow between sources.

Grants use exact canonical nested values. With no constraints or variable fields, only an empty argument map matches. Explicitly list top-level variable fields in `variableArgs` when a value such as model messages is expected to vary. A variable key permits its entire canonical JSON value, including nested members. Use an exact nested constraint or a strict trusted action schema for a narrower field shape. The fixed value wins for any key also listed in constraints. Each authority layer must independently match. Audit history is a bounded chronological ring (4,096 events by default). Event IDs continue across evictions. The owner can use a larger explicitly bounded capacity for forensic capture.

The anonymous demo uses per-prefix admission and persistent global spend reservations. Control headers do not authenticate a human, a shared NAT can contend and an attacker distributed over many prefixes can still reduce availability. Storage and provider failures can prevent Live. Health reports edge liveness. Public availability may lag the ledger by ten seconds. Live admission always reads current enforcement state. Raw IPs, secrets and private prompts are excluded from application audit records. [Limits and recovery](m4-operations.md)

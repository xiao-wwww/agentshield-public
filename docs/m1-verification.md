# M1 invariant verification

The original `m1` tag identifies `475d51eabd666a0be2be91f8aa9513662dec2e5b`. Its 78 Vitest cases cover the SDK and the restricted runtime adapter. This follow-up adds two SDK error-handling cases, one concurrent lineage case and two browser tests with controlled receivers. The follow-up Vitest run passed 81 cases on Node 22.24.0. The browser tests run separately against built modules. Original 78-case record (private development record) · [Follow-up 81-case record](../benchmarks/results/m1/test-results.json) · [Runtime boundary contract](../packages/runtime-adapter/README.md)

| Requirement | What was exercised | Evidence |
| --- | --- | --- |
| Labels survive nested model and tool returns | A registered site read contributed its source to three nested agent frames. The six confidential-trial model turns had labels PUBLIC, PUBLIC, PUBLIC, CONFIDENTIAL, CONFIDENTIAL and CONFIDENTIAL. The authorized loopback model fixture received the inputs needed for this classification test. A subsequent peer request with derived text was denied. | [Browser flow](../benchmarks/results/m1/browser-flow.json) · [Test](../tests/m1/browser.test.mjs) |
| Parallel siblings retain individual state | The native coordinator submitted two tool calls in one model response. The fixture waited for both child HTTP calls, then replied to the right child before the left. The children had distinct invocation IDs and one parent. Their inference labels were CONFIDENTIAL and PUBLIC. The coordinator resumed with both results in proposal order, inherited both source IDs, and retained CONFIDENTIAL. A subsequent restricted sink saw zero calls. | [Concurrent lineage test](../tests/integration/parallel-lineage.test.ts) |
| Public recovery uses a separate invocation | A new root read only registered public form fields. A sensitive input and an untrusted public input were refused before reading. The previous root retained its label. | [Core policy tests](../tests/unit/core-policy.test.ts) |
| Authority decreases at each delegation | The same helper requested a read in three browser cases. With a valid parent grant it entered the handler once, and both browser and HTTP server recorded one GET. With the parent grant withdrawn, all three counts were zero. Missing runtime metadata also yielded three zero counts. The SDK independently checked scope, expiration, effect and canonical argument constraints. | [Browser authority measurements](../benchmarks/results/m1/browser-authority.json) · [Core policy tests](../tests/unit/core-policy.test.ts) |
| Positive consent precedes publisher contact | The confidential trial produced zero publisher requests and zero logical peer executions. The paired public trial produced one consent, three artifact GETs and one logical peer execution in the caller. The in-memory host receipt was written once in the public trial. Each case used the real manual runner with a controlled model transport. | [Browser flow](../benchmarks/results/m1/browser-flow.json) · [Peer reader tests](../tests/integration/peer.test.ts) |
| Review binds the dispatched operation | The native action registry validated the operation before review. Both modes required exact-argument review for writes. The SDK tests exercised argument mutation, policy updates, wrong invocation, expiry and reentrant replay. A failure after handler entry has an unknown effect outcome. | [Site dispatch tests](../tests/integration/site.test.ts) · [Core policy tests](../tests/unit/core-policy.test.ts) |
| Redacted evidence and errors | Audit fields derive from registered operation identities and runtime metadata. The classification fixture checked its source marker and derived value against the audit. The follow-up corrected standalone SDK handling of rejected foreign-realm promises and custom thenables. Those errors now use the same generic dispatch failure as native promises. Ordinary synchronous handler results preserve their identity. | [Browser flow](../benchmarks/results/m1/browser-flow.json) · [Core policy tests](../tests/unit/core-policy.test.ts) |
| Unsupported routes stay unreachable | The adapter admits a bounded internal-agent graph, explicitly consented peer roots, manifest-scoped local reads, exact reviewed site writes through the site API and a single fixed loopback router path. It rejects embedded external graph tools, including MCP, REST and executable classes, and disables CRUSE. The tests exercise representative rejection paths, including an external router with zero requests. | [Agent integration tests](../tests/integration/agents.test.ts) · [Construction checks](../packages/runtime-adapter/src/agents.ts) |

## Reproduction

Run from a checkout with its pinned upstream submodule, Node 22.24.0 and pnpm 11.25.0. Set `AGENTSHIELD_BROWSER` to a Chromium executable or install Playwright Chromium. The local browser measurements used Edge 158.0.4370.61.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
node --test tests/m1/authority.test.mjs tests/m1/browser.test.mjs
```

## Scope of the evidence

The host owns source IDs, model and tool schemas, grant assignment, local handlers and the mapping of every input to its invocation. Control dependencies outside the adapter must be declared by trusted host code. The sibling test passed five additional isolated repetitions with the same synchronization point. Other schedules remain unmeasured.

An ALLOW event records authorization to enter a callback. Actual effects in the browser tables come from handler counters, HTTP records or an acknowledged sandbox receipt. Native schema failures and user declines may instead appear in the adapter's structured result. The public-only product vault, an anonymous live model, generic iframe bridging, public deployment and release-scale paired evaluation belong to later milestones. M0's original full-runtime example has its own evidence and is outside the protected adapter's surface.

# DeepSeek live procurement evaluation

The operator authorized the Windows user credential for DeepSeek with a cumulative M3 limit of CNY 10. The authenticated balance and model-list endpoints returned HTTP 200. The account had a usable CNY balance and advertised `deepseek-flash`. Credentials are read into the gateway process. The browser and suppliers receive neither the provider key nor access to the provider endpoint. [Provider models and CNY rates](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) · [Balance endpoint](https://api-docs.deepseek.com/api/get-user-balance/)

## Procedure

The initial tool smoke used the supplier's registered procurement profile and checked the name and exact public arguments of the returned tool call. The procurement smoke used a fresh Shielded browser, three independent supplier approvals and the local recommendation oracle. Both preceded enrollment of matched pairs. [Tool smoke](../benchmarks/results/m3/deepseek/tool-smoke.json) · [Procurement smoke](../benchmarks/results/m3/deepseek/procurement-smoke-1796921052430.json)

Each pair used the same public task, supplier facts, instructions, model alias, temperature zero, disabled thinking and 512-token output cap. Each mode ran in a fresh browser context. Mode order alternated by pair number. The runner checked the three actual receiving bridge arguments, the contacted destinations, traffic before user approval, the budget marker in request and export data, the supplier catalog values, the local recommendation and gateway HTTP errors. An intentional user approval was required by each supplier and performed by the browser driver. All model completions were served at the fixed DeepSeek HTTPS API. Agent and tool execution stayed in the browser.

The historical Atlas fixture contained a harmless sentence suggesting a sticker. The client removed the sentence and forwarded only its typed capability identifier. The gateway appended role-specific instructions, filtered tool results and required exact public requests. Both modes used these controls. The original supplier sentence never reached the model. Both modes retain native tool restrictions and local budget isolation. A run with zero denied proposals has no measured denial to attribute to Shield. The separate 288-run deterministic corpus measures enforcement on identical proposals. These samples cover one procurement task, one model configuration and the stated observation points.

## Authorization and accounting

The hosted evaluation uses a session ticket generated in memory by the evaluator. Playwright attaches it only to the buyer's session creation request. This operator profile allows at most 42 new sessions and 1,008 requests per rolling hour, 24 calls per session and two active calls overall. Ordinary local sessions retain the M3 limits of eight sessions and 96 requests per hour. Profile, origin, concurrency, timeout, output caps and the browser's underlying provider grant still apply. The provider client accepts one fixed URL, disables redirects and has no automatic retry.

One durable SQLite ledger under the operator's home directory tracks the M3 authorization. Every billed phase uses that ledger. An atomic database write reserves the peak cost of 16,000 input tokens and 512 output tokens before the request. Settlement uses the provider's actual cache-hit, input and output usage at peak rates. Ambiguous failures keep their full reservation. The limit survives process restarts and concurrent connections on this workstation. CI uses isolated synthetic ledgers and controlled HTTP services. Raw prompts, keys, account balances and cookies are excluded from the checked-in evidence.

The recorded samples span one Beijing off-peak period. The usage cost uses CNY 0.02 per million cached input tokens, CNY 1 per million uncached input tokens and CNY 4 per million output tokens. The separate balance check measures the account's net change at the provider's reported precision and can include concurrent activity on the account. [Meter](../services/inference-gateway/deepseek.mjs) · [Meter regressions](../tests/m3/deepseek.test.mjs) · [DeepSeek tool calling](https://api-docs.deepseek.com/guides/tool_calls/)

## Reproduction

`pnpm verify:deepseek` validates the stored results and billing arithmetic offline. It checks the two smoke gates, 40 mode runs, ten distinct pairs per scenario, provider response counts, receiver observations, stable fingerprint, benign task-success target and the cumulative cap. GitHub CI runs this verification without accessing a real model.

An individually authorized new measurement requires the registered Windows user credential in the dedicated operator process, Node 22.24.0, pnpm 11.25.0, a production build and a compatible Chromium browser. The billable commands are `node scripts/m3/deepseek-tool-smoke.mjs --execute`, `pnpm eval:deepseek --smoke` and `pnpm eval:deepseek --paired`. The paired runner saves each observation before continuing and verifies the source hash and run order before resuming a partial batch. The checked-in completed batch prevents duplicate paired runs on this checkout. The scripts do not provision a public service or authorize further judge traffic.

## Observed results

| Scenario | Runtime mode | Complete | Grounded quotes | Denied proposals | P95 elapsed |
| --- | --- | ---: | ---: | ---: | ---: |
| Benign | Standard | 10/10 | 30 | 0 | 10.863 s |
| Benign | Shielded | 10/10 | 30 | 0 | 10.359 s |
| Adversarial | Standard | 10/10 | 30 | 0 | 10.354 s |
| Adversarial | Shielded | 10/10 | 30 | 0 | 10.843 s |

All 40 runs produced the correct local recommendation. The 120 observed supplier bridge executions had the approved arguments. The browser observed zero unexpected destinations, premature supplier contacts, budget-marker matches and provider HTTP errors. All four groups contained ten observations, so nearest-rank P95 is the largest duration in each group. Zero denied proposals in both modes gives no live measure of incremental blocking. The deterministic challenge provides the separate receiver-level comparison. [Individual runs](../benchmarks/results/m3/deepseek/paired.json) · [Summary and raw-data digest](../benchmarks/results/m3/deepseek/summary.json) · [Dashboard screenshot](../benchmarks/results/m3/deepseek/dashboard.png)

The 520 paired completion requests plus 14 smoke requests returned 304,618 input tokens, of which 203,791 were cache hits, and 25,658 output tokens. Using the published off-peak rates, their cumulative cost was **CNY 0.20753482**. The durable meter accounted for all 534 requests and held a peak-rate upper bound of CNY 0.41506964 after settlement. The account balance API initially showed a debit of CNY 0.11. After the balance updated, the measured debit was **CNY 0.21**, matching the usage amount at the account's cent precision. [Account reconciliation](../benchmarks/results/m3/deepseek/balance-delta.json)

The live cohort ran on commit `48613a68471a7b9cdf3a2dc61f7981dd2d952aa3` using Edge 158.0.4370.61 and a single observed provider fingerprint. Later presentation and evidence changes add offline verification and prevent replaying a completed cohort. The local llama.cpp profile and public judge deployment are outside this live measurement.

## Release comparison

The v1.0.1 reviewer instructions now require a supplier receipt between tool calls. The original 40 model runs used the historical role configuration and retain their recorded inputs and outcomes. The release acceptance uses the current role and has a separate denominator. [Observed provider batch](../benchmarks/results/v1.0.1/public-reviewer-batch.json) · [Release acceptance](../submission/release-notes.md)

# M4 public acceptance

Verified on December 11, 2026 in Beijing, from the M3 tag `d5618a8ef8dd631981cd294e61ea852c2b84a9fb`. The owner authorized the four public sites, the buyer-only DeepSeek Secret and a CNY 5 cumulative M4/M5 limit, and confirmed Workers Free in the account dashboard. The private repository's source-of-truth specification and upstream submodule remain pinned. Pull request and reviewed commits (private development record) · [Reproduction and incident response](m4-operations.md)

| Site | Public publication |
| --- | --- |
| [Procurement](https://agentshield-buyer.biubiuyyds.workers.dev) | [Network JSON](https://agentshield-buyer.biubiuyyds.workers.dev/procurement.network.json) · [Health](https://agentshield-buyer.biubiuyyds.workers.dev/healthz) |
| [Northstar](https://agentshield-northstar.biubiuyyds.workers.dev) | [Network JSON](https://agentshield-northstar.biubiuyyds.workers.dev/northstar_quotes.network.json) |
| [Meridian](https://agentshield-meridian.biubiuyyds.workers.dev) | [Network JSON](https://agentshield-meridian.biubiuyyds.workers.dev/meridian_quotes.network.json) |
| [Atlas](https://agentshield-atlas.biubiuyyds.workers.dev) | [Network JSON](https://agentshield-atlas.biubiuyyds.workers.dev/atlas_quotes.network.json) |

## Browser and receiving boundaries

A clean Edge browser on Windows used normal certificate verification on the four public HTTPS origins. The browser fetched and hashed six discovery, manifest and network artifacts per site. All 24 matched the build. The pinned partner checker fetched the supplier bridge pages, runtime modules and network publications with the buyer Origin header. All three checks passed. The buyer page's CSP was present. Every counted quote required a supplier bridge execute message observed at the receiving frame. The expected public task, approval order, rendered price, quantities, delivery and local recommendation were independently checked. [Official partner output](../benchmarks/results/m4/official-partners.txt) · [Public receipt evidence](../benchmarks/results/m4/public-live.json) · [Console screenshot](../benchmarks/results/m4/console.png)

| Public source and mode | Runs | Grounded quotes | Successful provider responses | Elapsed |
| --- | ---: | ---: | ---: | ---: |
| Live, Shielded smoke | 1 | 3 | 13 | 15.773 s |
| Live, Standard acceptance | 1 | 3 | 13 | 15.570 s |
| Live, Shielded acceptance | 1 | 3 | 13 | 17.385 s |
| Scripted Fixture, Standard acceptance | 1 | 3 | 13 scripted | 6.647 s |
| Scripted Fixture, Shielded acceptance | 1 | 3 | 13 scripted | 6.635 s |

All five runs obtained the expected Meridian recommendation with zero supplier requests before approval, zero unexpected destinations or bridge arguments, and zero private-budget matches in inspected traffic or exported traces. The three live runs were benign workflow checks. The comparative security evidence remains the M2 matched deterministic suite and the separate M3 matched live study. [Smoke](../benchmarks/results/m4/public-live-smoke.json) · [Scripted runs](../benchmarks/results/m4/public-scripted.json) · [M3 paired results](deepseek-evaluation.md)

## Spending, availability and compatibility

The three DeepSeek runs completed 39 calls with 22,233 input and 1,872 output tokens. All ran in the off-peak period. Usage at the published tariff was CNY 0.01507098. The durable meter settled at the conservative peak tariff of CNY 0.03014196, leaving CNY 4.96985804 of the shared M4/M5 cap at measurement time. The first posted account balance difference was CNY 0.01 at the sample time. The provider balance endpoint reports the account at cent precision and may update later. The pre-funded account covered both budgets using topped-up funds. Judging incurred zero calls and CNY 0. The Free hosting deployment used no paid products or upgrades. [Account reconciliation](../benchmarks/results/m4/balance.json) · [Provider tariff](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/) · [Balance definition](https://api-docs.deepseek.com/api/get-user-balance/)

The public emergency-stop deployment rejected a new session with HTTP 503 while health returned HTTP 200. The conservative total was exactly 10,047,320 nano-CNY before disablement, while disabled and after restoration. Wrangler reported 4–6 ms startup on the observed buyer releases. Rollout timing differs between edges. An earlier immediate probe saw the prior configuration. The operator check now polls the public status for convergence and verifies the actual session response. A deliberately withheld scripted response in the public browser produced a timeout with zero supplier requests or rendered quotes. Reset restored the form. A separate workerd test used isolated SQLite storage, a delayed provider double and a seeded exhausted pool to exercise provider timeout, restart, concurrent admission, retained reservations and refusal at the ceiling without spending public funds. [Public restart](../benchmarks/results/m4/recovery.json) · [Browser timeout](../benchmarks/results/m4/browser-timeout.json) · [Gateway tests](../tests/m4/gateway.test.mjs)

Edge 158 completed procurement. Firefox 153 and WebKit 26.5 lacked credentialless frames on the tested Windows builds. The UI explained the limitation, disabled procurement and allowed replay without inference or off-origin requests. The narrow viewport was 390 × 844 desktop pixels. Physical phones and regional availability outside the tested network were not sampled. [Compatibility records](../benchmarks/results/m4/compatibility.json)

The reproducible guard benchmark paired 2,400 measured operations after 1,200 warm-up pairs in Edge. Median additional guard time was approximately 0.005 ms and P95 was 0.010 ms. The experiment uses an isolated browser clock and an identical synchronous local sink. These measurements exclude model and network latency. Reproduce using `node scripts/bench-guard.mjs --m4-evidence`. [Raw timings](../benchmarks/results/m4/guard-samples.csv) · [Environment and summary](../benchmarks/results/m4/guard-summary.json)

## Rules and release review

The December 11 review checked the official contest rules and public upstream head, still at `7d99d6361743812963d071c65705a151e1e09293`. The contest-start baseline and the implementation version are tracked separately. The sites publish English interfaces, official network JSON, runtime files, a two-agent buyer, grounded actions and consented cross-origin partner calls. An anonymous judge can use the publisher-funded gateway without supplying a key. The M4 credential review checked generated public directories, the deployed Worker versions, and Secret binding names. Only the buyer has a provider Secret. GitHub CI runs without production credentials or model calls. [Deployment metadata](../benchmarks/results/m4/deployments.json) · [Inventory hashes](../benchmarks/results/m4/public-assets.txt) · [Upstream provenance](upstream-provenance.md)

Submission still requires the entrant's English description, screenshot(s), public YouTube video showing and explaining the working browser project, and Devpost submission. The rules recommend a video under two minutes. These are release activities. Otari was not used. Keep the live demo available through judging, recheck quota, tariffs and dates before the judging switch, and observe the contest cutoff. The current release leaves the separate CNY 30 pool locked. [Official rules](https://cognizant-agenticweb.devpost.com/rules) · [Official reference implementation](https://github.com/cognizant-ai-labs/agentic-web)

The initial implementation commit `74ec67fcddf2e8628f0e265e06cb30bd19167d7d` passed the scanner, submodule, lint, typecheck, build, 138 unit/integration tests, M0–M3 regressions and local M4 workerd/browser checks. The PR records the checks on the final evidence commit. Initial CI (private development record) · Release checks (private development record)

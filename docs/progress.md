# Development record

| Milestone | Status | Evidence required to close |
| --- | --- | --- |
| M0 | Passed | [Reproduction](m0.md), [results](../benchmarks/results/m0), [coverage](conformance.md) |
| M1 | Passed on the restricted adapter | [Verification matrix](m1-verification.md), [81 test outcomes](../benchmarks/results/m1/test-results.json), [browser receivers](../benchmarks/results/m1/browser-flow.json) |
| M2 | Passed at `m2` | [Four sites and 288 paired observations](m2-verification.md) |
| M3 | Verified on the operator-authorized DeepSeek profile | [Live paired results](deepseek-evaluation.md) and [browser controls](m3-verification.md) |
| M4 | Public acceptance passed | [Results, costs and scope](m4-verification.md) · [Public browser evidence](../benchmarks/results/m4) · PR and CI (private development record) |
| M5 | Private release candidate | [Audit](m5-audit.md) · [Submission package](../submission/README.md) · Final PR and checks (private development record) |

## 2026-12-10 · Bootstrap

Verified the authenticated GitHub user and personal owner and created the private agentshield repository (private development record). The source specification has SHA-256 `4366b0a49a304a7b2767498a484d6db53b19c787c531f1c1a14a7014b1184736`. No milestone has passed at this checkpoint.

## 2026-12-10 · M0 runtime verification

Bootstrap commit `25f288f0b7e624441f3c735fbd6b7bed92135bce` reached main. Commit `4bff17c421ee551871325570e101bbb4bcec968d` reached the M0 feature branch with the official pin, protocol comparison, dispatch inventory and six passing upstream checks. The browser result is recorded next to the standalone checker output.

On Node 22.24.0, `node scripts/verify-upstream.mjs` exited 0 for three builders and three partner checks. `node --test tests/m0/browser.test.mjs` passed one browser test with Edge 158.0.4370.61. Pizza returned four menu items. Guesthouse received zero HTTP requests before consent and 40 GETs after consent. Its read returned ten page facts. The loopback scripted router received four calls and the test browser attempted zero external requests. The data excludes live model inference and public HTTPS deployment. The shared consent, write and dispatch work identified in the conformance inventory remains open.

The browser evidence was pushed in `3ec5b62e621050d7581752b0c1f48d8c335ce086`. GitHub verified `2a9553824f4182d15972d880d5e27d9b9455d87e` on the repository-scoped self-hosted runner. The first attempt hit the Windows PowerShell execution policy. The second attempt used RemoteSigned in the runner process and passed checkout, tree scanning, dependency installation, the six upstream checks and browser dispatch. CI run (private development record) · M0 pull request (private development record)

The `m0` tag and main advanced to `02225b8a077ae77a58f1dd83a4db68ca136962ef` after CI passed on that exact revision, including all seven scanner regression cases. M0 verification (private development record)

## 2026-12-10 · M1 enforcement

Node 22.24.0 with the frozen pnpm lockfile passed `pnpm lint`, `pnpm typecheck`, `pnpm test` (78 cases) and `pnpm build`. Integration tests exercise the official manual agent runner, internal calls, origin consent and guarded peer execution, website actions and a loopback inference HTTP receiver. Expired or insufficient authority prevents actual handler entry. A denied HTTP artifact read produces zero receiver requests. Shared write confirmation binds the actual arguments in both modes. Unsupported model routes and executable peer tools are unavailable through the adapter.

A browser benchmark captured 2,400 alternating pairs after 1,200 warm-up pairs. Guard P95 was about 0.005 ms for the single measured public read on the original M1 revision. Timer resolution limited precision. Original samples and metadata (private development record)

The M1 tests exercise the restricted routes in the adapter. The four-site procurement UI, cross-origin supplier business reads, paired evaluation, live judge inference and public deployment require later evidence.

## 2026-12-10 · M1 browser and receiver acceptance

The `m1` tag points to `475d51eabd666a0be2be91f8aa9513662dec2e5b`, a direct child of `m0`. Its main-branch CI passed. The follow-up on `work/m1-browser-evidence` normalizes asynchronous SDK errors from foreign realms and PromiseLike handlers. The revised production code was pushed in `bc050ac00138adb1f868afa2eb05a1df43a624d9`. The milestone follow-up is identified by `m1.1`. Original main CI (private development record) · Correction CI (private development record) · Acceptance PR and final checks (private development record)

On Node 22.24.0, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` (81 cases), `pnpm test:conformance` (six upstream commands) and `pnpm test:e2e` (three browser tests) exited zero. Chromium-based Edge 158.0.4370.61 exercised the built distribution. The independent publisher received zero GETs on the confidential path and three GETs on the public path. The controlled inference receiver observed zero and one peer executions respectively. Approved public reads and user-confirmed writes produced observed results. With a withdrawn parent grant or missing invocation identity, neither the site handler nor the HTTP receiver saw a call. The [scope and per-case evidence](m1-verification.md) distinguish logical invocation, physical HTTP requests and the host-local receipt.

On the corrected SDK, `node scripts/bench-guard.mjs --evidence` recorded 2,400 additional measured pairs. Median guard time was about 0.005 ms and P95 about 0.010 ms for the single measured public read. [Raw pairs](../benchmarks/results/m1/guard-samples.csv) · [Environment and quantiles](../benchmarks/results/m1/guard-summary.json)

## 2026-12-10 · M2 procurement

Development started at m1.1 (`ac07d08f883ba2612ecbb41cf08291410ccf3713`). The site publications landed in `00b14a6`, procurement composition in `fa5dc40`, and the guarded publisher bridge and paired tests in `975e6ffb492552d7fefd4e9c6bc5490a73be7beb`. The implementation commit passed the repository's private self-hosted verification job. Implementation CI (private development record) · Milestone pull request and final head checks (private development record)

The SDK, adapter and procurement suite passed 135 Vitest cases, including 48 paired cases repeated three times in each mode. The tree scanner passed seven regressions. The M0/M1 browser regressions passed. The production M2 browser harness passed nine procurement runs, three fault controls and four official partner URL checks. The M2 builder checked all four generated publications. `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test:conformance`, `pnpm test:e2e` and the expanded M2 browser run completed successfully. The [verification record](m2-verification.md) links the case-level and browser receiver evidence. Later live-provider and public-deployment gates remain open.

## 2026-12-10 · M3 browser and gateway checkpoint

Development continued from the accepted `m2` tag at `ba14806c563392c6322ec188910bd5f95196eebd`. Gateway commit `c8c67a213f228ba846091ab0b0bb0279ee018649` passed private CI (private development record). The product console and test integration at `a3ca1e6762561b8b680c59d82917e393ddb006f6` passed the expanded CI (private development record). The evidence and integration documentation accompany draft PR #5 and its latest exact-commit check (private development record).

The browser and gateway checks cover guided procurement, the four interactive paired controls, historical benchmark data, zero-traffic playback, artifact continuity and four complete procurement runs with a controlled HTTP provider. Local verification passed 137 Vitest cases, seven scanner regressions, six upstream checks, all four previous browser suites and 13 M3 tests. No authorized real model was available. Live paired runs and the M3 acceptance tag are pending. [Results, screenshots and commands](m3-verification.md)

## 2026-12-11 · M3 real model

The initial DeepSeek checkpoint `48613a68471a7b9cdf3a2dc61f7981dd2d952aa3` contains the operator gate, fixed downstream grant and both successful smoke tests. On that revision the same production browser runtime completed 40 live mode-runs across 20 matched pairs. All returned three grounded quotes and the correct local recommendation. No denied proposals were observed on either live mode. The 534 provider calls including smokes cost CNY 0.20753482 by reported usage and applicable tariff. The branch packages the raw receiver evidence, offline verifier, dashboard and cumulative spend tests. [Live results](deepseek-evaluation.md) · M3 PR and final checks (private development record)

## 2026-12-11 · M4 public deployment

From the M3 tag, implementation checkpoint `74ec67fcddf2e8628f0e265e06cb30bd19167d7d` reached four independent Workers Free origins. The public browser completed three real DeepSeek procurements (39 calls), and the ledger survived deployment, emergency disablement and restoration. Firefox and WebKit used the recorded fallback. The judging pool remains locked. Release and submission materials remain for M5. [Detailed checks](m4-verification.md) · Reviewed commits, CI and merge (private development record)

## 2026-12-11 · M5 release preparation

Started at the reviewed M4 tag. Implementation commit `8f72ddd864bf9780077e474079e3615e02f86e3a` passed the initial full CI (private development record). The release package adds four actual browser screenshots, English judging materials, a 105-second script, Git history and package review, and a repeatable evidence check. Public scripted procurement returned three grounded quotes per mode. The screenshot capture separately observed three approved supplier bridge invocations and the I05 receiver counts of one versus zero. The production development ledger stayed at CNY 0.03014196. [Review and known limits](m5-audit.md) · Final commit checks (private development record)

## v1.0.1 pre-release review

The candidate branches from the unchanged M5 release. Four official partner checks and a real supplier-to-buyer catalog handshake passed on isolated HTTPS origins. A separate browser origin could read the public discovery manifests. The previous public buyer failed the equivalent framing check. Public rollout and the first hosted public CI run await review and approval. [Detailed findings](../REVIEW_TRIAGE.md) · [Candidate receipts](../benchmarks/results/v1.0.1/https-browser.json)

## v1.0.1 second review maintenance

Starting at 5755c4a, the local HTTPS buyer completed consecutive Standard and Shielded procurements in one Edge context. Each used a fresh usable session, 13 controlled calls and three approved supplier quotes. Compiled consumer coverage now checks module and error identity. The public snapshot separates the planned source link from private historical records. Additional model experiments are outside the release evaluation. [Second review dispositions](../REVIEW_TRIAGE.md) · [Browser receipts](../benchmarks/results/v1.0.1/consecutive-procurement.json)

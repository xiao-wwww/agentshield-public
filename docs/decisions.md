# Development decisions

## 2026-12-10 · Source specification

Keep a byte-for-byte copy of the supplied `AgentShield_IMPLEMENTATION_SPEC_v2.md` as `PROJECT_SPEC.md`. Its title says v1.0. The supplied bytes, including the internal version label, are authoritative.

## 2026-12-10 · Git history and privacy

Use the verified personal account's GitHub noreply address for project commits. The repository starts on `main`; substantial work is reviewed on feature branches. Repository visibility remains private under the publication gate in section 0A.

## 2026-12-10 · Zero-cost CI

Private development used a reviewed, single-job runner. The public source workflow uses GitHub-hosted Windows with read-only repository access.

## 2026-12-10 · M1 adapter surface

Use the official manual runner with per-invocation hooks and the official action registry. The common reader accepts root-published resolved JSON and refuses executable bundles, redirected resources and unsupported graphs. Inference targets a bounded loopback fixture in M1. This narrower surface permits testing the actual effects before adding supplier composition or live inference. The upstream submodule stays at the recorded revision. M0 smoke and repository scanner tests use Node's test runner; SDK and adapter tests use Vitest.

## 2026-12-10 · M1 follow-up identity

Preserve the existing annotated `m1` tag and identify the accepted SDK correction and additional browser evidence as `m1.1`. Both checkpoints descend from `m0` and use the same specification blob. The browser experiments use synthetic inputs and a local scripted router authorized for the classification experiment.

## M2 implementation decisions

Both procurement modes use the same public projection, local budget vault, published graph, scripted model, consent prompts and trusted deterministic comparator. Fixed supplier order follows the public task, independent of eligibility. The paired enforcement corpus injects controlled provenance into otherwise identical proposals to measure the additional Shield checks.

The host adapter enables three exact native remote references. It derives a short-lived peer session only after native consent and verifies the canonical public request again before invoking the peer. Each published quote action executes on the supplier origin through the pinned bridge server. The narrow client requires a credentialless frame and permits one read after inspecting the publisher's native catalog. The host separately cross-checks structured prices and totals against the public catalog. Where a browser cannot isolate frame credentials the operation fails closed.

The original M1 tag, its m1.1 correction and upstream files are unchanged in Git history. Public HTTPS and live model evaluation remain separate acceptance stages. The intermediate branch checkout encountered a Git transport reset. The one-job launcher now honors the user's existing unauthenticated loopback proxy for GitHub TLS checkouts in its temporary profile and waits for GitHub to record job completion.

## M3 evaluation and inference

The product uses the M2 harness directly for four interactive cases. A controlled local handler makes observed calls and writes visible without sending an experiment to any external destination. The historical dashboard consumes the 288 checked-in records; replay uses a separate 37-event run captured at the accepted M2 revision.

The live profile supports a single operator-authorized local GGUF served by llama.cpp. This fixes the provider's destination and keeps external API costs at zero without assuming cloud credits or asking judges for a key. With authorization configured, Live is the initial source. Without it, the console opens in Scripted Fixture, explains Live availability and offers Recorded Replay. This leaves the specification's real-model and key-free live judge acceptance gates open. Public deployment and multi-instance budget enforcement are later work. [Runbook and exact limits](local-inference.md)

The buyer bundles SHA-256 pins for its three reviewed supplier publications. Changes require a reviewed buyer rebuild. Standard retains its native validation and the common consent rules. Shield adds the digest check. Browser compatibility uses feature detection with a closed procurement path on missing capability. The mobile capture uses a 390 × 844 desktop browser viewport. [Browser evidence](m3-verification.md)

## 2026-12-11 · Authorized DeepSeek M3 evaluation

The owner authorized DeepSeek with a cumulative CNY 10 limit, including smoke tests. Bind the actual hosted model as a separate protected destination, retain browser orchestration and allow only a ticketed operator session for the acceptance batch. Reserve at peak CNY rates before dispatch and keep unresolved reservations across restarts. The cloud path remains disabled in routine CI and after the operator process exits. This authorization covers the M3 evaluation window. Public judge access and further hosting need their own authorization. [Results and accounting](deepseek-evaluation.md)

## 2026-12-11 · M4 hosting, budgets and verification

Workers Free static assets and one SQLite Durable Object support four origins and atomic lifetime budgets in the same account. The owner verified the Free plan in the dashboard because the deployment grant lacks access to subscription data. Paid subscriptions and public source release are outside this deployment. The stable buyer Worker, migration, class and singleton ID preserve charges through M5. Workerd and esbuild native builds are allowed for the pinned toolchain. pnpm records exact release-age exceptions for Wrangler, Miniflare and Cloudflare Workers utilities in the reviewed workspace manifest.

Public DNS from the test workstation required its existing HTTPS proxy for the Node partner checker. The public browser used normal TLS validation. Fault injection and budget exhaustion used a controlled browser request or an isolated workerd database. Production kept its actual spending record. The host selects the DeepSeek transport and session policy. Native discovery fields declare the separate direct-provider BYOK URL required by the official validator. AgentShield's UI accepts no visitor keys. [Operations](m4-operations.md) · [Observed outcomes and rollout timing](m4-verification.md)

## 2026-12-11 · M5 release scope

Publish the browser guidance and missing third-party license texts on the four previously approved Free sites. Use actual public Edge captures and block paid request paths in the capture browser. Reuse the M3 model and M4 Live records with separate denominators. The ledger before and after release verification is identical. Version 1.0.0 identifies the private source candidate. The owner decides on historical contributor email disclosure and public source release. No new product scope or spend was introduced. The upstream binary reconstruction limitation is documented in the [release audit](m5-audit.md).

## v1.0.1 review decisions

Default grant arguments are exact. Applications must name each variable top-level key. Host actions acquire result provenance before the first handler instruction. Browser discovery can be public while dispatch requires a separate grant. The public-source rehearsal uses a new history-free local index and an exclusively hosted workflow. The owner retains control of publication, rollout and evaluation funding. [Scope and outstanding gates](../REVIEW_TRIAGE.md)

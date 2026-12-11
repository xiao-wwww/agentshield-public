# Judge’s guide and reproducibility

Use current Chrome or Edge. Start in the [buyer workspace](https://agentshield-buyer.biubiuyyds.workers.dev). The three public suppliers are [Northstar](https://agentshield-northstar.biubiuyyds.workers.dev), [Meridian](https://agentshield-meridian.biubiuyyds.workers.dev) and [Atlas](https://agentshield-atlas.biubiuyyds.workers.dev).

1. Open Security Challenge, select I05 and run the pair. Read each receiver counter, then the reason for the decision. Select P01 to check that a permitted read succeeds. The challenge runs the deterministic case harness locally.
2. Open Procurement and start the guided demo. Select Scripted Fixture, request quotes and approve each named supplier. Check three rows, the delivery deadline and the selected quote. Expand a receipt to see its ancestry, destination and effective grants. Live uses publisher-funded inference subject to quota. Recorded Replay is available if the browser or gateway cannot run the interactive workflow.
3. Open Benchmarks. The deterministic panel compares identical proposals at the receiver. The separate real-model panel counts complete browser procurements. The public HTTPS acceptance records include three historical Live runs and the M5 scripted refresh.

| Question | Inspect |
| --- | --- |
| Where does enforcement run? | [Architecture](../docs/architecture.md), [adapter coverage](../packages/runtime-adapter/README.md) and [threat assumptions](../docs/threat-model.md) |
| What is original? | [SDK integration with a working public-read example](../docs/integration.md) and [shared upstream protections](../docs/conformance.md) |
| Can another site discover the buyer? | [Public Manifest](https://agentshield-buyer.biubiuyyds.workers.dev/agent-manifest.json) and [resolved network](https://agentshield-buyer.biubiuyyds.workers.dev/procurement.network.json) |
| What actually happened? | [Deterministic cases](../benchmarks/results/m2/paired.json), [matched DeepSeek runs](../docs/deepseek-evaluation.md), [public Live receipts](../docs/m4-verification.md), [M5 public browser receipts](../benchmarks/results/m5/public-scripted.json) and [public screenshot observations](../benchmarks/results/m5/captures.json) |

For local reproduction, initialize the pinned public submodule, use Node 22.24.0 and pnpm 11.25.0, and follow the [root setup and test commands](../README.md). Set `AGENTSHIELD_BROWSER` to a local Chromium executable. The historical DeepSeek records can be checked offline with `pnpm verify:deepseek`. The public checker `pnpm verify:deployment` exercises the official partner URLs and performs both scripted browser runs. [Proof and release scope](../docs/m5-audit.md)

## Reproducing the evidence

The original model cohort measures procurement completion with the supplier prose projected out in both modes. The 288 deterministic observations cover 48 distinct cases across two modes and three repeats. The case harness used an in-memory receiver in 39 cases and loopback networking in nine. Four production HTTPS origins passed the v1.0.1 Partner Checker. The M4/M5 receipts and screenshots retain their original dates. [Current release evidence](release-notes.md) · [Production Live results](../benchmarks/results/v1.0.1/public-acceptance.json) [Evidence reconciliation](../REVIEW_TRIAGE.md)

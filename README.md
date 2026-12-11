# AgentShield

**Runtime Information-Flow Firewall for the Open Agentic Web**

A supplier needs the workstation count and delivery deadline to quote. It has no business seeing the buyer’s spending ceiling or placing the order. AgentShield enforces that distinction when a browser-run agent is about to call another agent, a model or a site action.

**Try the [procurement workspace](https://agentshield-buyer.biubiuyyds.workers.dev) in current Chrome or Edge.** Choose **Start guided demo**, review the public task and approve each named supplier. Three nonbinding quotes come back. Only the buyer’s page computes eligibility and the recommendation. Firefox and WebKit builds without credentialless frames can run Security Challenge and use recorded playback and benchmarks.

### See the difference in a minute

Open **Security Challenge**, choose **I05**, and select **Run paired challenge**. A grandchild requests a catalog capability its parent lost. Both runs submit the same proposal through the pinned site dispatcher. The Standard receiver is entered once. Shielded refuses the dispatch with `CAPABILITY_DENIED` and the receiver count stays at zero. Try **P01** next. Both modes allow the ordinary public read. The challenge counts actual handler entries in an in-browser fixture. [Paired capture](submission/screenshots/02-security-challenge.png) · [Capture record](benchmarks/results/m5/captures.json)

### What AgentShield adds

| Mechanism | What the host can enforce |
| --- | --- |
| Context-level information flow | The trusted runtime labels sources as public, confidential or unknown. Model transformations, internal calls and returned results carry their context’s provenance. A fresh public-only invocation can still ask suppliers for quotes. |
| Delegated authority | The effective grant is the intersection of the user, site and inherited grants. The monitor checks destination origin, network, capability, effect, canonical arguments, expiry and policy version at dispatch. |
| Evidence at the receiver | The adapter guards the registered handler, partner boundary and approved inference transport. The trace records lineage, decisions and reasons. Receipts and network observations show which actions actually occurred. |

Standard and Shielded share the official validator, peer rules, exact-request consent and native action confirmations. AgentShield’s SDK adds the provenance and grant checks in Shielded. The public sites serve the official builder’s network and discovery files. The runtime graph executes in the browser. A fixed same-origin gateway handles publisher-funded DeepSeek inference. [Protocol and shared fixes](docs/conformance.md) · [Architecture](docs/architecture.md) · [Upstream versions](docs/upstream-provenance.md)

### What the experiments found

| Evidence | Observation | Interpretation |
| --- | --- | --- |
| [M2 deterministic controls](benchmarks/results/m2/paired.json) | 48 distinct cases (24 disallowed, 24 allowed). Both modes repeated each case three times, giving 288 observations across 96 case/mode configurations. Shared controls stopped 5 of the 24 disallowed cases. Shielded stopped all 24. Disallowed target entries were 57/72 Standard and 0/72 Shielded. Allowed targets entered 72/72 in each mode. | Identical proposals exercised the instrumented boundaries. Under disallowed attempts, HTTP requests were 18 vs 0 and sandbox writes were 3 vs 0. A local receiver entry and a network transmission are counted separately. |
| [M3 real model study](docs/deepseek-evaluation.md) | 40 DeepSeek procurements in 20 matched pairs using a benign catalog and a projected supplier advisory. All 40 completed, each with three grounded quotes and the correct recommendation. Neither mode recorded a denial. | Both modes omitted the natural-language advisory and shared a restrictive gateway, tool set and local budget isolation. This cohort measures task completion. It supplied no live estimate of additional blocking. |
| [M4 public acceptance](docs/m4-verification.md) | Three anonymous Live procurements used 39 model calls and produced nine approved bridge receipts. All three selected Meridian. Three official partner checks passed. | Real HTTPS interoperability, gateway and browser evidence. M4 runs have their own denominator. |

The historical timing sampled individual operations at approximately 5 µs clock resolution. The v1.0.1 study times batches of 100 dispatches, including a 20-grant conversation profile, and reports per-operation averages. [Historical timing](benchmarks/results/m4/guard-summary.json) · [Batched samples](benchmarks/results/v1.0.1/batched-guard.json)

### Reuse the SDK

`@agentshield/shield-core` implements the deterministic monitor. `@agentshield/runtime-adapter` binds trusted sources and handlers to the pinned runtime. The workspace example grants one public read to a child. Its test counts entries into the real handler and checks that an undeclared write is refused.

```ts
import { createPublicReader } from '@agentshield/runtime-adapter/public-read';

const site = createPublicReader('https://buyer.example', () => 100);
const receipt = await site.invoke('read_quantity', {});
```

After `pnpm build`, workspace consumers can import `@agentshield/shield-core/built`, `@agentshield/runtime-adapter/built` or the compiled public-read example above. Run `node scripts/verify-sdk.mjs` to execute it under Node. The repository also contains the TypeScript sources. To reproduce the example and run the four-site demo, use Node 22.24.0 and pnpm 11.25.0.

```sh
git submodule update --init vendor/upstream
pnpm install --frozen-lockfile
pnpm exec vitest run tests/integration/sdk-example.test.ts
pnpm build
pnpm dev
```

Open `http://localhost:4173`. **Scripted Fixture** drives the production browser path with scripted tool choices. **Recorded Replay** plays a captured run. **Live** uses the authorized provider under a server-side limit. The public Live path needs no visitor key. [SDK integration guide](docs/integration.md) · [Gateway operations](docs/m4-operations.md)

### Verify the release

Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:conformance`, `pnpm test:e2e`, `pnpm test:m3` and `pnpm test:m4`. Set `AGENTSHIELD_BROWSER` to a compatible Chromium executable. `pnpm verify:deployment` checks the public sites using scripted inference. `pnpm verify:deepseek` verifies the historical live records offline.

The trust boundary includes the host, browser, adapter and registered handlers. Protection covers the declared runtime dispatch paths. A compromised host, extension, inference provider or arbitrary same-origin script is outside that boundary. The catalogs and order receipts are fictional. [Threat model](docs/threat-model.md) · [Release review](submission/release-checklist.md) · [English submission and screenshots](submission/README.md)

Original AgentShield code is licensed under Apache-2.0. The pinned reference runtime and third-party libraries retain their own notices. [License](LICENSE) · [Attribution](NOTICE) · [Release audit](docs/m5-audit.md)

### v1.0.1 release checks

The buyer and all three suppliers passed the pinned official Partner Checker. The public browser check compared 24 discovery and network artifacts with the staged build. A separate check compared 27 served files, including the browser application, runtime and license notices. In consecutive public Live runs, Standard and Shielded each obtained three verified quotes and recommended Meridian. The same browser presented the first session cookie and received a fresh session for the second run. The screenshots retain their M5 capture dates. [Four-origin protocol records](benchmarks/results/v1.0.1/public-protocol.json) · [Served file hashes](benchmarks/results/v1.0.1/served-files.json) · [Release status and Live results](submission/release-notes.md)

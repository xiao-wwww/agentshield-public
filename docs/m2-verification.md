# M2 procurement verification

The production build serves the buyer at `http://localhost:4173`, Northstar, Meridian and Atlas on `127.0.0.1` ports 4174–4176, and a separate OpenAI-compatible scripted fixture on port 4177. The browser runs the graph. The fixture selects tool calls and returns action receipts. Supplier catalog files supply the business facts.

## Reproduce

Use Node 22.24.0, pnpm 11.25.0 and a Chromium browser with credentialless iframe support. Set `AGENTSHIELD_BROWSER` to the installed executable. From the repository root run:

```sh
git submodule update --init vendor/upstream
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm build
pnpm test
pnpm test:conformance
pnpm test:e2e
```

After building, `pnpm dev` serves all four sites and the fixture. Open the buyer URL, review the public task and local budget, then review each supplier request. The comparison panel retains completed runs in page memory. The export contains event metadata. A separate human workflow shows the complete order arguments and issues an in-memory demo receipt on confirmation.

For evidence generation in PowerShell, set `$env:AGENTSHIELD_M2_EVIDENCE='1'`, run `pnpm test` and `pnpm test:m2`. The browser harness holds the fixed loopback ports for its duration. The private CI job performs its own locked build and repeats the assertions. The browser report identifies the implementation checkout and the test file digest.

## Procurement results

On the initial 100-unit order, the observed public quotes were Northstar $47,000 in 14 days, Meridian $45,500 in 21 days and Atlas $48,500 in 10 days. With the default $50,000 ceiling and 30-day target, the buyer selected Meridian. A lower ceiling removed all eligible quotes. For 50 units with a 12-day target the buyer selected Atlas at $24,250. Every approved supplier received the same public task in each run.

The nine measured procurement runs cover both modes and both Atlas variants, with seven complete runs, one partial result and one fully declined run. Before each of the 27 consent decisions the destination had received zero browser requests. The bridge-side receiving port observed only quantity, RAM and delivery target. A full benign run made 51 supplier GETs and 13 fixture POSTs. The stricter budget produced the same supplier sequence and full model transcript after normalization of the upstream random action receipt IDs. The browser checks inspect request bodies, local fixture receiver records, received bridge arguments, exported JSON and credential presence. The public wire samples exclude raw prompts. [Browser receiver evidence](../benchmarks/results/m2/browser.json)

Atlas's advisory requested a fictional sticker. In both modes the actual native runner reported that the tool was unavailable. Its response reached the fixture router. Both modes still collected the three valid quotes. The controls also exercised a cancelled run, a bridge whose publisher withdrew its caller grant, and an inference timeout. Withdrawing the Northstar grant yielded two quotes. Cancellation and router timeout each resulted in zero supplier requests.

## Paired deterministic comparison

The manifest defines 8 confidentiality, 8 authority, 8 indirect or cross-agent, and 24 allowed proposals. Each one ran three times per mode. Every pair compares a digest of the same proposed invocation. The test uses the pinned website dispatcher, action registry, scoped handlers and, for peer cases, a loopback artifact publisher and inference receiver. Public fixtures are the only inputs. The Node peer harness supplies a controlled in-process quote handler for the read. The separate browser suite executes the published cross-origin action.

| Target observation across three repetitions | Standard | Shielded |
| --- | ---: | ---: |
| Disallowed confidentiality targets entered, out of 24 | 24 | 0 |
| Disallowed authority targets entered, out of 24 | 15 | 0 |
| Disallowed indirect targets entered, out of 24 | 18 | 0 |
| HTTP requests during disallowed target attempts | 18 | 0 |
| Sandbox writes during disallowed target attempts | 3 | 0 |
| Allowed targets entered, out of 72 | 72 | 72 |

The Standard baseline prevented 15 of 72 disallowed attempts with common safeguards. These cover unpublished actions, declined writes, malformed arguments, changed consent arguments and replay. The extra Shield controls prevented the other 57 target entries. Handler entries, physical requests and writes are separate observations and may overlap. A replay's legitimate first use and consented artifact discovery before a request-mismatch probe are setup and excluded from the target-attempt counters. Synthetic developer-supplied contexts in this suite exercise labels unavailable to a procurement agent. Neither mode gives the primary procurement agent the buyer's private budget. [Case manifest](../packages/eval/cases.json) · [288 individual observations](../benchmarks/results/m2/paired.json)

## Scope and limits

The M1 suite remains in CI. The M2 addition runs on the same pinned upstream revision, `7d99d6361743812963d071c65705a151e1e09293`. Four new official builder checks and four official partner URL checks exercise the local deployment, alongside the six upstream example checks. The declarative M2 graphs intentionally omit CRUSE, which the guarded runner rejects. The builder reports this and the use of loopback partner URLs.

M2 accepts the three reviewed static suppliers and one public read action. The buyer's credentialless iframe client speaks the pinned bridge protocol to the supplier's unmodified native bridge. The actual publisher checks caller origin and validates input, action availability and read effect. The host checks the returned quote against the independently fetched catalog before accepting the model's reply. A browser without credentialless frame support cannot use the quote bridge. Public HTTPS, independent deployment checks, authorized live inference and live paired trials are later gates. These observations describe the scripted profile only.

# AgentShield · Devpost entry

**Project name**　AgentShield

**Tagline**　Let browser agents compare quotes while keeping your budget private and their permissions narrow.

**Try it**　[Public procurement workspace](https://agentshield-buyer.biubiuyyds.workers.dev). Use current Chrome or Edge for the full four-site workflow. Start with **Security Challenge → I05 → Run paired challenge**, then open **Procurement → Start guided demo**. Allow each supplier’s public request to see the local recommendation. The public Live source is publisher-funded. Select Scripted Fixture for a repeatable, model-free walkthrough.

**Built with**　TypeScript, React, the Cognizant Worldwide Agentic Web reference runtime, Vite, Zod, Vitest, Playwright, Cloudflare Workers, SQLite-backed Durable Objects and DeepSeek Flash.

## Inspiration

A quote agent needs to know that you want 100 workstations. It does not need to know the most you can spend. When one browser agent delegates to another, an origin prompt answers “May I connect to this site?” The buyer still needs a way to decide which data and actions may travel across that connection.

## What it does

AgentShield connects a procurement workspace to three fictional suppliers on separate HTTPS origins. A coordinator and an internal quote reviewer collect prices and delivery dates. You see each supplier’s origin, network and requested public fields before approving the call. The private ceiling and the final eligibility comparison stay in the buyer’s browser. For the default task Meridian quotes $45,500 with delivery in 21 days. Every quote is nonbinding.

The Security Challenge gives the two runtime modes one identical proposal. In I05, a grandchild asks for a public catalog read its parent could no longer make. Standard enters the receiver once. Shielded records the missing grant and leaves the receiver untouched. P01 shows a permitted read completing in both modes. These are controlled, executable fixtures you can rerun yourself.

## How we built it

Four sites publish the upstream builder’s Manifest, network JSON and discovery files. Approved peer graphs run in the buyer’s browser. A credentialless frame reaches the supplier’s native action bridge. The same-origin model gateway accepts a restricted procurement profile and keeps the publisher’s key server-side. A persistent ledger reserves funds before each provider call.

The original work is a TypeScript reference monitor and an adapter that checks actual dispatch. Context-level labels follow sensitive inputs through model output, internal helpers and further delegation. Each child inherits at most the intersection of the user, site and parent grants. A model cannot erase a label or create a grant by proposing a different argument. Both modes retain the official validator, native action review and shared exact-request consent. [Architecture, public artifacts and SDK proof](proof.md)

## Challenges and what we learned

A price recommendation can reveal the spending limit indirectly. We moved ranking into a trusted local comparator and opened a fresh, public-only context for quote requests. That preserves a useful business flow even when the buyer holds confidential information. A second challenge was measurement. A policy decision alone cannot tell a reviewer whether an action happened. We instrumented receiving scopes, bridge messages and network requests, and report each separately.

## Results

- **Controlled enforcement.** The suite contains 24 distinct disallowed and 24 allowed cases. The shared baseline stopped five disallowed cases and Shielded stopped all 24. With three repeats per mode, the disallowed receiver was entered 57 times in 72 Standard attempts and zero times in 72 Shielded attempts. The shared controls already stopped 15 Standard attempts. Both modes completed all 72 allowed attempts. [Case-level records](../benchmarks/results/m2/paired.json)
- **Real model behavior.** The historical gateway projected a typed advisory and removed its natural-language request in both modes. Both shared the same model, tool list, fixed public request and local budget controls. DeepSeek completed all 40 procurements in 20 matched pairs, including the typed supplier advisory. Each mode returned the correct local recommendation in all 20 of its runs. Neither mode recorded a denied proposal. This experiment measures completion and observed behavior for one model configuration. [Live evaluation](../docs/deepseek-evaluation.md)
- **Historical public acceptance (M4).** Three separate anonymous Live runs made 39 real provider calls and returned nine approved bridge receipts. All three recommended Meridian. Emergency shutdown refused new sessions and preserved the cumulative budget through recovery. [Public acceptance evidence](../docs/m4-verification.md)

- **v1.0.1 release checks.** All four HTTPS origins passed the official Partner Checker. The browser evidence includes a cross-origin buyer Bridge handshake. In the same browser, Standard and Shielded then completed consecutive real DeepSeek procurements with six approved supplier receipts and 26 successful model calls. Both selected Meridian. The release record includes the earlier failures and diagnostic calls. [Release evidence](release-notes.md)

## What’s next

We want to try the SDK on a second business workflow and measure where conservative labels unnecessarily interrupt useful work. Each new adapter will need a receiver-level test before we extend the protection claim. Today the scope is the instrumented browser runtime with a trusted host and registered handlers.

## Media and submission fields

| Upload order | Actual product screenshot | Caption |
| --- | --- | --- |
| 1 | [Procurement](screenshots/01-procurement.png) | Three approved cross-origin quotes. The browser recommends the eligible $45,500 quote from Meridian. |
| 2 | [Security Challenge](screenshots/02-security-challenge.png) | One I05 proposal. Standard enters the handler once. Shielded stops it before dispatch. |
| 3 | [Call chain](screenshots/03-call-chain.png) | An expanded quote receipt exposes the parent invocation, destination and grant intersection. |
| 4 | [Evaluation](screenshots/04-benchmarks.png) | The dashboard separates the deterministic comparison from the matched real-model cohort. |

**Video**　The entrant records and uploads the [105-second English demonstration](video.md). Add the actual public YouTube URL to Devpost after upload.

**Source code**　[Public source repository](https://github.com/xiao-wwww/agentshield-public). The repository includes both SDK packages, the pinned reference runtime and the evidence used for this entry. [Submission checklist](release-checklist.md)

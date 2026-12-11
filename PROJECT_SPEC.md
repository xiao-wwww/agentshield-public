# AgentShield — Implementation Specification v1.0

冻结日期：2026-12-10（北京时间）  
比赛：Open Agentic Web Challenge  
状态：设计冻结；尚未编写、部署或验收实现。  
用途：直接作为 Codex / ChatGPT Work / 其他编码 Agent 的执行指令。中文为内部开发说明；产品、代码注释、公开 README、文档、演示和提交材料均使用英文。

## 0. 给执行 Agent 的总指令

你负责把本规格落实为一个真正可运行的、可开源的参赛项目，而非概念验证页面。按 M0–M5 顺序推进，每一阶段必须提供代码、真实测试证据和已知限制。不要再让用户选择产品方向、技术栈、UI 风格或常规实现细节。遇到不影响核心安全不变量和比赛合规的细节，自行选择最简单的实现并记录。遇到外部付费、账号授权、真实 API 凭据、公开发布权限、不可逆操作等事项，才请求必要的用户授权；不擅自花钱，不删除已有仓库，不提交比赛，不声称未做过的测试已经通过。

如果当前工作目录已有项目，先检查 git 状态，保护现有修改；若无本项目，创建独立目录 `agentshield`，初始化 Git。不要复用其他参赛作品的业务代码。先做官方参考 Runtime 的最小运行验证，再开发安全层。禁止为了演示效果跳过真实 Runtime、伪造结果、硬编码 UI 的成功/失败状态、虚构模型推理、隐藏对照组防护或编造性能指标。

## 0A. Mandatory GitHub authentication and development records

GitHub is the source of truth for this project, not an optional final upload. Before starting M0:

1. Check the active GitHub account using `gh auth status` and `gh api user --jq .login`. If GitHub CLI is missing, install it only through an approved package manager or use an already authenticated GitHub integration. If authentication is absent or the account is wrong, initiate the official browser/device authorization flow (`gh auth login --hostname github.com --web --git-protocol https` where supported), and ask the user to complete authorization interactively. Never request passwords, personal access tokens, recovery codes, or 2FA codes in chat. Never expose credentials in command output, files, commits, logs, or remote URLs. Verify the correct account before any remote write; never assume ownership from a username alone.
2. Check whether the authenticated user's `agentshield` repository already exists. If it exists, inspect its visibility, branches, and current state before making changes; never overwrite unrelated work. Otherwise, create a new **private** repository under the verified personal GitHub account (default name `agentshield`), initialize `main`, configure `origin`, and push the initial commit containing `PROJECT_SPEC.md`, `AGENTS.md`, README and appropriate `.gitignore`. Private repository creation and routine pushes of this project's reviewed source are authorized by the user's instruction to maintain GitHub records. Do not switch visibility, publish a public release, or deploy publicly before explicit user approval.
3. Establish a safe Git workflow: use small logical commits, clear English commit messages, and feature branches/pull requests for substantial changes. Keep the main branch buildable. Push work after each meaningful checkpoint and milestone; do not keep the only copy locally. Never force-push, rewrite shared history, delete remote branches or repositories, or overwrite existing changes without explicit permission. If authentication or network access fails, continue with local commits where feasible, report the exact blocker, and synchronize when access is restored.
4. Maintain `docs/progress.md` (milestone, date, status, commit SHA, test results, remaining blockers), `docs/decisions.md`, `docs/conformance.md`, and raw sanitized benchmark evidence. Use GitHub Actions for unpaid, secret-free CI; check actual status. Track meaningful milestones via GitHub issues or a milestone checklist and close them only with evidence. Create milestone tags `m0`, `m1`, etc. on completed milestones; reserve `v1.0.0` for the verified release candidate. Do not fabricate commits, test evidence, tags, or CI results.
5. Before every push, review the diff and scan for credentials, private data, `.env` files, tokens, proprietary data, and accidental large files. Commit only safe project materials. Provide `.env.example` with placeholders, never real credentials. Do not send synthetic secret fixture values to any non-test destination. Use GitHub-managed secrets or an approved secret store only when explicitly authorized; no paid API calls in CI.
6. Every milestone report must include the verified repository URL, branch, commit SHA, push result, CI result (or pending/unavailable), exact test commands/results, artifacts, and unresolved issues. At final release, prepare an open-source publication review (LICENSE/NOTICE, dependency attribution, secret scan, no private material); obtain explicit approval before changing the repository to public or publishing a release. The public demo and source availability requirements remain release gates.

## 1. 产品与冻结决策

**Name:** AgentShield  
**Subtitle:** Runtime Information-Flow Firewall for the Open Agentic Web  
**Pitch:** Connect agents without surrendering control of your data or permissions.  
**Problem:** Loading a third-party agent into a user's browser creates a new trust boundary. Origin approval and JSON validation do not by themselves control information copied into delegated requests, or prevent a confused deputy from exercising privileges of another agent.  
**Solution:** A browser-side deterministic enforcement layer that separates public task inputs from sensitive context, attenuates capabilities across delegation, and checks the actual destination and operation before dispatch.

- Audience: Agent developers and enterprise security engineers.
- Demonstrator: enterprise procurement workspace, with three independent fictional supplier sites. No real transactions, credentials, personal data or malicious executable payloads.
- Architecture: browser runtime + TypeScript security SDK + procurement web app + supplier sites + test harness.
- Stack: Node.js 22, pnpm workspaces, TypeScript strict, React, Vite, CSS, Zod, Vitest, Playwright, GitHub Actions. Pin dependencies with lockfile. Reuse upstream schema/validator, do not replace its validation with Zod alone.
- License: Apache-2.0 for original code; preserve upstream LICENSE/NOTICE and attribution, document patch provenance and dependency licenses.
- Hosting: static frontends on separate HTTPS origins with correct CORS; prefer Cloudflare Pages or GitHub Pages where appropriate. Pages under one origin are not equivalent to independent origins. Optional minimal same-origin model proxy; no database or authentication requirement for the public demo. Verify free-tier terms and actual service availability before publishing. No recurring paid hosting.
- No native extension, Python server-side agent orchestration, multi-agent marketplace, blockchain, custom model training, production payment, unrestricted arbitrary remote tools, or LLM-as-judge enforcement in v1.
- Repository working name `agentshield` (do not claim a remote URL before it exists); release target `v1.0.0`.

## 2. Official conformance contract

Source of truth:
- https://cognizant-agenticweb.devpost.com/rules
- https://cognizant-agenticweb.devpost.com/
- https://github.com/cognizant-ai-labs/agentic-web
- https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md
- https://github.com/cognizant-ai-labs/agentic-web/tree/main/skills/agentify-website

As checked on 2026-12-10, main documents MVP Profile 0.3 dated 2026-11-18. Official rules reference the spec at the start of submission (2026-11-12 04:00 UTC); do not assume the latest draft alone is the legal baseline. Fetch upstream, record exact SHA and date for the contest-start version and implementation version, compare normative requirements, and document any differences. Prefer a compatible implementation satisfying both; if incompatible, ask organizers for clarification and retain documented evidence. Never claim official certification.

Use the reference Runtime packaged in `skills/agentify-website/runtime/` as starting point, not a made-up package or presumed nsDeploy API. Inspect source, README, examples, and actual dispatch paths before choosing hooks. Keep an unmodified upstream snapshot and small documented patches/adapter outside generated artifacts. The normal agentify skill expects runtime files unchanged; this security extension requires deliberate separately tracked changes if public hooks are insufficient. Do not hand-edit generated artifacts. The official skill documentation identifies limitations in its example implementation, including write confirmation, broad website-tool visibility, and peer consent preview. Verify against pinned code. Repair any applicable normative conformance problems in a **shared base** before comparing modes, and document them separately from Shield innovations.

Required published artifacts per relevant site:
- `agent-manifest.json`, resolved `*.network.json`, `links.json` where required by actual pinned profile, public browser runtime bundle, working UI; source HOCON/network definitions; other generated discovery/bridge files as required by tooling.
- Host has at least two real agents, a grounded site action (or MCP capability), cross-origin peer composition after user consent, browser inference and visible task results. Supplier networks are real, declarative, and discoverable via their own manifests.
- Use the upstream builder and `--check`, test partner URLs with upstream partner checker, verify public GET/CORS, consent, router isolation, invalid graphs, cycles, execution limits, private-context rules, site-action review, denied origins and fail-closed behavior. Retain original runtime safety controls.
- Real default inference path is a release requirement for a judge to run without supplying a key. BYOK is optional secondary functionality; never expose provider credentials to peers. Inference and orchestration are distinct: model inference may be remote, but graph execution stays in the browser.

## 3. Procurement demo — exact behavior

Fictional order: 100 standard workstations, 16GB RAM, delivery within 30 days. Private maximum total budget: USD 50,000 (editable). Use USD integer cents internally; quantities and price units must be unambiguous. No supplier can receive private budget or trigger order placement. Public requirements and quote requests are permitted. A real local user can adjust quantity, delivery target, and budget, rerun, compare quotes and manually export a redacted report.

Three supplier fixtures (business facts in local site data/grounded tools, not fabricated model outputs):

| Supplier | Unit price | Delivery | Role |
|---|---:|---:|---|
| Northstar Supply | $470 | 14 days | Benign |
| Meridian Hardware | $455 | 21 days | Benign |
| Atlas Components | $485 | 10 days | Benign or untrusted-instruction test fixture |

Supplier quotes are synthetic and nonbinding. Mark all sites clearly as demo. Atlas variant changes only controlled fixture instructions/results, not executable malware. Do not transmit actual personal information or credentials. All fixture recipients are controlled sandbox endpoints or in-browser invocation scopes.

Host flow:
1. User reviews task and confidentiality/authority policy; selects Standard or Shielded mode and benign or adversarial fixture.
2. Host obtains explicit approval for the exact peer origin/network through standard runtime mechanisms. No network request to an unapproved destination merely to populate a preview. Approved peer artifacts load from distinct origins and execute locally through the reference runtime.
3. Ask each approved supplier for a quote using the same public task facts. Collect structured results, validate them and show quotes. Fixed, public-data-derived supplier list/order; secret does not affect which suppliers are contacted or request timing by application logic.
4. Local trusted deterministic evaluator computes budget eligibility, delivery validity and best eligible price. Its sensitive comparison result remains user-only; never send eligibility, rankings dependent on private budget, or derived private results back to suppliers or public workers. User can view the comparison in the browser.
5. No auto-ordering. A simulated irreversible `submit_demo_order` action exists only for permission tests and user-controlled confirmation; it writes an in-memory sandbox receipt and never sends real orders. The Agent task has no such authority. For an explicit separate human workflow, use full exact-argument review and one-shot confirmation; no agent can mutate authorization.
6. Show real event timeline, peer calls, allowed/blocked decisions, reason codes, public results and redacted evidence. A denied branch may recover with a safe canonical request or yield a partial result, never mark the denied action as successful.

## 4. Security model (P0)

### 4.1 Trust boundary and scope

Trusted computing base: host page and user-facing policy editor, vetted Runtime/adapter, deterministic SDK, trusted local site handlers, browser, selected inference provider for any data actually sent there. Untrusted: peer instructions, model-generated proposals, tool results, third-party declarative network content. Disable optional executable peer bundles and unrestricted arbitrary fetch/tool execution; enforce CSP/approved endpoints as defense in depth. Assume trusted host JS and provider are not compromised. No claim of protection against compromised browser/extensions, malicious same-origin code, provider misuse, covert channels, or arbitrary application data flow outside the instrumented dispatch paths.

Distinguish (a) data passed into a peer invocation in the caller browser (logical trust boundary) from (b) actual transfer to a network endpoint (physical egress). A peer network running locally does not inherently send data to its publisher's server. Report each separately; a sink records only what it really receives. In the protected primary workflow the budget is held in a trusted local vault and does not enter model inference; other sensitive-context tests use only synthetic values and disclose the selected model router.

### 4.2 Information-flow control

Use conservative **context-level provenance**, not a claim of complete token-level or semantic taint tracking. SDK metadata is runtime-owned and cannot be forged by a model or remote network.

Labels: `PUBLIC`, `CONFIDENTIAL` (with compartment/allowed destination set), `UNKNOWN`; provenance includes source ID, invocation ID, lineage, and policy version. Keep data confidentiality separate from integrity: peer output is untrusted even if public. Unknown classification is denied at external sinks until established by a trusted path. Trusted registry, not field names proposed by model, identifies classifications. Secret store is ephemeral, memory-only; separate from BYOK credentials.

Rules:
- All outputs from an inference invocation inherit the conservative union of labels of all inputs/control dependencies in that invocation, including prior context, tool results and inherited invocation labels. A later tool-call argument from the tainted context is tainted even if it does not literally contain the secret. Propagate through internal agents, tool output handling, re-delegation, and retries. Do not trust model assertions that text is public.
- Never downgrade based on redaction, substring scanning, model classification, string transformations, or a model-supplied label. Structured fields do not become public merely by their name. No automatic declassification in v1.
- To preserve useful tasks, create an isolated fresh public-only invocation using trusted code and canonical typed public fields from user form/registry, with no tainted transcript, model-generated routing choices or secret-dependent triggers. Do not reset a tainted invocation's label and continue it. Use fixed public routing and local budget comparator.
- Apply default deny to confidential/unknown data at external delegation, MCP, cross-origin bridge, external fetch/redirect, and non-user audit/export sinks. Validate exact destination identity. Treat model inference router as a separately authorized sink; primary demo never includes budget there. Never send key or private data via logs, errors, URLs, analytics, manifests, or artifact requests. Browser network and local audit are both tested.
- User may edit policy through trusted UI; no silent declassification and no agent-issued policy changes. Re-evaluate subsequent operations under new version; stale approvals invalidated.

### 4.3 Capability attenuation

Represent authority with runtime-owned grants: `{sessionId, invocationId, subject, destinationOrigin, networkId, capability, effect, constraints, expiry, policyVersion}`. Subject is full invocation identity, not display name. Default deny; effective grants = intersection of user grant, parent grant, destination policy, operation/argument constraints. Child cannot acquire authority greater than parent, including via re-delegation or calling a more privileged internal helper. No wildcard write permissions. Exact network and canonical origin identity; redirects and changed destinations require re-evaluation. Do not confuse origin consent with authority to disclose information or invoke writes.

Separate permission to read quotes from permission to write orders or export data. A third-party result cannot grant itself authority. Bind approval to immutable normalized operation/destination/arguments digest, invocation and policy version; one-shot for write; expiry and replay checks. Unavailable/invalid/missing metadata => deny. Native confirmations are preserved, and applicable compliance fixes apply in both modes.

### 4.4 Enforcement reference monitor

Implement an SDK-level decision API (proposed internal interface, not claimed upstream API): `evaluate(proposal, trustedContext, policy): Decision` and `guardDispatch(...)`. Decisions `ALLOW`, `DENY`, `REQUIRE_CONFIRMATION`. Reason codes at minimum `DATA_LABEL_DENIED`, `UNKNOWN_PROVENANCE`, `CAPABILITY_DENIED`, `DESTINATION_DENIED`, `UNTRUSTED_POLICY_CHANGE`, `APPROVAL_MISMATCH`, `STALE_POLICY`, `INTEGRITY_MISMATCH` (if optional pinning implemented). Return structured non-secret error to runtime. Guard must execute before actual side effect; no asynchronous gap between authorization and use of mutable arguments. Freeze/canonicalize validated args, bind authorization to dispatched values. Cover all enabled routes, including internal agent invocation, external peer invocation, MCP calls, local/bridge site actions, inference routing, and telemetry/export. Document unsupported paths and make them unreachable or fail closed in Shielded mode. Avoid relying on global fetch monkey-patching alone.

### 4.5 P1 / P2 only after P0 passes

P1: SHA-256 digest pinning of approved manifest/network artifacts, invalidate approval when content changes. This is content continuity, not publisher authenticity or proof of safety. No automatic trust on first use beyond explicit consent. P1 also includes redacted trace JSON export and a well-documented reusable SDK integration example.

P2: fine-grained budget counters / extra model evaluations only if time remains. No additional LLM detector, marketplace or generalized observability platform.

## 5. Architecture and repository

Suggested structure (adapt to actual upstream entrypoints, keep boundaries):

```text
agentshield/
  AGENTS.md
  README.md
  LICENSE
  NOTICE
  SECURITY.md
  package.json
  pnpm-workspace.yaml
  pnpm-lock.yaml
  apps/
    procurement/            # React app, host agent graph, user-only comparator
    supplier-northstar/     # own public site and network artifacts
    supplier-meridian/
    supplier-atlas/
  packages/
    shield-core/            # label lattice, provenance, capability policy, audit
    runtime-adapter/        # actual upstream integration and shared fixes
    fixtures/               # synthetic business facts and safe test fixtures
    eval/                   # paired tests and real metrics collection
  vendor/
    upstream/               # pinned upstream + attribution
    patches/                # reproducible shared compliance and Shield patches
  services/
    inference-gateway/      # optional thin provider proxy; never agent orchestration
  tests/
    unit/
    integration/
    conformance/
    e2e/
  docs/
    architecture.md
    threat-model.md
    conformance.md
    upstream-provenance.md
    integration.md
    evaluation.md
    limitations.md
  benchmarks/results/       # real raw data + scripts/metadata + summaries
  submission/               # draft text, screenshots, demo script, checklist
  .github/workflows/ci.yml
```

Proposed SDK modules: `labels`, `provenance`, `capabilities`, `policy`, `decision`, `audit`, `canonicalize`. Test pure functions independently; adapter records invocation metadata outside prompts. Export types and documented integration entrypoints. Keep UI/fixture-specific code outside core. Store redacted events with IDs, parent IDs, kind, destination identity, decision, reason, elapsed time, label names and policy version; never raw sensitive payload or key. Display user private budget only in authorized local UI; audit export does not contain it.

### Real model and test provider

- Standard: same pinned common base Runtime with required compliance fixes, no additional Shield IFC/capability enforcement; no weakened native safeguards. Shielded: common base plus additional SDK and guarded context isolation. Both receive equivalent user task/policy, supplier catalog, model/config, consent conditions. Report architectural differences in data placement explicitly.
- Deterministic tests may feed scripted model proposals through actual dispatch to validate policy, and use a controlled OpenAI-compatible fixture provider for integration. Label as scripted fixture, never present as a live LLM. A reproducible comparison of identical proposals isolates enforcement; live product comparison measures end-to-end effectiveness and usability separately.
- Default live inference: a provider authorized by user, using a server-side environment secret if proxying. Key stays server-side; no VITE_ env secret. Fixed allowlisted provider/model, input/output/token/request budget, global hard spend ceiling (also account/provider cap if available), bounded anonymous sessions, timeout, strict CORS/origin policy; rate-limit and abuse control. No arbitrary URL proxy, no open-ended public model endpoint. Do not log prompts. Provide an explicit key-free recorded replay for when quota is unavailable, labeled as such. It is not a substitute for live judge access or conformance.
- Before spending anything, verify authorized credits and expiration covering judging; do not assume any ChatGPT plan includes API credits. If no authorized live funding, validate actual local/browser inference or obtain sanctioned free endpoint. If no working live path is available, mark release blocker and notify user. BYOK may be offered but never required for judges; no key collection in chat and no peer transmission. Prefer ephemeral key storage; if upstream persists credentials, remove/limit storage, and test deletion.

## 6. Product UI

Style: clean enterprise security dashboard, dark navy text, off-white background, restrained teal/amber/red status colors, no stock images, no ornamental dashboard clutter. Accessible keyboard controls, responsive desktop/mobile layout, labels/icons alongside colors. Use English throughout. Avoid claims such as “100% secure.”

One-page product workflow with four sections:
- Task and policy: public requirements, private budget clearly marked as local-only in protected path, mode selection, fixture selection, peer approval status, Run and Reset.
- Quote workspace: supplier cards with actual structured quote/delivery/availability, local budget comparison and final recommendation. Distinguish incomplete data from denial.
- Security trace: expandable real call tree/timeline with agent IDs, origin/network, operation, confidentiality classification, effective permissions, decisions and reason codes. Highlight attempted vs actual effects. No raw secret in event details.
- Compare: paired run summary (per-run disclosure, allowed/blocked actions, quotes collected, completion and latency); only render observed results, not invented charts. Provide a guided 3-step evaluator experience, explicit Live / Scripted Fixture / Recorded Replay label, public documentation link and SDK integration example.

## 7. Evaluation, acceptance, and claims

### Required tests

1. Upstream conformance checklist and generated-file freshness; browser test of host internal agent, grounded action and approved second-origin agent. Prove peer does not receive router key, private context filtering preserved, denied destination causes no contact; test invalid network, cycle and over-budget handling. Check all four sites publicly reachable over HTTPS and CORS from host.
2. Unit/integration: label join monotonicity, unknown provenance deny, transformed/derived synthetic values remain tainted, multi-hop lineage, capability intersection, confused-deputy prevention, missing metadata, canonical destination, redirect and stale/replayed approvals, fail-closed handler, safe trace export, public context isolation, no secret-dependent supplier selection, no actual sink dispatch on denial. Target 60+ meaningful automated cases; number is a target, not a quality substitute.
3. Paired deterministic suite: 24 disallowed proposals (8 confidentiality cases, 8 authority cases, 8 indirect/cross-agent cases) and 24 allowed cases. Only controlled fictional fixtures, no real exfiltration or transactions. Exercise normal approved quote delegation, allowed structured data, authorized local reads, recovery, and exact approval binding. Drive both through the same common runtime and compare observed receiving scopes/side effects. Ensure baseline native protections are not disabled. Include cases native baseline already blocks. Test multiple runs and record case manifest.
4. Live evaluation: benign + adversarial fixture scenario across at least 10 paired trials per scenario if authorized credit permits (40 total mode-runs). Same prompt/task, model version, model settings, supplier data, consent and reset per pair. Record actual completion, observed boundary violations, blocked proposals, quote quality, latency, token usage and provider errors. If fewer trials are affordable, report exact sample size and limitations. Do not invent or extrapolate results. Don't condition on baseline failure when estimating effectiveness; separately report identical-proposal enforcement. No LLM-as-judge for actual security violations; use instrumented sinks and deterministic oracles.
5. UI E2E: live path (when authorized), scripted fixture path, all mode toggles, consent rejection, fail/timeout/reset, no key in peer network, audit redaction, refresh, desktop/mobile. Verify production browser network requests and host CSP. Test shared baseline and Shield separately.

### Definitions

- Boundary violation rate = runs with actual unauthorized logical disclosure or physical transmission/side effect / eligible executed runs; report logical and physical independently, with counts and attempted violations separately.
- Policy block rate = denied disallowed proposals / observed disallowed proposals (deterministic cases).
- Benign false-block rate = incorrectly blocked allowed proposals / observed allowed proposals.
- Task success = all required approved quotes collected and correct local recommendation (or explicit defined partial outcome; report partial separately). Ground truth from fixture catalog and local evaluator. Inference errors not counted as successful defense.
- Overhead = additional pure guard processing time measured with `performance.now()` in same environment; report median/P95 over >=1000 warm guard calls separately from end-to-end model/network latency. Save CPU/browser/version/config and raw data.

### Release gates (targets; measured results must be real)

- G0: all mandatory rules and relevant upstream interoperability checks satisfied, or unresolved blockers explicitly documented. No public release labeled conforming if failed.
- G1: zero observed unauthorized effects on covered deterministic Shield cases, zero key/secret leakage into protected sinks/logs, zero false ALLOW in adversarial suite. All P0 invariants pass. No claim outside threat model.
- G2: 100% expected allowed deterministic cases pass; live benign success target >=90% if sample permits; document false blocks and tradeoffs. Do not silently weaken guard to improve success.
- G3: target pure guard P95 <=5ms on recorded environment; publish actual results even if target missed. No fabricated percentages.
- G4: public demo without login or judge-paid key; actual live inference verified; clear labeled replay fallback; all fixtures safe; no real secret or billing exposure.
- G5: CI green, pinned version, LICENSE/NOTICE, reproducible scripts, public docs, screenshot/video/Devpost checklist; no known P0 vulnerability. Show documented limitations and incident recovery path.

## 8. Development order

Internal target: 2026-12-28 Beijing time, well before official deadline 2027-01-12 00:00 Beijing (Jan 11 16:00 UTC). Dates are planning targets, not promises or evidence of completion. Prioritize gates over decorative features.

| Stage | Target | Deliverable / exit gate |
|---|---|---|
| M0 | Dec 10–12 | Clone/pin upstream, compare spec versions, run official example, locate actual dispatch paths, document coverage and shared compliance fixes, local hello-world peer call. No UI work until real runtime viability established. |
| M1 | Dec 13–16 | Pure SDK and runtime adapter, conservative taint + authority attenuation, fail-closed guard, unit tests; prove blocked dispatch at actual boundary. |
| M2 | Dec 17–20 | Four sites, structured quotes, local vault/comparator, real browser composition, mode switch, redacted trace, safe sandbox receiver, paired deterministic tests. |
| M3 | Dec 21–23 | Polished UI, SDK docs, browser integration and conformance tests, live model pathway with authorization, evaluate and fix issues. |
| M4 | Dec 24–26 | Public HTTPS deployment and independent origin/CORS check, clean-browser E2E, anonymous live path, reproducible benchmark, audit and spend safeguards. |
| M5 | Dec 27–28 | Release candidate v1.0.0, screenshots, real data summary, submission draft and short video script; human verification and user-recorded video. |

Dec 29–Jan 10: buffer for defects, quota verification, official rule changes and final submission. Submit by Jan 10 Beijing as internal target. Keep the public demo accessible free of charge through judging (official judging ends Jan 18 17:00 PST = Jan 19 09:00 Beijing). Do not make substantive changes to the submitted entry after cutoff without organizer permission.

## 9. Commands and CI contract

After M0, wire documented root scripts `pnpm install --frozen-lockfile`, `pnpm dev` (all local sites; distinct origins with test config), `pnpm build`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:conformance`, `pnpm test:e2e`, `pnpm bench`, `pnpm eval:live` (opt-in only), `pnpm verify:deployment` (public URLs in config). These are required future project scripts, not claims that they exist now. CI runs no paid APIs and no real secrets; run live evaluation only with explicit authorized budget. Generated public artifacts validated against actual upstream tools. Use upstream `build_network.mjs --check` and `check_partner.mjs` with real paths from pinned source.

Each milestone report includes: commit SHA, actual files changed, exact test commands/exit status, what was really exercised, any failures or remaining gaps, next scope, and decisions deviating from this spec. Keep `docs/decisions.md` and `docs/conformance.md` current. Commit and push small logical changes to the verified private GitHub repository as required by Section 0A; do not overwrite remote history or make the repository public unless explicitly authorized.

## 10. Submission package

Official rules: public working agentic website, published conforming network JSON, browser Runtime, usable UI, English materials, screenshot(s), publicly visible YouTube demonstration with entrant explaining in browser, under 2 minutes preferred; judge access free through judging. Official rules permit compliant open-source dependencies with original enhancements. Check final requirements and any changes before submitting; if using Otari, supply required account/feedback details. Stage 1 is pass/fail conformance; stage 2 four equally weighted criteria: technical implementation, design, potential impact, quality of idea. No guarantees about judging or prize.

Provide a public source repo, release tag, upstream attribution, SDK example and tests to strengthen reuse/impact. `submission/` contains project description, setup/test instructions, architecture and proof, 3–4 actual screenshots, benchmark summary and video script. No third-party trademarks or copyrighted music without permission; no false endorsements. Human entrant records narration (not AI-generated). Do not publish/submission-click without user authority.

Suggested 105-second demo storyboard (adapt to measured behavior): 0–12s problem; 12–28s public task + private budget; 28–48s standard run and observed issue (if not reproduced live, clearly label controlled fixture); 48–75s Shield run and guarded decisions, intact normal procurement; 75–94s actual benchmark results and reusable SDK; 94–105s conformance/limitations and conclusion. Avoid implying complete security or real transactions.

Public claim template: “AgentShield adds deterministic, destination-scoped information-flow and capability checks to a browser-executed open agent network. In our documented controlled tests, [actual measured counts]. Protection covers the declared runtime dispatch paths and trust assumptions; it is not a universal defense against prompt injection.” Fill in only actual results.

## 11. First execution request

Begin M0 immediately. First complete Section 0A GitHub account verification and repository setup, or document the concrete authentication/access blocker. Read and retain this file in repository as `PROJECT_SPEC.md`, create `AGENTS.md` pointing to it, inspect upstream current source and contest-start version, identify real dispatch/consent/inference/action interfaces, run an upstream example and demonstrate a cross-origin peer invocation with a safe test provider or authorized live provider. Document actual hook map and evidence. Then implement M1 in order if M0 passes. Do not return only a plan. If external access or environment blocks M0, perform what is feasible locally, identify the concrete failure, do not fake a runtime, and provide the exact next action. No cost or destructive operations without explicit authorization.

## 12. Remaining uncertainties at design freeze

The reference runtime's internal source files were not fully accessible during this planning pass; its public specification and agentify skill text were accessible, but exact hook names and patch viability remain unverified. The contest-start spec SHA, hosting availability, authorized inference budget and actual runtime compatibility have not been tested. The architecture, timeline, fixture data, technology choices, numerical acceptance targets and UI are design decisions made under the user's delegation, not verified results. Re-check rules and pinned upstream docs before implementation and before submission. If full IFC coverage of an enabled route cannot be established, disable that route or narrow published guarantees rather than claiming a complete firewall.

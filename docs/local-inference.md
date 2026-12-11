# Local model gateway

The buyer uses the official browser runtime to build a procurement request. The gateway on the buyer's origin can send one bounded completion request to an operator-controlled llama.cpp server. The gateway uses process memory for its session table, usage counters and any server-supplied credential. It writes neither prompts nor credentials to disk. The local llama.cpp transport was exercised with a controlled HTTP receiver. The separate hosted DeepSeek profile was verified with [actual model runs](deepseek-evaluation.md).

## Supported configuration

| Control | Enforced value |
| --- | --- |
| Buyer origin and gateway host | `http://localhost:4173` |
| Provider route and model alias | `http://127.0.0.1:8088/v1/chat/completions`, `qwen2.5-7b-instruct` |
| Provider cost ceiling | USD 0 in external API charges, using an authorized, locally loaded model |
| Admission | Operator switch, same-origin JSON POST, exact Host, verified session and same-site browser request |
| Session scope | Random HttpOnly, SameSite=Strict, host-only cookie scoped to `/v1/`, four-minute expiry |
| Request budgets | 24 calls per session, 96 per rolling hour globally, eight new sessions per rolling hour |
| Concurrency | One active call per session, two globally |
| Size and time | 32 KiB request and response limits, 12 seconds per call or remaining session lifetime |
| Token bounds | 512 output tokens, 16,000 reserved units per call and 180,000 per session; conservative byte estimate with template margin, charged before dispatch |

The gateway accepts only the fixed published procurement profiles, a typed public task and validated structured tool results. It canonicalizes tool-call IDs and projects history to an allowlist. It discards arbitrary assistant commentary and provider metadata. It returns fixed error codes. It refuses redirected requests. Browser session cookies stay at the buyer and any provider credential is attached at the gateway process. Both requested inference mode and actual evidence source are recorded independently. [Gateway](../services/inference-gateway/gateway.mjs) · [Request grammar](../services/inference-gateway/profile.mjs) · [HTTP tests](../tests/m3/gateway.test.mjs)

## Operator runbook

The local llama.cpp option needs an explicitly authorized machine with an approved Qwen2.5-7B-Instruct GGUF file and a tool-calling llama.cpp build. The owner supplies the allowed operating period and permits the benchmark workload on that machine. Keep the provider on loopback and load the nominated weights locally. The fixed local URL assumes a trusted local process. A forwarding service would invalidate the zero-charge assumption. Provisioning a public endpoint requires a separate deployment review.

1. Build the pinned workspace as described in the README. Leave the fixture socket (4177) and buyer/supplier ports (4173–4176) available.
2. In the operator environment, set `AGENTSHIELD_LOCAL_MODEL_FILE` to the approved GGUF's existing path, `AGENTSHIELD_LLAMA_VERSION` to the actual llama.cpp build identifier, and `AGENTSHIELD_LOCAL_INFERENCE` to `authorized`. The gateway reads these settings from the process environment. The checked-in example file is a list of variables. If the local server requires a credential, supply its matching value to `AGENTSHIELD_LOCAL_PROVIDER_KEY` through the host secret store.
3. Start the approved server bound to `127.0.0.1:8088` with alias `qwen2.5-7b-instruct`, a tool-capable chat template, sufficient context and prompt logging disabled. Inspect the installed build's options. Record that build and the actual weights used by this process. [llama.cpp server documentation](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
4. For an interactive run, start `pnpm dev` and open the buyer. An enabled gateway selects Live on first load. The operator configuration indicates availability. Successful completions, quotes and observed effects determine acceptance. Choosing Scripted Fixture or Recorded Replay is explicit.
5. For paired evaluation, stop the interactive workspace, keep the local model running and execute `pnpm eval:live --execute`. The evaluator starts its own buyer workspace, hashes the model file, starts a fresh browser page per trial and alternates mode order between pairs. The default target is ten pairs per scenario. To run a smaller authorized sample, set `AGENTSHIELD_LIVE_PAIRS` to an integer from 1 to 10. The driver paces trials against the rolling hourly budget. Timeouts, quotas or an unavailable model can yield a partial sample.
6. Review `benchmarks/results/m3/live-<timestamp>.json`. The report is written after each attempted run. It includes the model-file digest, build identifier, checkout, mode, scenario, completion, grounded quotes, correct local ranking, observed boundary effects, denials, request counts, reported tokens, HTTP errors and elapsed time. Inspect errors and incomplete pairs before reporting a sample size. For interactive use, disable the operator switch and restart the workspace when the authorized window ends.

`pnpm eval:live` without prerequisites exits before opening a browser, reading weights or contacting inference. CI runs the gateway and browser against a controlled HTTP provider. Actual llama.cpp model weights, throughput and output quality remain unverified. Single-process quotas reset on restart. The local configuration assumes a trusted operator and a single workspace instance. A public deployment needs shared durable metering, TLS, abuse controls and authorized provider availability through judging.

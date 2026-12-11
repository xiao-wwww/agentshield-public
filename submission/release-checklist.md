# Version 1.0.0 release and entry checklist

## Candidate evidence

| Item | Record |
| --- | --- |
| Baseline and scope | Development starts at `m4`, commit `c8931bf50ebecc36794dcfa84015308c70abdf25`. Version 1.0.0 covers the buyer, three suppliers and two reusable SDK packages. [Release notes](release-notes.md) |
| Security, attribution and privacy | Reachable repository history, model gateway, public assets and lockfile reviewed. One historical contributor email requires the owner's publication decision. [Audit and limitations](../docs/m5-audit.md) |
| Working hosted entry | Anonymous buyer, three official partner checks, both scripted procurement modes, labeled Live and Recorded Replay. [Public browser evidence](../benchmarks/results/m5/public-scripted.json) |
| Claim verification | Receiver-based deterministic tests, real DeepSeek matched runs and public acceptance have separate denominators. [Judge’s proof guide](proof.md) |
| Presentation | Chrome or Edge guidance on the home screen and entry. Four genuine PNGs, captions, English entry copy and a timed human narration script. [Entry and images](README.md) · [Video](video.md) |
| Version control | CI for the private branch and exact main revision. Retrieve the immutable main SHA from the dereferenced `v1.0.0` tag. The private release draft carries the final scan and CI attestation. Milestone PR and CI (private development record) |

## Owner actions

- **Source and release.** Review the Git privacy finding first. A historical Git identity uses an email other than a GitHub noreply address. Publishing the existing history makes that address available to anyone. Git hosting and deployment identifiers and synthetic benchmark data also become public. Decide whether to accept disclosure or request a separate publication approach. Give explicit approval before changing visibility or publishing the GitHub release. Once approved, verify the source, license, notices, tag and release while signed out. The private Windows runner accepts only a reviewed private-repository job. Keep it off public pull requests.
- **Entrant video.** Record the actual browser demonstration and explain it in your own English voice. Export roughly 105 seconds, upload it to public YouTube, and open it signed out. Use your own footage and audio and confirm rights to any additions. [Script](video.md)
- **Devpost.** Check entrant/team eligibility, ownership, rules and submission fields while signed into the entrant account. Add the entry text, the four PNGs, public demo, public video and source link once available. Test the links signed out, submit personally and retain the receipt. Otari was not used. The internal target is January 10 Beijing time. The published cutoff is January 11, 2027 at 08:00 PST (16:00 UTC, January 12 at 00:00 Beijing). Recheck the official clock before submission. [Official rules](https://cognizant-agenticweb.devpost.com/rules)
- **Judging.** Keep the project freely accessible. Before enabling judge-funded Live, recheck funded balance, tariff and official dates, then explicitly authorize the server-side judging switch. The CNY 30 pool stays locked during M5. The configured window is January 11 at 18:00 UTC through January 19 at 01:00 UTC (January 12 at 02:00 through January 19 at 09:00 Beijing). Monitor the aggregate ledger, health and Free quotas during judging. If pricing or availability changes, follow the emergency stop and recovery procedure. [Operator instructions](../docs/m4-operations.md)

The release preparation does not register an entrant, upload a video, submit Devpost, publish an npm package or enable the judging pool.

## v1.0.1 candidate gates

Obtain independent review of the hardening branch. Recheck the four production partner URLs after an authorized deployment. Use the separate public-source rehearsal and obtain owner approval for identity, new source publication and the hosted CI check. [Review](../REVIEW_TRIAGE.md) · [Public-source procedure](../docs/public-source-review.md)

# Upstream provenance

The reference implementation is the browser runtime distributed by Cognizant AI Labs in the Agentify Website skill. The GitHub repository and Devpost rules were retrieved on December 10, 2026.

| Role | Repository commit | Commit time (UTC) | Profile | Spec Git blob |
| --- | --- | --- | --- | --- |
| Submission-start baseline | [e4a8727d5c6807233b8976f28494bbdac7bc1c6e](https://github.com/cognizant-ai-labs/agentic-web/tree/e4a8727d5c6807233b8976f28494bbdac7bc1c6e) | 2026-11-12 03:57:53 | 0.2, November 6 | 7a09be795cc3eee47f601f1a6bc7dc26d408f7a9 |
| Implementation baseline | [7d99d6361743812963d071c65705a151e1e09293](https://github.com/cognizant-ai-labs/agentic-web/tree/7d99d6361743812963d071c65705a151e1e09293) | 2026-12-10 05:56:09 | 0.3, November 18 | b72fcdf433e323e30a6052e9e0c0718b835672c1 |

Section 4 of the contest rules refers to the version published at the start of submissions. Section 1 places that at 20:00 Pacific on November 11, or 04:00 UTC on November 12. The baseline above is the latest mainline commit preceding that time. A fresh public clone, first-parent history and GitHub's commits endpoint independently returned the same commits. [Contest rules](https://cognizant-agenticweb.devpost.com/rules)

The profile document changes five lines between these commits. Two links changed, one space was restored after the keyword MAY, a repeated result-return heading was corrected, and the version and date changed. The comparison found no change to the required runtime behaviors. This finding covers the profile document. Runtime, discovery tooling and examples changed substantially across the same interval. [Compare the profiles](https://github.com/cognizant-ai-labs/agentic-web/compare/e4a8727d5c6807233b8976f28494bbdac7bc1c6e...7d99d6361743812963d071c65705a151e1e09293)

The implemented reference comes from skills/agentify-website/runtime. Its Git tree ID is 3a78dc7cecda640cbff6e52bb2d49e1558c14bdb. The upstream runtime README traces it to nsdeploy revision 53a787c with subsequent Agentify Website changes. The repository LICENSE and runtime/LICENSE.txt carry Apache-2.0. The generated runner includes embedded third-party notices. Keep those files intact. [Runtime README and sources](https://github.com/cognizant-ai-labs/agentic-web/tree/7d99d6361743812963d071c65705a151e1e09293/skills/agentify-website/runtime)

## Redistribution inventory

| Material | License and provenance observed in the checkout |
| --- | --- |
| Repository and runtime | The root license includes the Apache-2.0 terms and application appendix. The runtime copy includes the same terms through the end of section 9. Their Git blobs are `261eeb9e9f8b2b4b0d119366dda99c6fd7d35c64` and `d9a10c0d8e868ebf8da0b3dc95bb0be634c34bfe`. The pinned tree contains no standalone upstream NOTICE. Preserve both license files and change notices wherever the corresponding source is redistributed. [Repository license](https://github.com/cognizant-ai-labs/agentic-web/blob/7d99d6361743812963d071c65705a151e1e09293/LICENSE) · [Runtime license](https://github.com/cognizant-ai-labs/agentic-web/blob/7d99d6361743812963d071c65705a151e1e09293/skills/agentify-website/runtime/LICENSE.txt) |
| Generated runtime files | The graph, validation and private-context modules identify their neuro-san Python sources and nsxc transpiler. The bundled runner includes MIT notices for JSON-Patch and js-sha256. Keep the generated files intact, record any changes in separately maintained adapters or patches, and reconcile notices for all dependencies actually distributed before release. [Generated assets](https://github.com/cognizant-ai-labs/agentic-web/tree/7d99d6361743812963d071c65705a151e1e09293/skills/agentify-website/runtime/generated) |
| Upstream example fonts | The reference examples include Fredoka and Nunito under the SIL Open Font License 1.1. Retain each font's accompanying license wherever the font ships. [Example font notices](https://github.com/cognizant-ai-labs/agentic-web/tree/7d99d6361743812963d071c65705a151e1e09293/examples/guesthouse_agentified/fonts) |

AgentShield applies Apache-2.0 to its own original work. The inventory above covers the pinned reference source. The complete product dependency inventory is a release gate.

## Reproduce the comparison

In a fresh clone of the official repository, run the following commands.

~~~sh
git rev-list --first-parent -1 --before=2026-11-12T04:00:00Z 7d99d6361743812963d071c65705a151e1e09293
git diff --numstat e4a8727d5c6807233b8976f28494bbdac7bc1c6e 7d99d6361743812963d071c65705a151e1e09293 -- docs/worldwide_agentic_web_mvp_spec.md
git diff e4a8727d5c6807233b8976f28494bbdac7bc1c6e 7d99d6361743812963d071c65705a151e1e09293 -- docs/worldwide_agentic_web_mvp_spec.md
git rev-parse 7d99d6361743812963d071c65705a151e1e09293:skills/agentify-website/runtime
~~~

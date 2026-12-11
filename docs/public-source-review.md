# Public source and CI

The public repository started at an independent root commit from the reviewed source and a narrowly scoped release acceptance fix. The original private history, milestones and historical email identities remain in the original repository. All new public commits use the owner's GitHub noreply address. [Source](https://github.com/xiao-wwww/agentshield-public) · [Release provenance](../submission/release-notes.md)

The export preserved the upstream Git link, license, third-party notices and frozen specification. Signed-out cloning and submodule initialization resolved the pinned runtime. Private run links were removed from the public documentation. [Upstream provenance](upstream-provenance.md) · [License](../LICENSE) · [Notices](../NOTICE)

Public CI uses GitHub-hosted Windows and read-only repository access. At publication review the public repository had zero self-hosted runners, zero Actions secrets and zero environments. Its checkout does not persist credentials. The provider key remains in the deployed buyer's cloud secret. [Hosted CI](https://github.com/xiao-wwww/agentshield-public/actions/runs/48755239395) · [Security reporting](../SECURITY.md)

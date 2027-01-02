# Architecture decision records

Decisions that are hard to reverse, surprising without context, and the result of a real trade-off. The ADRs summarize decisions already fixed by the [architecture docs](../architecture/overview.md), the [standards](../standards/README.md) and the [research](../research/README.md); the architecture doc named in each ADR holds the detail. Terms follow [GLOSSARY.md](../../GLOSSARY.md).

## Index

| #    | Title                                                                                                                                                  | Status   | Spec                                |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- | ----------------------------------- |
| 0000 | [ADR template](0000-template.md)                                                                                                                       | Accepted | S16 (Standard v2 spec)              |
| 0001 | [Capabilities instead of fixed categories](0001-capabilities-instead-of-fixed-categories.md)                                                           | Accepted | S5, S2                              |
| 0002 | [Modules integrate through versioned extension points and declarative ops (no inverse ops)](0002-extension-points-and-declarative-ops.md)              | Accepted | S2, S3, S5                          |
| 0003 | [`remove` re-renders without the module and 3-way merges](0003-remove-by-rerender-and-three-way-merge.md)                                              | Accepted | S6, S7                              |
| 0004 | [Own registry protocol with a shadcn adapter and integrity hashes](0004-own-registry-protocol-with-shadcn-adapter.md)                                  | Accepted | S12, S7                             |
| 0005 | [Layout is optional and logical targets decouple modules from paths](0005-optional-layout-and-logical-targets.md)                                      | Accepted | S4                                  |
| 0006 | [Bun-only](0006-bun-only.md)                                                                                                                           | Accepted | S11, S8                             |
| 0007 | [Ranges + lockfile by default with toolchain pin groups](0007-ranges-and-lockfile-with-toolchain-pin-groups.md)                                        | Accepted | S8                                  |
| 0008 | [Oxc as default tooling with a full-rule ESLint companion](0008-oxc-default-with-eslint-companion.md)                                                  | Accepted | S14                                 |
| 0009 | [One Zod schema drives CLI, prompts and MCP, with trpc-cli behind an own command layer](0009-one-zod-schema-for-all-interfaces.md)                     | Accepted | S10, S9                             |
| 0010 | [Locate-and-splice edit engine, magicast only for config objects](0010-locate-and-splice-edit-engine.md)                                               | Accepted | S3                                  |
| 0011 | [File ownership modes and per-file hashes](0011-file-ownership-modes-and-per-file-hashes.md)                                                           | Accepted | S7                                  |
| 0012 | [Deterministic generation and atomic writes](0012-deterministic-generation-and-atomic-writes.md)                                                       | Accepted | S3                                  |
| 0013 | [No telemetry in v1](0013-no-telemetry-in-v1.md)                                                                                                       | Accepted | S11                                 |
| 0014 | [Extension point anchors are identifier names](0014-extension-point-anchors-are-identifier-names.md)                                                   | Accepted | S12 (core spec)                     |
| 0015 | [Lifecycle outcomes are error codes with data](0015-lifecycle-outcomes-are-error-codes-with-data.md)                                                   | Accepted | S3 (phase 4a spec)                  |
| 0016 | [Update moves a Project between Releases](0016-update-moves-a-project-between-releases.md)                                                             | Accepted | S6, S7 (phase 4b spec)              |
| 0017 | [Remote Registries serve the local layout, trust is recorded per user and per Project](0017-remote-registries-over-the-local-layout.md)                | Accepted | S6 to S13 (phase 5a spec)           |
| 0018 | [shadcn items become declarative Adapted Modules with a synthetic version and a mandatory cache](0018-shadcn-items-are-adapted-modules.md)             | Accepted | S1 to S15 (phase 5b spec)           |
| 0019 | [MCP tools take an explicit variant of the command schema and session-scoped plan ids](0019-mcp-tools-take-an-explicit-schema-and-session-plan-ids.md) | Accepted | S1 to S12 (phase 6a spec)           |
| 0020 | [Agent files are Region files, merged by Region and owned in part by aokit](0020-agent-files-are-region-files-merged-by-region.md)                     | Accepted | S1 to S13 (phase 6b spec)           |
| 0021 | [Layout migration pairs files by Provenance and moves seed files as they are](0021-layout-migration-pairs-files-by-provenance.md)                      | Accepted | S1 to S8 (phase 8 spec)             |
| 0022 | [The aokit repo configures Oxlint and Knip in TypeScript and JSONC, generated Projects keep JSON](0022-repo-lint-config-is-typescript.md)              | Accepted | S16 (cross-repo practices spec)     |
| 0023 | [The brand kit lives in docs/brand and its rasters are generated](0023-brand-kit-in-docs-brand.md)                                                     | Accepted | S1 to S10 (brand kit spec)          |
| 0024 | [Pending Modules, Catalog fragments and explicit Release cuts](0024-pending-modules-catalog-fragments-and-release-cuts.md)                             | Accepted | S2, S4, S18 (Module expansion spec) |
| 0025 | [Manifest env schemas feed env.server and env.client](0025-manifest-env-schemas-feed-t3-env.md)                                                        | Accepted | S6 (Module expansion spec)          |
| 0026 | [Registry Releases are dated, CLI versions are semver](0026-registry-releases-are-dated-cli-versions-are-semver.md)                                    | Accepted | S1, S2 (Release spec)               |
| 0027 | [The Module SDK is published](0027-module-sdk-is-published.md)                                                                                         | Accepted | S6 (Public-use spec)                |
| 0028 | [The coverage gate checks the All files figure](0028-coverage-gate-on-the-all-files-figure.md)                                                         | Accepted | S22 (Readiness spec)                |
| 0029 | [aokit adopts the cross-repo standard v1](0029-adopt-cross-repo-standard-v1.md)                                                                        | Accepted | S1 to S8 (Standard v1 spec)         |
| 0030 | [develop is the trunk](0030-develop-is-the-trunk.md)                                                                                                   | Accepted | S1 to S6 (Develop trunk spec)       |
| 0031 | [Capability guards and Answers in Op values](0031-capability-guards-and-answers-in-op-values.md)                                                       | Accepted | S1, S2, S27 (Correctness spec)      |
| 0032 | [Trunk is a shared Module Answer](0032-trunk-is-a-shared-module-answer.md)                                                                             | Accepted | S14, S15, S27 (Correctness spec)    |
| 0033 | [Next request pipeline Extension points](0033-next-request-pipeline-extension-points.md)                                                               | Accepted | S2, S3, S4 (Next stack parity spec) |
| 0034 | [Agent files have a context budget and point to installed docs](0034-agent-context-budget-and-docs-pointers.md)                                        | Accepted | S1, S2, S3 (Agent base spec)        |
| 0035 | [Test layers are named by file suffix](0035-test-layers-are-named-by-file-suffix.md)                                                                   | Accepted | S23 (Agent base spec)               |
| 0036 | [`check`, `fix` and `ci:local` are composed from Module scripts](0036-root-scripts-are-composed-from-module-scripts.md)                                | Accepted | S24, S25 (Agent base spec)          |

## Format

One file per decision, named `NNNN-kebab-title.md`, numbered in order and never renumbered. Every ADR has:

- A header: `Status:` (with date), `Spec:` (the S# of AO-2673 it comes from) and `Architecture:` (the doc, with anchors, that details it).
- **Context**: the forces and why the question is hard.
- **Decision**: what is decided, in the present tense.
- **Consequences**: what becomes easier, harder or fixed.
- **Alternatives considered**: what was rejected and why.

An ADR that replaces or changes another records it in the header with `Supersedes: NNNN` or `Amends: NNNN`, and the other ADR records the reverse with `Superseded by: NNNN` or `Amended by: NNNN`. A test fails when either side is missing. The Status column of the index must equal the ADR's `Status:` word (the date is not part of it).

ADRs are living, as in [docs and emet](../standards/docs-and-emet.md#living-adrs). A decision that changes is revised in place and gains a `Revised: YYYY-MM-DD — reason` line under `Status:` with the date and a one-line reason (a comma may replace the dash). A test fails when a `Revised:` line is malformed or when an ADR notes a revision without one. New ADRs start from [the template](0000-template.md). The original text is not deleted, and a reversed decision says so in its Decision section. The index must list every ADR file, and every listed file must exist.
| 0037 | [lefthook is the default Git hooks provider](0037-lefthook-is-the-default-hooks-provider.md) | Accepted | S1, S2, S3, S5 (Git hooks spec) |
| 0038 | [tsrs is an opt-in type-aware backend](0038-tsrs-is-an-opt-in-type-aware-backend.md) | Accepted | S6 (Git hooks spec) |

# Documentation index

Every Markdown file under `docs/` has a row here; a test fails when one is missing. Terms follow [GLOSSARY.md](../GLOSSARY.md).

## Overview

| Doc                                  | Title         |
| ------------------------------------ | ------------- |
| [development.md](development.md)     | Development   |
| [stability.md](stability.md)         | Stability     |
| [configuration.md](configuration.md) | Configuration |
| [CHANGELOG.md](../CHANGELOG.md)      | Changelog     |

## Guides

| Doc                                                        | Title              |
| ---------------------------------------------------------- | ------------------ |
| [guide/getting-started.md](guide/getting-started.md)       | Getting started    |
| [guide/writing-modules.md](guide/writing-modules.md)       | Writing a Module   |
| [guide/hosting-a-registry.md](guide/hosting-a-registry.md) | Hosting a Registry |

## How-to guides

| Doc                                                          | Title                         |
| ------------------------------------------------------------ | ----------------------------- |
| [how-to/README.md](how-to/README.md)                         | How-to guides                 |
| [how-to/cut-a-release.md](how-to/cut-a-release.md)           | Cut a release                 |
| [how-to/run-agent-evals.md](how-to/run-agent-evals.md)       | Run agent evals               |
| [how-to/switch-to-lefthook.md](how-to/switch-to-lefthook.md) | Switch from Husky to lefthook |

## Reference

| Doc                                                    | Title           |
| ------------------------------------------------------ | --------------- |
| [reference/cli.md](reference/cli.md)                   | CLI reference   |
| [reference/dependencies.md](reference/dependencies.md) | Dependencies    |
| [security.md](security.md)                             | Security model  |
| [troubleshooting.md](troubleshooting.md)               | Troubleshooting |

## Architecture

| Doc                                                                | Title                             |
| ------------------------------------------------------------------ | --------------------------------- |
| [architecture/capabilities.md](architecture/capabilities.md)       | Capabilities                      |
| [architecture/cli-ux.md](architecture/cli-ux.md)                   | CLI UX                            |
| [architecture/distribution.md](architecture/distribution.md)       | Distribution                      |
| [architecture/engine.md](architecture/engine.md)                   | Engine                            |
| [architecture/interfaces.md](architecture/interfaces.md)           | Interfaces                        |
| [architecture/layouts.md](architecture/layouts.md)                 | Layouts                           |
| [architecture/lifecycle.md](architecture/lifecycle.md)             | Lifecycle                         |
| [architecture/lockfile.md](architecture/lockfile.md)               | Lockfile and state                |
| [architecture/module-catalog.md](architecture/module-catalog.md)   | Module catalog (shipped Modules)  |
| [architecture/module-contract.md](architecture/module-contract.md) | Module contract                   |
| [architecture/overview.md](architecture/overview.md)               | Architecture overview             |
| [architecture/registry.md](architecture/registry.md)               | Registry protocol and trust model |
| [architecture/versions.md](architecture/versions.md)               | Dependency versions               |

## Architecture decision records

| Doc                                                                                                                                      | Title                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| [adr/README.md](adr/README.md)                                                                                                           | Architecture decision records                                                                         |
| [adr/0000-template.md](adr/0000-template.md)                                                                                             | ADR template                                                                                          |
| [adr/0001-capabilities-instead-of-fixed-categories.md](adr/0001-capabilities-instead-of-fixed-categories.md)                             | 0001. Capabilities instead of fixed categories                                                        |
| [adr/0002-extension-points-and-declarative-ops.md](adr/0002-extension-points-and-declarative-ops.md)                                     | 0002. Modules integrate through versioned extension points and declarative ops (no inverse ops)       |
| [adr/0003-remove-by-rerender-and-three-way-merge.md](adr/0003-remove-by-rerender-and-three-way-merge.md)                                 | 0003. `remove` re-renders without the module and 3-way merges                                         |
| [adr/0004-own-registry-protocol-with-shadcn-adapter.md](adr/0004-own-registry-protocol-with-shadcn-adapter.md)                           | 0004. Own registry protocol with a shadcn adapter and integrity hashes                                |
| [adr/0005-optional-layout-and-logical-targets.md](adr/0005-optional-layout-and-logical-targets.md)                                       | 0005. Layout is optional and logical targets decouple modules from paths                              |
| [adr/0006-bun-only.md](adr/0006-bun-only.md)                                                                                             | 0006. Bun-only                                                                                        |
| [adr/0007-ranges-and-lockfile-with-toolchain-pin-groups.md](adr/0007-ranges-and-lockfile-with-toolchain-pin-groups.md)                   | 0007. Ranges + lockfile by default with toolchain pin groups                                          |
| [adr/0008-oxc-default-with-eslint-companion.md](adr/0008-oxc-default-with-eslint-companion.md)                                           | 0008. Oxc as default tooling with a full-rule ESLint companion                                        |
| [adr/0009-one-zod-schema-for-all-interfaces.md](adr/0009-one-zod-schema-for-all-interfaces.md)                                           | 0009. One Zod schema drives CLI, prompts and MCP, with trpc-cli behind an own command layer           |
| [adr/0010-locate-and-splice-edit-engine.md](adr/0010-locate-and-splice-edit-engine.md)                                                   | 0010. Locate-and-splice edit engine, magicast only for config objects                                 |
| [adr/0011-file-ownership-modes-and-per-file-hashes.md](adr/0011-file-ownership-modes-and-per-file-hashes.md)                             | 0011. File ownership modes and per-file hashes                                                        |
| [adr/0012-deterministic-generation-and-atomic-writes.md](adr/0012-deterministic-generation-and-atomic-writes.md)                         | 0012. Deterministic generation and atomic writes                                                      |
| [adr/0013-no-telemetry-in-v1.md](adr/0013-no-telemetry-in-v1.md)                                                                         | 0013. No telemetry in v1                                                                              |
| [adr/0014-extension-point-anchors-are-identifier-names.md](adr/0014-extension-point-anchors-are-identifier-names.md)                     | 0014. Extension point anchors are identifier names                                                    |
| [adr/0015-lifecycle-outcomes-are-error-codes-with-data.md](adr/0015-lifecycle-outcomes-are-error-codes-with-data.md)                     | 0015. Lifecycle outcomes are error codes with data                                                    |
| [adr/0016-update-moves-a-project-between-releases.md](adr/0016-update-moves-a-project-between-releases.md)                               | 0016. Update moves a Project between Releases                                                         |
| [adr/0017-remote-registries-over-the-local-layout.md](adr/0017-remote-registries-over-the-local-layout.md)                               | 0017. Remote Registries serve the local layout, trust is recorded per user and per Project            |
| [adr/0018-shadcn-items-are-adapted-modules.md](adr/0018-shadcn-items-are-adapted-modules.md)                                             | 0018. shadcn items become declarative Adapted Modules with a synthetic version and a mandatory cache  |
| [adr/0019-mcp-tools-take-an-explicit-schema-and-session-plan-ids.md](adr/0019-mcp-tools-take-an-explicit-schema-and-session-plan-ids.md) | 0019. MCP tools take an explicit variant of the command schema and session-scoped plan ids            |
| [adr/0020-agent-files-are-region-files-merged-by-region.md](adr/0020-agent-files-are-region-files-merged-by-region.md)                   | 0020. Agent files are Region files, merged by Region and owned in part by aokit                       |
| [adr/0021-layout-migration-pairs-files-by-provenance.md](adr/0021-layout-migration-pairs-files-by-provenance.md)                         | 0021. Layout migration pairs files by Provenance and moves seed files as they are                     |
| [adr/0022-repo-lint-config-is-typescript.md](adr/0022-repo-lint-config-is-typescript.md)                                                 | 0022. The aokit repo configures Oxlint and Knip in TypeScript and JSONC, generated Projects keep JSON |
| [adr/0023-brand-kit-in-docs-brand.md](adr/0023-brand-kit-in-docs-brand.md)                                                               | 0023. The brand kit lives in docs/brand and its rasters are generated                                 |
| [adr/0024-pending-modules-catalog-fragments-and-release-cuts.md](adr/0024-pending-modules-catalog-fragments-and-release-cuts.md)         | 0024. Pending Modules, Catalog fragments and explicit Release cuts                                    |
| [adr/0025-manifest-env-schemas-feed-t3-env.md](adr/0025-manifest-env-schemas-feed-t3-env.md)                                             | 0025. Manifest env schemas feed env.server and env.client                                             |
| [adr/0026-registry-releases-are-dated-cli-versions-are-semver.md](adr/0026-registry-releases-are-dated-cli-versions-are-semver.md)       | 0026. Registry Releases are dated, CLI versions are semver                                            |
| [adr/0027-module-sdk-is-published.md](adr/0027-module-sdk-is-published.md)                                                               | 0027. The Module SDK is published                                                                     |
| [adr/0028-coverage-gate-on-the-all-files-figure.md](adr/0028-coverage-gate-on-the-all-files-figure.md)                                   | 0028. The coverage gate checks the All files figure                                                   |
| [adr/0029-adopt-cross-repo-standard-v1.md](adr/0029-adopt-cross-repo-standard-v1.md)                                                     | 0029. aokit adopts the cross-repo standard v1                                                         |
| [adr/0030-develop-is-the-trunk.md](adr/0030-develop-is-the-trunk.md)                                                                     | 0030. develop is the trunk                                                                            |
| [adr/0031-capability-guards-and-answers-in-op-values.md](adr/0031-capability-guards-and-answers-in-op-values.md)                         | 0031. Capability guards and Answers in Op values                                                      |
| [adr/0032-trunk-is-a-shared-module-answer.md](adr/0032-trunk-is-a-shared-module-answer.md)                                               | 0032. Trunk is a shared Module Answer                                                                 |
| [adr/0033-next-request-pipeline-extension-points.md](adr/0033-next-request-pipeline-extension-points.md)                                 | 0033. Next request pipeline Extension points                                                          |
| [adr/0034-agent-context-budget-and-docs-pointers.md](adr/0034-agent-context-budget-and-docs-pointers.md)                                 | 0034. Agent files have a context budget and point to installed docs                                   |
| [adr/0035-test-layers-are-named-by-file-suffix.md](adr/0035-test-layers-are-named-by-file-suffix.md)                                     | 0035. Test layers are named by file suffix                                                            |
| [adr/0036-root-scripts-are-composed-from-module-scripts.md](adr/0036-root-scripts-are-composed-from-module-scripts.md)                   | 0036. `check`, `fix` and `ci:local` are composed from Module scripts                                  |
| [adr/0037-lefthook-is-the-default-hooks-provider.md](adr/0037-lefthook-is-the-default-hooks-provider.md)                                 | 0037. lefthook is the default Git hooks provider                                                      |
| [adr/0038-tsrs-is-an-opt-in-type-aware-backend.md](adr/0038-tsrs-is-an-opt-in-type-aware-backend.md)                                     | 0038. tsrs is an opt-in type-aware backend                                                            |

## Brand

| Doc                                          | Title              |
| -------------------------------------------- | ------------------ |
| [brand/README.md](brand/README.md)           | Brand kit          |
| [brand/apply-spec.md](brand/apply-spec.md)   | Applying the brand |
| [brand/brief.md](brand/brief.md)             | Brand brief        |
| [brand/competitors.md](brand/competitors.md) | Competitors        |
| [brand/copy.md](brand/copy.md)               | Copy               |
| [brand/naming.md](brand/naming.md)           | Naming             |
| [brand/voice.md](brand/voice.md)             | Voice              |

## Standards

| Doc                                                                    | Title                |
| ---------------------------------------------------------------------- | -------------------- |
| [standards/README.md](standards/README.md)                             | Standards            |
| [standards/agent-tooling.md](standards/agent-tooling.md)               | Agent tooling        |
| [standards/brand.md](standards/brand.md)                               | Brand                |
| [standards/ci-cd.md](standards/ci-cd.md)                               | CI and CD            |
| [standards/community-and-readme.md](standards/community-and-readme.md) | Community and README |
| [standards/docs-and-emet.md](standards/docs-and-emet.md)               | Docs and emet        |
| [standards/product-types.md](standards/product-types.md)               | Product types        |
| [standards/renovate.md](standards/renovate.md)                         | Renovate             |
| [standards/repo-settings.md](standards/repo-settings.md)               | Repo settings        |
| [standards/testing.md](standards/testing.md)                           | Testing              |
| [standards/tooling.md](standards/tooling.md)                           | Tooling              |
| [standards/typescript.md](standards/typescript.md)                     | TypeScript           |

## Research

| Doc                                                                      | Title                                       |
| ------------------------------------------------------------------------ | ------------------------------------------- |
| [research/README.md](research/README.md)                                 | Research                                    |
| [research/cli-and-tooling.md](research/cli-and-tooling.md)               | CLI and tooling findings                    |
| [research/engine-and-registry.md](research/engine-and-registry.md)       | Engine and registry findings                |
| [research/lifecycle-and-versions.md](research/lifecycle-and-versions.md) | Lifecycle and version findings              |
| [research/raw-notes.md](research/raw-notes.md)                           | Raw research notes (seed for docs/research) |
| [research/reference-repos-audit.md](research/reference-repos-audit.md)   | Reference repos audit                       |
| [research/scaffolding-landscape.md](research/scaffolding-landscape.md)   | Scaffolding landscape                       |

## Agent docs

| Doc                                                | Title                                  |
| -------------------------------------------------- | -------------------------------------- |
| [agents/codebase.md](agents/codebase.md)           | Codebase map                           |
| [agents/domain.md](agents/domain.md)               | Domain docs                            |
| [agents/emet.md](agents/emet.md)                   | `emet` operational specifics for aokit |
| [agents/issue-tracker.md](agents/issue-tracker.md) | Issue tracker: Linear                  |
| [agents/triage-labels.md](agents/triage-labels.md) | Triage labels                          |

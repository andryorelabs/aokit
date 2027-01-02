# Renovate

The `renovate` Module ships this policy. It implements the default dependency policy: ranges plus a lockfile, with exact pins only for Toolchain pin groups. Related: [typescript](typescript.md), [tooling](tooling.md), index in [standards](README.md).

The policy is implemented in [`renovate.json5`](../../renovate.json5) and checked by `tools/renovate/renovate-config.test.ts`. Versions in workflows are bumped through `# renovate: datasource=<ds> depName=<name>` comments placed on the line above a `VERSION: x.y.z` entry. The comment form only exists in YAML, so tool pins that live in TypeScript under `tools/` (for example the lychee version in `tools/lint-docs/args.ts`, which carries a sha256 table) are bumped by hand together with their checksums. That is an open gap against rule F5 below, which asks for every tool pin to be Renovate-managed.

## Defaults

| Setting              | Value                                                | Reason                                                                                                     |
| -------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `rangeStrategy`      | `bump`                                               | Ranges in `package.json` move with the lockfile, so the declared range always reflects what is installed.  |
| `minimumReleaseAge`  | `3 days` by default; `7 days` for automerged updates | Gives the registry time to yank bad or compromised releases before they land.                              |
| Lockfile             | Bun lockfile committed                               | Reproducible installs; Renovate updates both.                                                              |
| Schedule             | Monday                                               | One predictable batch of updates per week.                                                                 |
| Dependency dashboard | `dependencyDashboard: { enabled: true, title }`      | The object form is the one Renovate's own config migration writes; the title stays "Dependency dashboard". |

All active reference repositories already use `bump` with a release age and automerge; none pins every dependency.

## The `renovate` Module

The Module renders `renovate.json` (source: `registry-src/renovate/`) into a Project. It shares the principles above, but not the repository's own `renovate.json5`.

- Schedule `* 0-3 * * 1` (Mondays before 4am, UTC), `prHourlyLimit: 2` and `prConcurrentLimit: 10`.
- `automergeStrategy: "squash"` with `platformAutomerge: false`, so Renovate merges only after it sees the checks pass, instead of handing the pull request to the platform.
- `typescript` has `allowedVersions: "<7"`. The rule matches the dependency name, so the `typescript7` alias (package name `typescript`) is still updated.
- Major updates are never automerged.
- The Extension point `renovate.rules@1` appends to `packageRules`. Its rules come after the built-in ones and win over them, so a contributed rule must not set `automerge`.
- Guarded groups: `next` (`web:app-router`), `prisma` (`orm:prisma`), `vitest` (`test-runner:vitest`) and `playwright` (`e2e`).

## Rules

- **F5** (must) Renovate follows the best-practices preset with `bump`, a 3-day release age (7 days for automerge), a Monday schedule and the dependency dashboard; the labels it applies exist in `labels.yml`, pin groups are never automerged, a test covers the config, and tool pins are Renovate-managed. Reason: updates arrive in one reviewable batch and the toolchain moves only by hand.

## Automerge

- Automerge is allowed for patch and minor updates of non-toolchain dependencies, after CI passes and the release age has elapsed.
- Major updates are never automerged.
- Dev-only type packages and lint plugins may be grouped to cut noise.

## Exact-pin groups

Toolchain pin groups are pinned exactly (`rangeStrategy: "pin"`), each in its own group so the members move in one pull request:

| Group         | Members                                                                |
| ------------- | ---------------------------------------------------------------------- |
| `oxc`         | `oxlint`, `oxfmt`, the Oxlint type-aware backend, related oxc packages |
| `typescript7` | the `typescript7` alias (`typescript@7.1.0-beta`)                      |

The `tsrs` Module adds `tsrs` to the `oxc` group through its own `renovate.rules` entry.

The `typescript7` rule sets `allowedVersions: "!/-dev\\./"`, so nightly `-dev.` builds are never proposed; only beta, rc and stable releases are.

The real `typescript` 6.x dependency follows the normal range policy unless the Project's Catalog pins it.

## devDependency ranges

`devDependencies` keep ranges through a package rule with `rangeStrategy: "bump"`. It is ordered before the `oxc` and `typescript7` pin-group rules, because later rules win in Renovate, so only those two groups pin exactly.

## Ignored Registry paths

Renovate never edits files under `registry/**` or `registry-src/**`: the Module Dockerfiles and templates there are part of the immutable Registry. `ignorePaths` replaces the preset list, so it repeats the `config:best-practices` defaults (`**/node_modules/**`, `**/vendor/**`, `**/test/**` and the rest) and adds the two Registry paths.

## emnapi group

`@emnapi/core` and `@emnapi/runtime` are two halves of one release. The `emnapi` group moves them in a single pull request.

## No automerge for the toolchain

Pin groups are **never automerged**. A bump of Oxc or `typescript7` can change which violations are reported or which types are accepted, so it needs a human to read the result and, for Oxc, re-run the [parity gate](tooling.md#differential-parity-gate).

## Bun catalogs

Renovate does not support Bun catalogs yet (upstream pull request 42909 is open). In a `monorepo` Project the Catalog is therefore handled differently:

- A registry's catalog lives in `catalog/<release>.json` and is updated with a `jsonata` `customManager`.
- Generated Projects use Bun catalogs and the bare `catalog:` specifier, never `catalog:default`.
- Until native support lands, Renovate in a Project updates `package.json` ranges directly and the registry updates its own Catalog on release.

## CI around Renovate

The registry's CI matrix builds capability-derived pairwise combinations across Layouts, plus an upgrade job from release N-1 to N that must finish with zero conflicts.

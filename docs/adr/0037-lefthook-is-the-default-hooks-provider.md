# 0037. lefthook is the default Git hooks provider

Status: Accepted (2027-01-02)
Spec: S1, S2, S3, S5 (Git hooks spec)
Architecture: [Capabilities](../architecture/capabilities.md); standard: [Tooling](../standards/tooling.md#git-hooks-and-commit-messages)

## Context

Generated Projects run hooks through Husky and lint-staged, which lints the whole Project on each commit instead of the staged content. The reference app replaced both with lefthook. Existing Projects already record `husky` in their Lockfiles. A first design had `lefthook` require `commit-lint` while `commitlint` requires `git-hooks`, which is a cycle the Resolver cannot order.

## Decision

The `lefthook` Module is the recommended hooks provider for new Projects. It provides `git-hooks`, `staged-checks` and `git-hooks:lefthook`, so Cardinality alone makes it conflict with `husky` and `lint-staged`. It does not require `commit-lint`: the commit-msg job is guarded with `when: commit-lint`, and commitlint's Husky hook file is guarded with `unless: git-hooks:lefthook`. Hook logic is TypeScript in the Project's `scripts/`. `husky` and `lint-staged` stay supported, and updating an existing Project changes none of its hooks.

## Consequences

- A hook run checks the staged content only, and unstaged hunks stay out of the commit.
- With two `git-hooks` providers, `--yes` can no longer add one silently: adding `commitlint` to a Project with no provider fails with the ambiguity error.
- Both providers ship the same pre-push file, and a test keeps the copies identical.
- A Husky Project switches by hand, with documented steps.

## Alternatives considered

- **`lefthook` requires `commit-lint`**: rejected because it forms a cycle with `commitlint`.
- **lefthook's `stage_fixed`**: rejected because it would commit unstaged hunks.
- **Removing or deprecating Husky**: rejected because existing Projects would have to migrate.

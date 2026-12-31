# 0034. Agent files have a context budget and point to installed docs

Status: Accepted (2026-12-31)
Spec: S1, S2, S3 (Agent base spec)
Architecture: [Interfaces: agent files](../architecture/interfaces.md#agent-files-in-generated-projects)

## Context

Every selected Module adds a Region to `AGENTS.md`, so the file grows with the selection. A SaaS selection renders more lines than published guidance recommends, and most of the excess lists files that an agent can find by reading the directory. A controlled study (arXiv 2602.11988) found that repository overviews in context files do not raise task success and add cost. Naming commands and non-standard practices does help. Library knowledge also comes from the model's memory, although some installed packages ship version-matched docs or skills.

## Decision

- A content line is a non-blank line that is not a Region marker.
- A Region has at most 6 content lines and 700 characters, including its heading.
- The rendered `AGENTS.md` of the reference SaaS set has at most 200 content lines.
- A Region has no `Key files` list and names no path that its Module generates, unless the line states a rule about that path.
- The header has at most 25 content lines. It starts with `Before you finish`, which names `bun run check`, and `bun run test` when that script exists. The section is left out when neither exists. The Target table appears only in the `monorepo` Layout.
- A pointer to docs or skills that a package ships is a Region line that names the package-relative path. It is not a manifest field.

## Consequences

- A Module author has a fixed limit, checked by a command that names the Module, the measured value and the limit.
- A rule that does not fit goes into a Skill, a lint rule or a test.
- A pointer can go stale when a package moves its docs, so the path is verified in an installed package.
- The numbers are revisited after the first eval run.

## Alternatives considered

- A manifest field for docs pointers: it changes the public schema and raises `minCliVersion` for something one line can say.
- A budget for the whole file only: no Module could tell how much of it is its own.
- No budget and review by hand: the file grows again with each Module.

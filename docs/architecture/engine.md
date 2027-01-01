# Engine

The Engine turns an ordered list of Modules into a Plan and applies it. It never writes to disk until the Plan is accepted. Related: [overview](overview.md), [Module contract](module-contract.md), [Capabilities](capabilities.md), [Layouts](layouts.md).

## VFS and Plan before apply

The VFS is an in-memory tree. For `create` it starts empty; for `add`, `remove` and `update` it is loaded from the current Project. Modules run against the VFS only.

```mermaid
sequenceDiagram
  participant CLI
  participant Resolver
  participant Engine
  participant VFS
  participant Disk
  CLI->>Resolver: selection + answers
  Resolver-->>CLI: ordered Modules (or error)
  CLI->>Engine: build(ordered Modules, Layout)
  Engine->>VFS: files, deps, env, Ops (serial)
  Engine->>VFS: pinned format phase
  VFS-->>Engine: changes vs Disk
  Engine-->>CLI: Plan
  alt --dry-run / --diff
    CLI-->>CLI: print Plan, exit
  else apply
    CLI->>Disk: write temp dir, then rename
    CLI->>Disk: write Lockfile
  end
```

- `--dry-run` builds and prints the Plan and exits without writing.
- `--diff` prints the Plan as unified diffs per file.
- `update --plan` produces the same artifact for updates.
- The Plan is the same object whether it is printed or applied, so what the user reviewed is what is written.

### Change types and provenance

The Plan is a list of changes:

| Type     | Meaning                              |
| -------- | ------------------------------------ |
| `create` | New file.                            |
| `update` | Existing file with new content.      |
| `delete` | File removed.                        |
| `rename` | File moved; content may also change. |

Each change records its provenance: the Module (and the file entry or Op) that caused it. When two Modules touch the same file, both appear in its provenance. Conflicting changes, such as two Modules creating the same path without an [`override`](module-contract.md#override), fail the Plan by default and name both Modules.

## Code edits: locate and splice

Ops that edit TypeScript do not use a general AST rewriter. They **locate** a position and **splice** text.

1. **Locate** with oxc-parser (AST and spans) or ast-grep (structural patterns) to find the anchor of an Extension point or a node such as an array literal.
2. **Splice** with magic-string against the original source.
3. All edits to one file from all Modules form one **batch** expressed in **original offsets**, so earlier edits never shift later ones.
4. **Overlap detection**: two edits whose ranges overlap, or two inserts at the same offset with no defined order, fail the Plan with both Modules named. Same-offset inserts from different Modules are ordered by the canonical Module order.

Further rules:

- magicast is used only for config-shaped objects (`export default defineConfig({...})`), where reading and writing a plain object is the whole job.
- ts-morph is optional and loaded lazily, only by a Module that needs type information. TypeScript 6 provides the JS API it needs; it is not on the default path and is not required on TypeScript 7.
- Generated snippets (imports, object literals) are produced as strings, then spliced; they are never reparsed unless an Op needs it.

## Non-TS patchers

| File                         | Patcher                                | Rule                                                                                                                                                               |
| ---------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tsconfig.json`, other JSONC | `jsonc-parser`                         | Edits preserve comments and formatting.                                                                                                                            |
| `package.json`               | structural JSON merge plus sorted keys | Dependencies merged by name; keys emitted sorted.                                                                                                                  |
| YAML (workflows, compose)    | `yaml` Document API                    | Edits keep comments and anchors.                                                                                                                                   |
| Tailwind v4 CSS              | postcss                                | Edits `@import`, `@plugin`, `@theme` at-rules and adds nested `@layer`, `@utility`, `@keyframes` and `@custom-variant` rules without duplicating existing content. |
| `.env*`                      | line-based                             | Adds missing keys; **never overwrites** an existing key.                                                                                                           |
| Markdown (`AGENTS.md`, docs) | marker regions                         | A Module owns the lines between its own start and end markers and nothing else. See [Marker regions](#marker-regions).                                             |

### Marker regions

A Region is the span between `<!-- aokit:begin <id> -->` and `<!-- aokit:end <id> -->`. `appendRegion` accepts any text file, and the comment marker follows the file type (`markerSyntaxFor`): `<!-- -->` for `md` and `mdx`, `// aokit:begin <id>` for `prisma`, `ts`, `tsx` and `js`, and `# aokit:begin <id>` for `.gitignore`, `.dockerignore`, `.env*`, `yml`, `toml` and extensionless files. The `<id>` is `<module>:<region>`, where `<module>` is the owner (a Module name, or the reserved `aokit` for the header) and `<region>` is the `region` field of the `appendRegion` Op. A start marker without its end marker, or a repeated id, is an error. Comment markers must sit alone on their line, and a marker-looking string inside a string literal of a `//` file, or inside a fenced code block of a Markdown file, is never parsed as a Region. Region-aware merge stays limited to `AGENTS.md` and `CLAUDE.md`; every other file merges as text.

- A Region that exists is replaced in place; only the lines between its own markers change.
- A new Region is inserted right after the last aokit Region, or at the end of a file with none. The header Region is inserted at the top.
- The Engine writes Regions in canonical Module order, after the `aokit:header` Region. The [Merger](lockfile.md#region-files) keeps that order when it merges into a file the user has edited.
- Region content is authored already formatted, so the [pinned format phase](#determinism) leaves it unchanged with or without `oxc`.

## No template engine

Source files in a Module are plain, valid files in their own language, so they can be linted and type-checked in the Module's own repository. The only substitutions are:

- `{{var}}` inside file content, replaced from the Module's answers. No conditionals, no loops.
- `__name__` inside file and directory names, replaced the same way (`__projectName__.config.ts`).

Variants are separate files selected by `files` entries, not branches inside one file.

## Ops catalog

An Op is a declarative edit applied at an Extension point or to a file. There are no inverse Ops: `remove` re-renders the Project without the Module and merges.

| Op                | Effect                                                                                                                                                                     |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `addImport`       | Adds a named, default or namespace import to a TS file, deduplicated.                                                                                                      |
| `addToArray`      | Appends or inserts an element in an array at an Extension point (`kind: array`).                                                                                           |
| `registerAt`      | Registers an expression or call at an Extension point (provider, middleware, tool entry).                                                                                  |
| `mergeJson`       | Deep-merges a value into a JSON/JSONC file; arrays union by value, keys sorted.                                                                                            |
| `mergeYaml`       | Same for YAML through the Document API.                                                                                                                                    |
| `addEnv`          | Adds env keys without overwriting (also used by `env`).                                                                                                                    |
| `addCssAtRule`    | Adds a Tailwind v4 at-rule through postcss.                                                                                                                                |
| `addCssVariables` | Sets CSS custom properties in the `theme`, `light` or `dark` group of a stylesheet through postcss; an existing variable is kept unless the Module declares an `override`. |
| `appendRegion`    | Writes a marker region in a text file.                                                                                                                                     |

Every Op names its `target` (see [Layouts](layouts.md#targets)) and, for code Ops, the Extension point and the version range it supports.

## Test layer Extension point

`playwright` declares `e2e.server`, an `object` Extension point on target `root`: the `contributedServer` object in `e2e/server.ts`. A web base registers under the key `server` how to serve its production build (`command`) and which path answers once it is ready (`readyPath`), behind `when: "e2e"`. The Playwright config reads it and uses it when `CI` is set. `next` is the contributor: it serves `/api/health`, and adds that path to `next.proxy-bypass`. The declarer still runs first, although `playwright` requires the `web` Capability that `next` provides ([resolution order](capabilities.md#resolution-order)).

## Composed scripts

After every Module has run, the Engine composes the root scripts `check`, `fix` and `ci:local` in the root `package.json` from the scripts that exist there ([ADR 0036](../adr/0036-root-scripts-are-composed-from-module-scripts.md)).

- `check` runs `typecheck`, every `*:typecheck`, `lint`, every `lint:*` except `lint:fix`, `lint:docs` and `lint:commits`, then `format:check` and `knip`. Names within a group sort by codepoint.
- `fix` runs `format:write`, then `lint:fix`.
- `ci:local` runs a frozen install, `check`, `lint:docs`, `test` and `lint:commits`. It is written only when `check` or `test` exists.

The test layer scripts `test:integration`, `test:browser` and `test:e2e` and the script `db:drift` are in none of the three; the `github-ci` workflow runs each in its own job ([CI/CD](../standards/ci-cd.md)). A script with no part is left out. The three names are reserved: a Module that writes one fails the build. A value the owner already has stays.

## Skills mirror

With the Capability `agent:codex`, the Engine copies every rendered `.claude/skills/**` file to `.agents/skills/**`, where Codex reads skills ([ADR 0020](../adr/0020-agent-files-are-region-files-merged-by-region.md)). Each copy has its source's content, owners and Ownership mode, so adding or removing a Module changes both. A Module that writes under `.agents/skills/` itself fails the build.

## Determinism

The same inputs must produce the same bytes, so Plans can be hashed, compared and tested.

- **Canonical order.** Modules run in topological order of `requires` and of Extension points (a declarer runs before the Modules that address it); ties break by Module name in Unicode codepoint order ([Capabilities](capabilities.md#resolution-order)).
- **Sorted emission.** Any collection the Engine emits (object keys, dependency lists, file list, Lockfile keys) is sorted.
- **Serial Ops.** Ops run one after another, never in parallel.
- **Injected environment.** `now`, `random` and `env` come from a context object passed to every Module, never from globals. Tests inject fixed values.
- **Volatile values.** Generated secrets and similar values are marked volatile and excluded from hashes.
- **LF.** All text is normalized to LF.
- **Pinned format phase.** After all Modules ran, the Project's formatter Module (at its Catalog version) formats the VFS. If the Project has no formatter Module, the phase is skipped. The CLI runs Oxfmt in process through its JS `format()` API and requires the installed version to equal the Catalog's `oxc` pin group version, so the phase needs no install. Files Oxfmt does not support are left untouched.
- **No install.** Dependency installation happens after apply, outside the deterministic phase. The VFS never depends on `node_modules`.

CI generates every curated Project twice and compares hashes.

## Atomic writes

Apply writes the whole Plan to a temporary directory next to the target, then renames it into place; for existing Projects, files are renamed individually from the temporary directory. The Lockfile is written last. On SIGINT or any error before the final rename, the temporary directory is removed and the Project is unchanged. A half-written Project must not exist.

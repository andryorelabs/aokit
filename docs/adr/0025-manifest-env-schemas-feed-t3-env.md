# 0025. Manifest env schemas feed env.server and env.client

Status: Accepted (2026-11-08)
Revised: 2026-12-29, t3-env variants per web base and the env.runtime map (AO-4154)
Spec: S6 (AO-2914, Module expansion)
Architecture: [Module contract](../architecture/module-contract.md), [Capabilities](../architecture/capabilities.md)

## Context

Modules declare environment variables in `env[]` (for example `DATABASE_URL` for `prisma`). The `t3-env` Module validates variables in `src/env.ts`. Without a link between them, either every Module hardcodes an edit to `src/env.ts`, which breaks when `t3-env` is absent, or the validated list drifts from the real variables.

## Decision

- An `env[]` entry may set `visibility` to `server` or `client`, and `schema`, the validator expression for the value.
- `t3-env` declares the Extension points `env.server` and `env.client` in `src/env.ts`. When an entry has a `schema` and `visibility`, the engine registers `KEY: <schema>` in the matching Extension point.
- `t3-env` also declares `env.runtime`, the explicit runtime map. For each entry with a `schema` the engine registers `KEY: <accessor>.KEY` there. The accessor is `import.meta.env` when `web:spa`, `web:static` or `web:extension` is selected, otherwise `process.env`.
- `t3-env` ships one `src/env.ts` per web base, chosen by guards: `env-nextjs` for Next, `env-core` for Vite and extensions, Astro, and no web base. All of them set `emptyStringAsUndefined` and skip validation when `SKIP_ENV_VALIDATION` is set.
- Without `t3-env` the `schema` is skipped. No `src/env.ts` is written and the entry still lands in the example env file.
- No secret is generated; the example value stays a placeholder ([ADR 0012](0012-deterministic-generation-and-atomic-writes.md)).

## Consequences

- A data Module states its variable once; validation appears whenever `t3-env` is selected.
- Modules never depend on `t3-env`, so the selection stays free.
- A bundler only inlines literal accesses, so the runtime map lists every key instead of passing the whole environment object. A variable added by hand needs an entry in the map.
- Bun exposes `import.meta.env`, so a Bun API can share the file of an `import.meta.env` base; plain Node cannot.
- The `import.meta.env` variants ship `src/env-meta.d.ts`, so they typecheck without bundler types. It relies on `skipLibCheck` where Bun's own declaration of `ImportMeta.env` differs.
- A `schema` is code in the manifest, so it is written against the validator `t3-env` ships and tested with `t3-env` selected.

## Alternatives considered

- **Each Module edits `src/env.ts` directly**: rejected. It requires `t3-env`, which a Module must not force.
- **`t3-env` reads every `env[]` entry without a `schema`**: rejected. It cannot choose a validator, so it would guess.
- **A separate env manifest section**: rejected. It duplicates `env[]` and splits one declaration in two.

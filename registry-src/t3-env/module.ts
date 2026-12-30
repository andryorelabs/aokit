import { defineModule } from "@aokit/module";

export default defineModule({
  name: "t3-env",
  version: "1.1.0",
  description: "Type-safe, validated environment variables with T3 Env.",
  provides: [{ capability: "env:validation", cardinality: { max: 1 } }],
  files: [
    {
      from: "files/env.next.ts.txt",
      to: "src/env.ts",
      target: "config",
      ownership: "managed",
      when: "web:app-router",
    },
    {
      from: "files/env.vite.ts.txt",
      to: "src/env.ts",
      target: "config",
      ownership: "managed",
      when: "web:spa",
    },
    {
      from: "files/env.vite.ts.txt",
      to: "src/env.ts",
      target: "config",
      ownership: "managed",
      when: "web:extension",
    },
    {
      from: "files/env.astro.ts.txt",
      to: "src/env.ts",
      target: "config",
      ownership: "managed",
      when: "web:static",
      unless: "web:spa",
    },
    {
      from: "files/env.server.ts.txt",
      to: "src/env.ts",
      target: "config",
      ownership: "managed",
      unless: "web",
    },
    {
      from: "files/env-meta.d.ts.txt",
      to: "src/env-meta.d.ts",
      target: "config",
      ownership: "managed",
      when: "web:spa",
    },
    {
      from: "files/env-meta.d.ts.txt",
      to: "src/env-meta.d.ts",
      target: "config",
      ownership: "managed",
      when: "web:extension",
    },
    {
      from: "files/env-meta.d.ts.txt",
      to: "src/env-meta.d.ts",
      target: "config",
      ownership: "managed",
      when: "web:static",
      unless: "web:spa",
    },
  ],
  deps: {
    dependencies: {
      "@t3-oss/env-core": { range: "catalog", unless: "web:app-router" },
      "@t3-oss/env-nextjs": { range: "catalog", when: "web:app-router" },
      zod: { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## t3-env\n\nT3 Env validates environment variables at startup.\n\nKey files:\n\n- `src/env.ts`: the validated `env` object, in the config Target. Modules that need an environment variable register its schema in `server` or `client`; `env.runtime` maps each of those keys in `runtimeEnv`. A variable you add by hand needs an entry in both.\n\nThe web base decides the client prefix and the runtime source: `NEXT_PUBLIC_` and `process.env` for Next, `VITE_` and `import.meta.env` for Vite and extensions, `PUBLIC_` and `import.meta.env` for Astro, and no prefix with `process.env` without a web base. Bun also exposes `import.meta.env`, so a Bun API can share the file; plain Node does not.\n\nSet `SKIP_ENV_VALIDATION` to skip validation, for example in an image build without secrets.\n",
    },
  ],
  extensionPoints: [
    {
      name: "env.server",
      version: "1.0.0",
      target: "config",
      kind: "object",
      anchor: "server",
      file: "src/env.ts",
    },
    {
      name: "env.client",
      version: "1.0.0",
      target: "config",
      kind: "object",
      anchor: "client",
      file: "src/env.ts",
    },
    {
      name: "env.runtime",
      version: "1.0.0",
      target: "config",
      kind: "object",
      anchor: "runtimeEnv",
      file: "src/env.ts",
    },
  ],
});

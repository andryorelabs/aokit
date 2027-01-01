import { defineModule } from "@aokit/module";

export default defineModule({
  name: "t3-env",
  version: "1.1.2",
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
        "\n## t3-env\n\n- A variable added by hand needs a schema in `server` or `client` and an `env.runtime` entry (`runtimeEnv`) in `src/env.ts`.\n- Client prefix: `NEXT_PUBLIC_` (Next), `VITE_` (Vite, extensions), `PUBLIC_` (Astro), none without a web base.\n- Runtime source: `import.meta.env` for Vite, extensions and Astro, else `process.env`. A Bun API can share the file, plain Node cannot.\n- Set `SKIP_ENV_VALIDATION` to skip validation, for example in an image build without secrets.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "knip.json",
      value: { workspaces: { ".": { entry: ["{{target:config}}/src/env.ts"] } } },
      when: "unused-code",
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

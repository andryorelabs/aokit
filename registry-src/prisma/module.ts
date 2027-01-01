import { defineModule } from "@aokit/module";

export default defineModule({
  name: "prisma",
  version: "1.2.1",
  description: "Prisma ORM with a PostgreSQL schema, client and migrations.",
  provides: [
    { capability: "orm", cardinality: { max: 1 } },
    { capability: "orm:prisma", cardinality: { max: 1 } },
  ],
  files: [
    { from: "files/schema.prisma", to: "prisma/schema.prisma", target: "db", ownership: "seed" },
    {
      from: "files/prisma.config.ts",
      to: "prisma.config.ts",
      target: "db",
      ownership: "managed",
    },
    {
      from: "files/database-core.ts.txt",
      to: "database-core.ts",
      target: "db",
      ownership: "managed",
    },
    { from: "files/database.ts.txt", to: "database.ts", target: "db", ownership: "managed" },
    {
      from: "files/database-types.ts.txt",
      to: "database-types.ts",
      target: "db",
      ownership: "managed",
    },
    {
      from: "files/scripts/drift.ts",
      to: "scripts/drift.ts",
      target: "db",
      ownership: "managed",
    },
    {
      from: "files/scripts/drift-check.ts",
      to: "scripts/drift-check.ts",
      target: "db",
      ownership: "managed",
    },
    { from: "files/client.ts.txt", to: "client.ts", target: "db", ownership: "managed" },
    {
      from: "files/SKILL.md",
      to: ".claude/skills/prisma/SKILL.md",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    dependencies: {
      "@prisma/client": { range: "catalog", pinGroup: "prisma" },
      "@prisma/adapter-pg": { range: "catalog", pinGroup: "prisma" },
      pg: { range: "catalog" },
      prisma: { range: "catalog", pinGroup: "prisma" },
      "server-only": { range: "catalog" },
    },
    devDependencies: {
      "@types/pg": { range: "catalog" },
    },
  },
  env: [
    {
      key: "DATABASE_URL",
      scope: "root",
      schema: "z.url()",
      example: "postgresql://postgres:postgres@localhost:5432/app",
    },
    {
      key: "DATABASE_POOL_MAX",
      scope: "root",
      schema: "z.coerce.number().int().positive().default(10)",
      example: "10",
    },
  ],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## prisma\n\n- `bun run db:migrate` creates and applies a migration; `bun run db:deploy` applies the committed ones.\n- `bun run db:drift` fails when the schema and the migrations differ. It needs a running Postgres.\n- `bun run db:generate` regenerates the client; `bun install` also runs it, without `DATABASE_URL`.\n- In `{{target:db}}`, import `database.ts` from Next server code, `database-core.ts` from jobs, scripts and tests, and `database-types.ts` from the browser.\n- Read `.claude/skills/prisma/SKILL.md` before you change the schema, upgrade or build a container.\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: ".gitignore",
      region: "generated",
      content: "{{target:db}}/generated/",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          postinstall: "bun run db:generate",
          "db:generate": "bun run --cwd {{target:db}} prisma generate --config prisma.config.ts",
        },
      },
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "db:migrate": "bun run --cwd {{target:db}} prisma migrate dev --config prisma.config.ts",
          "db:deploy":
            "bun run --cwd {{target:db}} prisma migrate deploy --config prisma.config.ts",
          "db:drift": "bun run {{target:db}}/scripts/drift.ts",
        },
      },
      unless: "env:encryption",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "db:migrate":
            "bun run env:run bun run --cwd {{target:db}} prisma migrate dev --config prisma.config.ts",
          "db:deploy":
            "bun run env:run bun run --cwd {{target:db}} prisma migrate deploy --config prisma.config.ts",
          "db:drift": "bun run env:run bun run {{target:db}}/scripts/drift.ts",
        },
      },
      when: "env:encryption",
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "next.transpile-packages",
      range: "^1",
      element: '"@prisma/client"',
      when: "web:app-router",
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "next.transpile-packages",
      range: "^1",
      element: '"@prisma/adapter-pg"',
      when: "web:app-router",
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "next.transpile-packages",
      range: "^1",
      element: '"pg"',
      when: "web:app-router",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "knip.json",
      value: {
        workspaces: {
          ".": {
            entry: [
              "{{target:db}}/client.ts",
              "{{target:db}}/database.ts",
              "{{target:db}}/database-core.ts",
              "{{target:db}}/database-types.ts",
              "{{target:db}}/prisma.config.ts",
              "{{target:db}}/prisma/schema.prisma",
            ],
          },
        },
      },
      when: "unused-code",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "knip.json",
      value: {
        workspaces: {
          "{{target:db}}": {
            entry: ["client.ts", "database.ts", "database-core.ts", "database-types.ts"],
          },
        },
      },
      when: "unused-code",
    },
  ],
  extensionPoints: [
    {
      name: "db.schema",
      version: "1.0.0",
      target: "db",
      kind: "region",
      anchor: "schema",
      file: "prisma/schema.prisma",
    },
  ],
});

import { defineModule } from "@aokit/module";

const testCommand =
  "bun --config=bunfig.integration.toml test --parallel=4 --timeout 60000 .integration.test.";

export default defineModule({
  name: "integration-tests",
  version: "1.0.0",
  description: "Integration tests on a real Postgres, with one migrated database per worker.",
  provides: [{ capability: "test:integration", cardinality: { max: 1 } }],
  requires: ["test-runner:bun", "orm:prisma", "db:postgres"],
  files: [
    {
      from: "files/database.integration.test.ts.txt",
      to: "tests/database.integration.test.ts",
      target: "root",
      ownership: "seed",
    },
    {
      from: "files/bunfig.integration.toml",
      to: "bunfig.integration.toml",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/support/database-client.ts.txt",
      to: "tests/support/database-client.ts",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/support/integration-database.ts",
      to: "tests/support/integration-database.ts",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/support/database-clones.ts",
      to: "tests/support/database-clones.ts",
      target: "root",
      ownership: "managed",
    },
  ],
  env: [
    {
      key: "INTEGRATION_ADMIN_URL",
      scope: "root",
      example: "postgresql://postgres:postgres@localhost:5432/postgres",
    },
  ],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## integration-tests\n\n- `bun run test:integration` runs `*.integration.test.ts` on a real Postgres; start it with `bun run db:up`.\n- Wrap each test in `withTestDatabase` from `tests/support/integration-database.ts`: it passes the URL of a migrated database and drops it afterwards. Never use `DATABASE_URL` there.\n- It applies the committed migrations, so run `bun run db:migrate` after a schema change.\n- `INTEGRATION_ADMIN_URL` must be a local server, unless `INTEGRATION_ALLOW_REMOTE=true`.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { scripts: { "test:integration": testCommand } },
      unless: "env:encryption",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { scripts: { "test:integration": `bun run env:run ${testCommand}` } },
      when: "env:encryption",
    },
  ],
});

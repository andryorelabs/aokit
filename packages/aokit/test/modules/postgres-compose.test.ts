import { expect, test } from "bun:test";

import { z } from "zod";

import { buildSelection } from "./support/index.ts";

const packageSchema = z.object({ scripts: z.record(z.string(), z.string()) });

test.each(["single", "monorepo"] as const)(
  "postgres-compose writes a pinned private compose.yml, its scripts and the DATABASE_URL example (%s)",
  async (layout) => {
    const built = await buildSelection(["postgres-compose"], layout);
    if (!built.ok) throw new Error(built.error.message);
    const { vfs } = built.plan;
    const compose = String(vfs.read("compose.yml"));
    expect(compose).toMatch(/image: postgres:17-alpine@sha256:[\da-f]{64}\n/);
    expect(compose).toContain('- "127.0.0.1:5432:5432"');
    expect(compose).toContain("healthcheck:");
    expect(compose).toContain("pg_isready");
    const { scripts } = packageSchema.parse(JSON.parse(String(vfs.read("package.json"))));
    expect(scripts["db:up"]).toBe("docker compose up -d --wait postgres");
    expect(scripts["db:down"]).toBe("docker compose stop postgres");
    expect(String(vfs.read(".env"))).toContain(
      "DATABASE_URL=postgresql://postgres:postgres@localhost:5432/app",
    );
  },
);

test("postgres-compose appends its agents Region", async () => {
  const built = await buildSelection(["postgres-compose"], "single");
  if (!built.ok) throw new Error(built.error.message);
  const agents = String(built.plan.vfs.read("AGENTS.md"));
  expect(agents).toContain("aokit:begin postgres-compose:agents");
  expect(agents).toContain("## postgres-compose");
});

test("postgres-compose and prisma resolve together", async () => {
  const built = await buildSelection(["postgres-compose", "prisma"], "single");
  expect(built.ok).toBe(true);
});

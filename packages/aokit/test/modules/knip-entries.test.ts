import { expect, test } from "bun:test";

import { z } from "zod";

import { buildSelection } from "./support/index.ts";

const modules = ["oxc", "knip", "next", "prisma", "better-auth", "t3-env"];

const knipSchema = z.object({
  workspaces: z.record(z.string(), z.object({ entry: z.array(z.string()) })),
});

const webEntries = [
  "src/lib/auth-client.ts",
  "src/providers.tsx",
  "src/proxy-chain.ts",
  "src/server/auth-gate.ts",
  "src/server/auth.ts",
];
const databaseFiles = ["client.ts", "database-core.ts", "database-types.ts", "database.ts"];

test.each([
  ["single", ".", "src/db", "./src/env.ts"],
  ["monorepo", "apps/web", "packages/db", "packages/config/src/env.ts"],
] as const)(
  "knip.json names the files and exports nothing imports yet as entries (%s)",
  async (layout, web, database, env) => {
    const built = await buildSelection(modules, layout);
    if (!built.ok) throw new Error(built.error.message);
    const { workspaces } = knipSchema.parse(JSON.parse(String(built.plan.vfs.read("knip.json"))));
    const missing = (workspace: string, expected: readonly string[]) =>
      expected.filter((path) => workspaces[workspace]?.entry.includes(path) !== true);
    expect(missing(web, webEntries)).toEqual([]);
    const databasePaths = databaseFiles.map((file) => `${database}/${file}`);
    expect(missing(".", [env, ...databasePaths])).toEqual([]);
    expect(missing(database, databaseFiles)).toEqual([]);
  },
);

import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import nextSource from "../../../../registry-src/next/module.ts";
import { buildRegistry } from "../../../../tools/registry-build/build.ts";
import { draftCatalog } from "../modules/support/index.ts";
import { cleanWorkspace, createProject, driftStateOf, readText, writeText } from "./support.ts";

const registry = mkdtempSync(join(tmpdir(), "aokit-next-block-registry-"));
const source = mkdtempSync(join(tmpdir(), "aokit-next-block-source-"));

/** What `next dev` appends when its agent rules are left on. */
const nextBlock = `
<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

Read the guide in \`node_modules/next/dist/docs/\` before writing any code.
<!-- END:nextjs-agent-rules -->
`;

beforeAll(async () => {
  const catalog = draftCatalog();
  await Promise.all([mkdir(join(source, "catalog")), mkdir(join(source, "next"))]);
  await Promise.all([
    writeFile(join(source, "catalog", `${catalog.release}.json`), JSON.stringify(catalog)),
    writeFile(join(source, "next/module.ts"), `export default ${JSON.stringify(nextSource)};\n`),
    cp(join(import.meta.dir, "../../../../registry-src/next/files"), join(source, "next/files"), {
      recursive: true,
    }),
  ]);
  await buildRegistry(source, registry, { includePending: true });
});

afterAll(async () => {
  await Promise.all([
    cleanWorkspace(),
    ...[registry, source].map((path) => rm(path, { recursive: true, force: true })),
  ]);
});

test.each(["single", "monorepo"])(
  "doctor reports no drift when Next appends its block outside the Regions (%s)",
  async (layout) => {
    const directory = await createProject(registry, "next", layout);
    const rendered = await readText(directory, "AGENTS.md");
    await writeText(directory, "AGENTS.md", `${rendered}${nextBlock}`);

    expect(await driftStateOf(directory, "AGENTS.md")).toBe("pristine");
  },
);

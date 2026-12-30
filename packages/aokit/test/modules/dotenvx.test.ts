import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { z } from "zod";

import { buildSelection } from "./support/index.ts";

const packageSchema = z.object({
  scripts: z.record(z.string(), z.string()),
  dependencies: z.record(z.string(), z.string()),
});

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function run(directory: string, argv: readonly string[]) {
  const child = Bun.spawn([process.execPath, ...argv], {
    cwd: directory,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
}

/** Writes the rendered dotenvx Project to a temp directory and installs its dependencies. */
async function installProject(layout: "single" | "monorepo"): Promise<string> {
  const built = await buildSelection(["dotenvx"], layout);
  if (!built.ok) throw new Error(built.error.message);
  const { vfs } = built.plan;
  const directory = await mkdtemp(join(tmpdir(), "aokit-dotenvx-"));
  temporaryDirectories.push(directory);
  await Promise.all(
    vfs.paths().map(async (path) => {
      const destination = join(directory, path);
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, vfs.read(path) ?? "");
    }),
  );
  const install = await run(directory, ["install"]);
  if (install.exitCode !== 0) throw new Error(install.stderr);
  return directory;
}

test.each([
  ["single", "dotenvx run --ignore=MISSING_ENV_FILE -f ./.env -f ./.env -f ./.env --"],
  [
    "monorepo",
    "dotenvx run --ignore=MISSING_ENV_FILE -f ./.env -f apps/web/.env -f packages/jobs/.env --",
  ],
] as const)(
  "dotenvx writes the env scripts, the env files and the .env.keys Region (%s)",
  async (layout, envRun) => {
    const built = await buildSelection(["dotenvx"], layout);
    if (!built.ok) throw new Error(built.error.message);
    const manifest = packageSchema.parse(JSON.parse(String(built.plan.vfs.read("package.json"))));
    expect(manifest.scripts["env:encrypt"]).toBe("dotenvx encrypt -f .env -f .env.production");
    expect(manifest.scripts["env:run"]).toBe(envRun);
    expect(manifest.dependencies["@dotenvx/dotenvx"]).toBe("^2.38.2");
    expect(built.plan.vfs.has(".env.example")).toBe(true);
    const production = String(built.plan.vfs.read(".env.production"));
    expect(production.trim().split("\n")).toSatisfy((lines) =>
      lines.every((line) => line.startsWith("#")),
    );
    const gitignore = String(built.plan.vfs.read(".gitignore"));
    expect(gitignore).toContain("# aokit:begin dotenvx:keys");
    expect(gitignore).toContain(".env.keys");
    expect(gitignore).not.toContain("<!--");
  },
);

test("dotenvx appends its agents Region", async () => {
  const built = await buildSelection(["dotenvx"], "single");
  if (!built.ok) throw new Error(built.error.message);
  const agents = String(built.plan.vfs.read("AGENTS.md"));
  expect(agents).toContain("aokit:begin dotenvx:agents");
  expect(agents).toContain("## dotenvx");
  expect(agents).toContain("bun run env:run");
  expect(agents).toContain(".env.production");
  expect(agents).toMatch(/`\.env\.keys`:.*never commit/);
});

test("dotenvx and t3-env are independent", async () => {
  const built = await buildSelection(["dotenvx", "t3-env"], "single");
  expect(built.ok).toBe(true);
});

test("env:run gives the appended command the decrypted values and ignores missing files", async () => {
  const directory = await installProject("monorepo");
  await mkdir(join(directory, "apps/web"), { recursive: true });
  await writeFile(join(directory, ".env"), "ROOT_SECRET=root-value\n");
  await writeFile(join(directory, "apps/web/.env"), "WEB_VALUE=web-value\n");
  await writeFile(
    join(directory, "print.ts"),
    "console.log(JSON.stringify([process.env.ROOT_SECRET, process.env.WEB_VALUE, ...process.argv.slice(2)]));\n",
  );

  const encrypted = await run(directory, ["run", "env:encrypt"]);
  expect(encrypted.exitCode).toBe(0);
  const root = await readFile(join(directory, ".env"), "utf8");
  expect(root).toContain("ROOT_SECRET=encrypted:");
  expect(root).not.toContain("root-value");

  const command = ["run", "env:run", "bun", "print.ts", "--port", "3000"];
  const complete = await run(directory, command);
  expect(complete.exitCode).toBe(0);
  expect(complete.stdout).toContain('["root-value","web-value","--port","3000"]');

  await rm(join(directory, ".env"));
  const missing = await run(directory, command);
  expect(missing.exitCode).toBe(0);
  expect(missing.stdout).toContain('[null,"web-value","--port","3000"]');
}, 60_000);

import { afterEach, beforeEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { parseManifest } from "@aokit/module";

import dockerSource from "../../../../../registry-src/docker/module.ts";
import { buildSelection as buildCurated } from "../support/index.ts";
import { buildSelection, expectBuilt } from "./support.ts";

const layouts = ["single", "monorepo"] as const;
const sourceFiles = join(import.meta.dir, "../../../../../registry-src/docker/files");

const dockerPaths = [".dockerignore", "AGENTS.md", "CLAUDE.md", "Dockerfile"];
const scriptPaths = ["docker/entrypoint.sh", "docker/with-env.sh"];

/** Renders a selection and returns a reader of its files. */
async function render(
  selection: readonly string[],
  layout: (typeof layouts)[number],
): Promise<{ read: (path: string) => string; has: (path: string) => boolean }> {
  const { plan } = expectBuilt(await buildCurated(selection, layout));
  return { read: (path) => String(plan.vfs.read(path)), has: (path) => plan.vfs.has(path) };
}

/** Runs a shell command in `cwd` with only `PATH` and `env` set. */
async function shell(
  command: readonly string[],
  cwd: string,
  env: Record<string, string> = {},
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const child = Bun.spawn([...command], {
    cwd,
    env: { PATH: process.env.PATH ?? "", ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, stdout, stderr };
}

let workspace = "";

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), "aokit-docker-"));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

/** Writes `files` under the test workspace, creating their directories. */
async function writeWorkspace(files: Record<string, string>): Promise<void> {
  for (const [path, content] of Object.entries(files)) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- files share parent directories
    await mkdir(dirname(join(workspace, path)), { recursive: true });
    // oxlint-disable-next-line eslint/no-await-in-loop -- files share parent directories
    await writeFile(join(workspace, path), content);
  }
}

test.each(["single", "monorepo"] as const)(
  "docker alone writes its root files (%s)",
  async (layout) => {
    const { plan } = expectBuilt(await buildSelection(["docker"], { layout }));
    expect(plan.vfs.paths()).toEqual([...dockerPaths, ...scriptPaths]);
    expect(String(plan.vfs.read("Dockerfile"))).toContain("FROM oven/bun");
    expect(String(plan.vfs.read(".dockerignore"))).toContain("node_modules");
  },
);

test.each(["single", "monorepo"] as const)(
  "coolify with docker writes root files only (%s)",
  async (layout) => {
    const { plan } = expectBuilt(await buildSelection(["docker", "coolify"], { layout }));
    expect(plan.vfs.paths()).toEqual([
      ".dockerignore",
      ".env",
      "AGENTS.md",
      "CLAUDE.md",
      "Dockerfile",
      "docker-compose.coolify.yaml",
      ...scriptPaths,
      "package.json",
      "scripts/coolify-deploy-and-wait.ts",
    ]);
  },
);

test("docker and coolify are two deploy providers", async () => {
  const { lockfile } = expectBuilt(await buildSelection(["docker", "coolify"]));
  expect(Object.keys(lockfile.modules).toSorted()).toEqual(["coolify", "docker"]);
});

test("coolify alone fails with the missing container error suggesting docker", async () => {
  const result = await buildSelection(["coolify"]);
  if (result.ok) throw new Error("expected a resolution failure");
  expect(result.error.code).toBe("requirement_unmet");
  expect(result.error.message).toContain('requires capability "container"');
  expect(result.error.message).toContain("docker");
  expect(result.error.fix).toContain("aokit add docker");
});

test.each(layouts)("docker with hono writes the generic Dockerfile only (%s)", async (layout) => {
  const project = await render(["hono", "docker"], layout);
  const dockerfile = project.read("Dockerfile");
  expect(dockerfile).toContain("bun run --if-present build");
  expect(dockerfile).toContain('CMD ["bun", "run", "start"]');
  expect(dockerfile).not.toMatch(/standalone|\.next|node:/);
  expect(project.has("next.config.ts") || project.has("apps/web/next.config.ts")).toBe(false);
  expect(project.has("docker/entrypoint.d/10-migrate.sh")).toBe(false);
});

test.each([
  ["single", "next.config.ts", "."],
  ["monorepo", "apps/web/next.config.ts", "apps/web"],
] as const)(
  "docker with next builds and starts the standalone server (%s)",
  async (layout, config, web) => {
    const project = await render(["next", "docker"], layout);
    expect(project.read(config)).toContain('output: "standalone"');
    const dockerfile = project.read("Dockerfile");
    expect(dockerfile).toContain(
      `COPY --from=build --chown=bun:bun /app/${web}/.next/standalone ./`,
    );
    expect(dockerfile).toContain(`target=/app/${web}/.next/cache`);
    expect(dockerfile).toContain("bun pm pkg delete scripts.prestart scripts.poststart");
    expect(dockerfile).toContain(`pkg set scripts.start="exec bun ${web}/server.js"`);
    const nodeBinary = dockerfile.indexOf("/usr/local/bin/node /usr/local/bin/node");
    expect(nodeBinary).toBeGreaterThan(-1);
    expect(nodeBinary).toBeLessThan(dockerfile.indexOf("bun run build"));
  },
);

test("next without docker keeps its default output", async () => {
  const project = await render(["next"], "single");
  expect(project.read("next.config.ts")).not.toContain("standalone");
});

test.each(layouts)("both Dockerfiles are pinned, cached and non-root (%s)", async (layout) => {
  for (const base of ["next", "hono"]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one render at a time is enough
    const dockerfile = (await render([base, "docker", "prisma", "dotenvx"], layout)).read(
      "Dockerfile",
    );
    const stages = new Set([...dockerfile.matchAll(/ AS (\w+)$/gm)].map((match) => match[1]));
    const images = [...dockerfile.matchAll(/^FROM (\S+)|--from=(\S+)|^# syntax=(\S+)/gm)]
      .map((match) => match[1] ?? match[2] ?? match[3] ?? "")
      .filter((image) => !stages.has(image));
    expect(images.length).toBeGreaterThanOrEqual(3);
    for (const image of images) expect(image).toMatch(/^[\w./-]+:[\w.-]+@sha256:[0-9a-f]{64}$/);

    const installs = dockerfile.match(/^.*bun install.*$/gm) ?? [];
    expect(installs).toHaveLength(2);
    for (const install of installs) expect(install).toContain("--frozen-lockfile");
    for (const install of installs) expect(install).toContain("--ignore-scripts");
    expect(dockerfile.match(/target=\/root\/\.bun\/install\/cache/g)).toHaveLength(2);

    expect(dockerfile).toContain("bun run --if-present db:generate");
    expect(dockerfile).toContain(
      "--mount=type=secret,id=DOTENV_PRIVATE_KEY_PRODUCTION,env=DOTENV_PRIVATE_KEY_PRODUCTION",
    );
    expect(dockerfile).not.toMatch(/^ARG/m);
    expect(dockerfile.match(/^ENV .*$/gm)?.join("\n")).not.toMatch(/KEY|SECRET|TOKEN|SKIP_/);

    const engineDownload = dockerfile.indexOf("prisma version");
    expect(engineDownload).toBeGreaterThan(dockerfile.lastIndexOf("bun install"));
    expect(engineDownload).toBeLessThan(dockerfile.lastIndexOf("FROM "));

    const release = dockerfile.slice(dockerfile.lastIndexOf("FROM "));
    expect(release).toContain("PORT=3000");
    expect(release.indexOf("USER bun\n")).toBeGreaterThan(release.lastIndexOf("COPY"));
    expect(release).toContain("docker/entrypoint.sh");
    expect(release).toEndWith('\nEXPOSE 3000\nUSER bun\nCMD ["bun", "run", "start"]\n');
  }
});

const seededEnv = readFileSync(join(sourceFiles, "../../dotenvx/files/env.production"), "utf8");
const publicKey = 'DOTENV_PUBLIC_KEY_PRODUCTION="02ab"\n';

test.each([
  ["encrypted", `${publicKey}A=encrypted:x\nexport B="encrypted:y"\n`, []],
  ["seeded", seededEnv, []],
  ["absent", undefined, []],
  ["empty values", `${publicKey}A=\nB=""\nC='' # none\n# D=comment\n`, []],
  ["plain", "# Production values.\nA=plainvalue\n", ["A"]],
  ["emptied key", 'DOTENV_PUBLIC_KEY_PRODUCTION=""\nA=plainvalue\n', ["A"]],
  [
    "partly encrypted",
    `${publicKey}A=encrypted:x\nSTRIPE_KEY=plainvalue\nexport B = "plainvalue"\nC: plainvalue\nD="\nplainvalue"\n`,
    ["STRIPE_KEY", "B", "C", "D"],
  ],
] as const)("the image build checks .env.production: %s", async (_name, content, plainKeys) => {
  if (content !== undefined) await writeWorkspace({ ".env.production": content });
  for (const base of ["next", "hono"]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one render at a time is enough
    const project = await render([base, "docker", "dotenvx"], "single");
    const check = /^RUN (.*check-env\.sh.*)$/m.exec(project.read("Dockerfile"))?.[1] ?? "exit 9";
    // oxlint-disable-next-line eslint/no-await-in-loop -- one shell at a time is enough
    await writeWorkspace({ "docker/check-env.sh": project.read("docker/check-env.sh") });
    // oxlint-disable-next-line eslint/no-await-in-loop -- one shell at a time is enough
    const result = await shell(["sh", "-c", check], workspace);
    expect(result.exitCode).toBe(plainKeys.length === 0 ? 0 : 1);
    expect(result.stderr).toBe(
      plainKeys.length === 0
        ? ""
        : `docker: .env.production has values that are not encrypted: ${plainKeys.join(" ")}. Run \`bun run env:encrypt\`.\n`,
    );
  }
});

test("without dotenvx there is no env file to check", async () => {
  const project = await render(["next", "docker"], "single");
  expect(project.has("docker/check-env.sh")).toBe(false);
  const check = /^RUN (.*check-env\.sh.*)$/m.exec(project.read("Dockerfile"))?.[1] ?? "exit 9";
  expect((await shell(["sh", "-c", check], workspace)).exitCode).toBe(0);
});

test.each(layouts)("the build context never holds .env or .env.keys (%s)", async (layout) => {
  const plain = (await render(["next", "docker"], layout)).read(".dockerignore").split("\n");
  const encrypted = (await render(["next", "docker", "dotenvx"], layout))
    .read(".dockerignore")
    .split("\n");
  for (const pattern of ["**/.env", "**/.env.*", "**/node_modules", "**/.next"]) {
    expect(plain).toContain(pattern);
    expect(encrypted).toContain(pattern);
  }
  expect(plain.filter((pattern) => pattern.startsWith("!"))).toEqual([]);
  expect(encrypted.filter((pattern) => pattern.startsWith("!"))).toEqual(["!.env.production"]);
  expect(encrypted.indexOf("!.env.production")).toBeGreaterThan(encrypted.indexOf("**/.env.*"));
});

test("every shell file passes sh -n", async () => {
  const scripts = [...new Bun.Glob("**/*.sh").scanSync(sourceFiles)].map((path) =>
    path.replaceAll("\\", "/"),
  );
  expect(scripts.toSorted()).toEqual([
    "docker/check-env.sh",
    "docker/entrypoint.d/10-migrate.sh",
    "docker/entrypoint.sh",
    "docker/with-env.encrypted.sh",
    "docker/with-env.plain.sh",
  ]);
  for (const script of scripts) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one shell at a time is enough
    expect(await shell(["sh", "-n", join(sourceFiles, script)], workspace)).toMatchObject({
      exitCode: 0,
      stderr: "",
    });
  }
});

test("the entrypoint runs the hooks in name order, then the start command", async () => {
  const project = await render(["next", "docker"], "single");
  await writeWorkspace({
    "docker/entrypoint.sh": project.read("docker/entrypoint.sh"),
    "docker/with-env.sh": project.read("docker/with-env.sh"),
    "docker/entrypoint.d/20-second.sh": "echo second\n",
    "docker/entrypoint.d/10-first.sh": "echo first\n",
    "docker/entrypoint.d/README.md": "echo ignored\n",
  });
  const result = await shell(["sh", "docker/entrypoint.sh", "echo", "start", "a b"], workspace);
  expect(result).toEqual({ exitCode: 0, stdout: "first\nsecond\nstart a b\n", stderr: "" });
});

test("the entrypoint starts the app when there are no hooks", async () => {
  const project = await render(["hono", "docker"], "single");
  await writeWorkspace({
    "docker/entrypoint.sh": project.read("docker/entrypoint.sh"),
    "docker/with-env.sh": project.read("docker/with-env.sh"),
  });
  const result = await shell(["sh", "docker/entrypoint.sh", "echo", "start"], workspace);
  expect(result).toEqual({ exitCode: 0, stdout: "start\n", stderr: "" });
});

test("a failing hook stops the entrypoint with its exit code", async () => {
  const project = await render(["next", "docker"], "single");
  await writeWorkspace({
    "docker/entrypoint.sh": project.read("docker/entrypoint.sh"),
    "docker/with-env.sh": project.read("docker/with-env.sh"),
    "docker/entrypoint.d/10-fail.sh": "exit 7\n",
    "docker/entrypoint.d/20-later.sh": "echo later\n",
  });
  const result = await shell(["sh", "docker/entrypoint.sh", "echo", "start"], workspace);
  expect(result.exitCode).toBe(7);
  expect(result.stdout).toBe("");
  expect(result.stderr).toContain("10-fail.sh failed with exit code 7");
});

test.each(layouts)(
  "with prisma and dotenvx, migrations then the app run through dotenvx (%s)",
  async (layout) => {
    const project = await render(["next", "docker", "prisma", "dotenvx"], layout);
    await writeWorkspace({
      "docker/entrypoint.sh": project.read("docker/entrypoint.sh"),
      "docker/with-env.sh": project.read("docker/with-env.sh"),
      "docker/entrypoint.d/10-migrate.sh": project.read("docker/entrypoint.d/10-migrate.sh"),
      ".env.production": `${publicKey}A=encrypted:x\n`,
      "node_modules/.bin/dotenvx": '#!/bin/sh\necho "dotenvx $1 $2 $3"\nshift 5\nexec "$@"\n',
      "bin/bun": '#!/bin/sh\necho "bun $*"\n',
    });
    await chmod(join(workspace, "node_modules/.bin/dotenvx"), 0o755);
    await chmod(join(workspace, "bin/bun"), 0o755);
    const path = `${join(workspace, "bin")}:${process.env.PATH ?? ""}`;
    const command = ["sh", "docker/entrypoint.sh", "echo", "start"];

    const withKey = await shell(command, workspace, {
      PATH: path,
      DOTENV_PRIVATE_KEY_PRODUCTION: "stub",
    });
    expect(withKey.stderr).toBe("");
    expect(withKey.stdout).toBe(
      "dotenvx run --strict -f\nbun run db:deploy\ndotenvx run --strict -f\nstart\n",
    );

    const withoutKey = await shell(command, workspace, { PATH: path });
    expect(withoutKey.exitCode).toBe(1);
    expect(withoutKey.stdout).toBe("");
    expect(withoutKey.stderr).toContain("DOTENV_PRIVATE_KEY_PRODUCTION is not set");
  },
);

test.each([
  ["absent", undefined],
  ["seeded", seededEnv],
])("with .env.production %s, the start command needs no key", async (_name, content) => {
  const project = await render(["hono", "docker", "dotenvx"], "single");
  await writeWorkspace({ "docker/with-env.sh": project.read("docker/with-env.sh") });
  if (content !== undefined) await writeWorkspace({ ".env.production": content });
  const result = await shell(["sh", "docker/with-env.sh", "echo", "start"], workspace);
  expect(result).toEqual({ exitCode: 0, stdout: "start\n", stderr: "" });
});

test("docker is one patch bump and its Region names every file it ships", async () => {
  expect(parseManifest(dockerSource).version).toBe("2.0.1");
  const selections = [
    ["next", "docker", "prisma", "dotenvx"],
    ["hono", "docker"],
  ];
  for (const selection of selections) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one render at a time is enough
    const guide = (await render(selection, "single")).read("AGENTS.md");
    for (const { to } of parseManifest(dockerSource).files) expect(guide).toContain(`\`${to}\``);
    expect(guide).toContain("docker build --secret id=DOTENV_PRIVATE_KEY_PRODUCTION .");
    expect(guide).toContain("`SKIP_ENV_VALIDATION=1`");
  }
});

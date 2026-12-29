import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { buildSelection } from "./support/index.ts";

const compiler = join(import.meta.dir, "../../../../node_modules/typescript7/bin/tsc");

const tsconfig = JSON.stringify({
  compilerOptions: {
    target: "esnext",
    module: "preserve",
    moduleResolution: "bundler",
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: ["bun"],
  },
  include: ["src"],
});

const directories: string[] = [];

afterAll(async () => {
  await Promise.all(directories.map((path) => rm(path, { recursive: true, force: true })));
});

async function run(directory: string, args: readonly string[]) {
  const child = Bun.spawn([process.execPath, ...args], {
    cwd: directory,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, output: `${stdout}${stderr}` };
}

/** Writes the rendered Project plus `consumer` to a temporary directory and installs it. */
async function renderProject(names: readonly string[], consumer: string): Promise<string> {
  const built = await buildSelection(names, "single");
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  const directory = await mkdtemp(join(tmpdir(), "aokit-hono-types-"));
  directories.push(directory);
  const files: [string, string | Uint8Array | undefined][] = built.plan.vfs
    .paths()
    .map((path) => [path, built.plan.vfs.read(path)]);
  files.push(["tsconfig.json", tsconfig], ["src/consumer.ts", consumer]);
  await Promise.all(
    files.map(async ([path, content]) => {
      await mkdir(dirname(join(directory, path)), { recursive: true });
      await writeFile(join(directory, path), content ?? "");
    }),
  );
  const installed = await run(directory, ["install"]);
  if (installed.exitCode !== 0) throw new Error(installed.output);
  return directory;
}

const rpcConsumer = `import { createApiClient } from "./api-client/client";

const client = createApiClient("http://localhost:3000");

export async function call(): Promise<string> {
  await client.health.$get();
  const response = await client.echo.$post({ json: { message: "hi" } });
  const body = await response.json();
  const message = "message" in body ? body.message : "";
  // @ts-expect-error -- the body schema requires a string message
  await client.echo.$post({ json: { message: 1 } });
  // @ts-expect-error -- unregistered paths are not part of AppType
  await client.missing.$get();
  return message;
}
`;

const healthConsumer = `import { hc } from "hono/client";

import app, { type AppType } from "./app";

const client = hc<AppType>("http://localhost:3000");

export async function call(): Promise<string> {
  const response = await client.health.$get();
  return (await response.json()).status;
}

const served = await app.request("/health");
console.log(served.status, JSON.stringify(await served.json()));
`;

describe("rendered hono types", () => {
  test("client.echo.$post accepts a valid body and rejects an invalid one", async () => {
    const directory = await renderProject(["hono", "hono-rpc", "hono-zod-validator"], rpcConsumer);
    expect(await run(directory, [compiler, "--project", "tsconfig.json"])).toEqual({
      exitCode: 0,
      output: "",
    });
  }, 120_000);

  test("hono alone, with no routes, types client.health.$get and serves /health", async () => {
    const directory = await renderProject(["hono"], healthConsumer);
    expect(await run(directory, [compiler, "--project", "tsconfig.json"])).toEqual({
      exitCode: 0,
      output: "",
    });
    const served = await run(directory, ["src/consumer.ts"]);
    expect(served.output.trim()).toBe('200 {"status":"ok"}');
  }, 120_000);
});

import { join, resolve } from "node:path";

import type { Exec } from "../real-build/run.ts";
import { runCli } from "./cli.ts";

const exec: Exec = async (command, cwd) => {
  const child = Bun.spawn([...command], {
    cwd,
    env: { ...process.env },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, output: `${stdout}\n${stderr}` };
};

try {
  process.exitCode = await runCli(process.argv.slice(2), {
    exec,
    env: process.env,
    workspaceRoot: resolve(join(import.meta.dir, "..", "..")),
    write: (text) => process.stdout.write(text),
  });
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 2;
}

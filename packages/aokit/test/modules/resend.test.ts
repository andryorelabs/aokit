import { afterAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { parseManifest } from "@aokit/module";
import { z } from "zod";

import resendSource from "../../../../registry-src/resend/module.ts";
import { buildSelection } from "./support/index.ts";

const packageSchema = z.object({
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
});

const resend = parseManifest(resendSource);

async function build(layout: "single" | "monorepo", names: readonly string[] = ["resend"]) {
  const built = await buildSelection(names, layout);
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  return built.plan.vfs;
}

const directories: string[] = [];

afterAll(async () => {
  await Promise.all(directories.map((path) => rm(path, { recursive: true, force: true })));
});

async function writeAt(directory: string, path: string, content: string) {
  await mkdir(dirname(join(directory, path)), { recursive: true });
  await writeFile(join(directory, path), content);
}

const fakeResend = `
export class Resend {
  constructor(apiKey) {
    this.emails = {
      send: async (message) =>
        message.subject === "rejected"
          ? { data: null, error: { message: "domain not verified" } }
          : { data: { id: apiKey + ":" + message.subject }, error: null },
    };
  }
}
`;

const runner = `
import { sendEmail } from "./send-email-core";

globalThis.fetch = () => {
  throw new Error("fetch is blocked");
};

const message = {
  from: "a@example.com",
  to: "b@example.com",
  subject: process.argv[2] ?? "hello",
  html: "<p>hi</p>",
  text: "hi",
};

try {
  console.log(JSON.stringify({ id: await sendEmail(message) }));
} catch (error) {
  console.log(JSON.stringify({ error: error.message }));
}
`;

async function transportProject(): Promise<string> {
  const vfs = await build("single");
  const directory = await mkdtemp(join(tmpdir(), "aokit-resend-"));
  directories.push(directory);
  await writeAt(directory, "send-email-core.ts", String(vfs.read("src/emails/send-email-core.ts")));
  await writeAt(directory, "node_modules/resend/index.js", fakeResend);
  await writeAt(directory, "run.ts", runner);
  return directory;
}

const resultSchema = z.object({ id: z.string().optional(), error: z.string().optional() });

async function send(directory: string, env: Record<string, string>, subject = "hello") {
  const child = Bun.spawn([process.execPath, "--no-env-file", "run.ts", subject], {
    cwd: directory,
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", ...env },
    stdout: "pipe",
    stderr: "inherit",
  });
  return resultSchema.parse(await new Response(child.stdout).json());
}

async function lines(path: string): Promise<unknown[]> {
  const content = await readFile(path, "utf8");
  return content
    .trimEnd()
    .split("\n")
    .map((line): unknown => JSON.parse(line));
}

describe("resend", () => {
  test("single writes the sender under src/emails and the env keys at the root", async () => {
    const vfs = await build("single");
    expect(vfs.has("src/emails/send-email-core.ts")).toBe(true);
    expect(String(vfs.read("src/emails/send-email.ts"))).toContain('import "server-only";');
    expect(vfs.has("src/emails/client.ts")).toBe(false);
    const env = String(vfs.read(".env"));
    expect(env).toMatch(/^EMAIL_TRANSPORT="?capture"?$/m);
    expect(env).toMatch(/^RESEND_API_KEY=(?:"")?$/m);
    expect(env).toContain("EMAIL_CAPTURE_PATH=");
    expect(String(vfs.read(".gitignore"))).toContain(".emails.jsonl");
    const manifest = packageSchema.parse(JSON.parse(String(vfs.read("package.json"))));
    expect(manifest.dependencies).toMatchObject({ resend: "^6.51.2", "server-only": "^0.0.1" });
    expect(manifest.devDependencies).toMatchObject({ "@types/node": "^26.6.6" });
  });

  test("monorepo lands the sender and dependencies under packages/emails", async () => {
    const vfs = await build("monorepo");
    expect(vfs.has("packages/emails/send-email-core.ts")).toBe(true);
    expect(vfs.has("src/emails/send-email-core.ts")).toBe(false);
    const emails = packageSchema.parse(
      JSON.parse(String(vfs.read("packages/emails/package.json"))),
    );
    expect(emails.dependencies).toMatchObject({ resend: "catalog:", "server-only": "catalog:" });
  });

  test.each(["single", "monorepo"] as const)(
    "registers the email schemas in t3-env when selected (%s)",
    async (layout) => {
      const vfs = await build(layout, ["t3-env", "resend"]);
      const path = layout === "single" ? "src/env.ts" : "packages/config/src/env.ts";
      const env = String(vfs.read(path));
      expect(env).toContain("RESEND_API_KEY: z.string().optional()");
      expect(env).toContain("EMAIL_CAPTURE_PATH: z.string().optional()");
      expect(env).toContain(
        'EMAIL_TRANSPORT: z.enum(["resend", "noop", "capture"]).default("resend")',
      );
    },
  );

  test("capture appends one JSON line per email without any network call", async () => {
    const directory = await transportProject();
    const path = join(directory, "captured.jsonl");
    const env = { EMAIL_TRANSPORT: "capture", EMAIL_CAPTURE_PATH: path };
    const first = await send(directory, env, "first");
    const second = await send(directory, env, "second");
    expect(first.id).toBeString();
    expect(second.id).not.toBe(first.id);
    expect(await lines(path)).toEqual([
      {
        id: first.id,
        from: "a@example.com",
        to: "b@example.com",
        subject: "first",
        html: "<p>hi</p>",
        text: "hi",
      },
      expect.objectContaining({ id: second.id, subject: "second" }),
    ]);
  });

  test("capture defaults to .emails.jsonl when the path is empty", async () => {
    const directory = await transportProject();
    await send(directory, { EMAIL_TRANSPORT: "capture", EMAIL_CAPTURE_PATH: "" });
    expect(await lines(join(directory, ".emails.jsonl"))).toHaveLength(1);
  });

  test("noop returns an id and writes nothing", async () => {
    const directory = await transportProject();
    const result = await send(directory, { EMAIL_TRANSPORT: "noop" });
    expect(result.id).toBeString();
    expect(await Bun.file(join(directory, ".emails.jsonl")).exists()).toBe(false);
  });

  test.each([{}, { EMAIL_TRANSPORT: "resend" }])(
    "sends through Resend and names the missing key (%o)",
    async (env) => {
      const directory = await transportProject();
      expect((await send(directory, env)).error).toContain("RESEND_API_KEY");
      expect((await send(directory, { ...env, RESEND_API_KEY: "re_1" })).id).toBe("re_1:hello");
    },
  );

  test("reports a Resend rejection", async () => {
    const directory = await transportProject();
    const result = await send(directory, { RESEND_API_KEY: "re_1" }, "rejected");
    expect(result.error).toContain("domain not verified");
  });

  test("rejects an unknown transport instead of sending", async () => {
    const directory = await transportProject();
    const result = await send(directory, { EMAIL_TRANSPORT: "captur", RESEND_API_KEY: "re_1" });
    expect(result.error).toContain("EMAIL_TRANSPORT");
  });

  test("appends the agents Region with the production settings", async () => {
    const agents = String((await build("single")).read("AGENTS.md"));
    expect(agents).toContain("aokit:begin resend:agents");
    expect(agents).toContain("EMAIL_TRANSPORT=resend");
    expect(agents).toContain("absolute");
    expect(agents).toContain("Upgrading from 1.x");
    expect(agents).toContain("`sendEmail(message)`");
  });

  test("provides email:send and coexists with react-email", async () => {
    expect(resend.provides.map((entry) => entry.capability)).toEqual(["email:send"]);
    const vfs = await build("single", ["react-email", "resend"]);
    expect(vfs.has("src/emails/welcome.tsx")).toBe(true);
    expect(vfs.has("src/emails/send-email.ts")).toBe(true);
  });
});

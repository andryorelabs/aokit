import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { parseManifest } from "@aokit/module";
import { z } from "zod";

import reactEmailSource from "../../../../registry-src/react-email/module.ts";
import { buildPlan } from "../../src/engine/index.ts";
import { mergeProject } from "../../src/merge/index.ts";
import { createMerger } from "../../src/merger/index.ts";
import { driftOf, lockfileOf, vfsOf } from "../merge/harness.ts";
import { buildSelection, draftCatalog } from "./support/index.ts";

const packageSchema = z.object({
  scripts: z.record(z.string(), z.string()).optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
});

const reactEmail = parseManifest(reactEmailSource);

async function build(layout: "single" | "monorepo", names: readonly string[] = ["react-email"]) {
  const built = await buildSelection(names, layout);
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  return built;
}

function parseJson(vfs: { read(path: string): string | Uint8Array | undefined }, path: string) {
  return packageSchema.parse(JSON.parse(String(vfs.read(path))));
}

const layouts = [
  { layout: "single", emails: "src/emails", web: "" },
  { layout: "monorepo", emails: "packages/emails", web: "apps/web/" },
] as const;

const directories: string[] = [];

afterAll(async () => {
  await Promise.all(directories.map((path) => rm(path, { recursive: true, force: true })));
});

async function writeAt(directory: string, path: string, content: string | Uint8Array) {
  await mkdir(dirname(join(directory, path)), { recursive: true });
  await writeFile(join(directory, path), content);
}

const fakeReactEmail = `
export async function render(element) { return "<p>" + element.props.name + "</p>"; }
export function toPlainText(html) { return html.replaceAll(/<[^>]+>/g, ""); }
`;

const released = join(import.meta.dir, "../../../../registry/modules/react-email/1.0.1");

async function seededByRelease1() {
  const manifest: unknown = JSON.parse(readFileSync(join(released, "module.json"), "utf8"));
  const plan = await buildPlan({
    modules: [
      {
        manifest: parseManifest(manifest),
        readFile: (from) => readFileSync(join(released, from), "utf8"),
      },
    ],
    layout: "single",
    answers: {},
    catalog: draftCatalog(),
    context: { now: new Date(0), random: () => 0.5, env: {} },
  });
  return {
    "AGENTS.md": String(plan.vfs.read("AGENTS.md")),
    "src/emails/welcome.tsx": {
      content: String(plan.vfs.read("src/emails/welcome.tsx")),
      ownership: "seed" as const,
    },
  };
}

describe("react-email", () => {
  test("updating a 1.x Project keeps the seed template and ships the upgrade step", async () => {
    const seeded = await seededByRelease1();
    const user: Record<string, string> = {
      "AGENTS.md": seeded["AGENTS.md"],
      "src/emails/welcome.tsx": seeded["src/emails/welcome.tsx"].content,
    };
    const result = await mergeProject({
      base: vfsOf(seeded),
      next: await build("single"),
      readUser: (path) => Promise.resolve(user[path]),
      lockfile: lockfileOf(seeded),
      merger: createMerger(),
      driftOf,
    });
    expect(result.conflicts).toEqual([]);
    expect(result.plan.changes.map((change) => change.path)).not.toContain(
      "src/emails/welcome.tsx",
    );
    const agents = String(result.vfs.read("AGENTS.md"));
    expect(agents).toContain("Upgrading from 1.x");
    expect(agents).toContain("import the components from `react-email`");
  });

  test("single writes the template under src/emails and the scripts at the root", async () => {
    const { plan } = await build("single");
    expect(plan.vfs.has("src/emails/welcome.tsx")).toBe(true);
    const manifest = parseJson(plan.vfs, "package.json");
    expect(manifest.scripts).toMatchObject({
      "email:build": "bun run --cwd src/emails email build --dir .",
      "email:dev": "bun run --cwd src/emails email dev --dir .",
      "email:export": "bun run --cwd src/emails email export --dir .",
    });
    expect(manifest.dependencies).toMatchObject({ "react-email": "^6.11.8" });
    expect(manifest.devDependencies).toMatchObject({ "@types/react": "^19.3.0" });
  });

  test("monorepo lands the template and dependencies under packages/emails", async () => {
    const { plan } = await build("monorepo");
    expect(plan.vfs.has("packages/emails/welcome.tsx")).toBe(true);
    expect(plan.vfs.has("src/emails/welcome.tsx")).toBe(false);
    expect(parseJson(plan.vfs, "package.json").scripts).toMatchObject({
      "email:dev": "bun run --cwd packages/emails email dev --dir .",
    });
    const emails = parseJson(plan.vfs, "packages/emails/package.json");
    expect(emails.dependencies).toMatchObject({ "react-email": "catalog:", react: "catalog:" });
  });

  test.each(layouts)(
    "no file or dependency names @react-email/components ($layout)",
    async ({ layout }) => {
      const { plan } = await build(layout);
      const naming = plan.vfs
        .paths()
        .filter((path) => String(plan.vfs.read(path)).includes("@react-email/components"));
      expect(naming).toEqual([]);
    },
  );

  test.each(layouts)(
    "the welcome template uses the shared Tailwind theme ($layout)",
    async ({ layout, emails }) => {
      const { plan } = await build(layout);
      const welcome = String(plan.vfs.read(`${emails}/welcome.tsx`));
      expect(welcome).toContain('from "./_shared/email-tailwind"');
      expect(welcome).toContain("<EmailTailwind>");
      const tailwind = String(plan.vfs.read(`${emails}/_shared/email-tailwind.tsx`));
      expect(tailwind).toContain("export function EmailTailwind({ children }: PropsWithChildren)");
      expect(tailwind).toContain('from "./email-theme"');
      expect(plan.vfs.has(`${emails}/_shared/email-theme.ts`)).toBe(true);
    },
  );

  test("renderEmail returns HTML and plain text", async () => {
    const { plan } = await build("single");
    const directory = await mkdtemp(join(tmpdir(), "aokit-react-email-"));
    directories.push(directory);
    await writeAt(
      directory,
      "render-email.ts",
      String(plan.vfs.read("src/emails/render-email.ts")),
    );
    await writeAt(directory, "node_modules/react-email/index.js", fakeReactEmail);
    await writeAt(
      directory,
      "run.ts",
      'import { renderEmail } from "./render-email";\nconsole.log(JSON.stringify(await renderEmail({ props: { name: "Ada" } } as never)));\n',
    );
    const child = Bun.spawn([process.execPath, "--no-env-file", "run.ts"], {
      cwd: directory,
      stdout: "pipe",
      stderr: "inherit",
    });
    expect(await new Response(child.stdout).json()).toEqual({ html: "<p>Ada</p>", text: "Ada" });
  });

  test.each(layouts)("next transpiles the render packages ($layout)", async ({ layout, web }) => {
    const { plan } = await build(layout, ["next", "react-email"]);
    const config = String(plan.vfs.read(`${web}next.config.ts`));
    expect(config).toContain('transpilePackages: string[] = ["@react-email/render", "prettier"];');
  });

  test("appends the agents Region", async () => {
    const { plan } = await build("single");
    expect(String(plan.vfs.read("AGENTS.md"))).toContain("aokit:begin react-email:agents");
  });

  test("renders without resend and without a web base", async () => {
    const { plan } = await build("single");
    expect(plan.vfs.has("src/emails/send-email.ts")).toBe(false);
    expect(plan.vfs.has("next.config.ts")).toBe(false);
  });

  test("coexists with a web base", async () => {
    const { plan } = await build("single", ["vite-react", "react-email"]);
    expect(plan.vfs.has("src/emails/welcome.tsx")).toBe(true);
  });

  test("provides email:templates and declares no requirements", () => {
    expect(reactEmail.provides.map((entry) => entry.capability)).toEqual(["email:templates"]);
    expect(reactEmail.requires).toEqual([]);
  });
});

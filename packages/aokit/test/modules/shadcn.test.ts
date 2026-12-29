import { describe, expect, test } from "bun:test";

import { z } from "zod";

import { buildSelection } from "./support/index.ts";

const packageSchema = z.object({
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
});

const componentsSchema = z.object({
  rsc: z.boolean(),
  aliases: z.record(z.string(), z.string()),
});

const colorTokens = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "accent",
  "accent-foreground",
  "destructive",
  "border",
  "input",
  "ring",
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
  "sidebar",
  "sidebar-foreground",
  "sidebar-primary",
  "sidebar-primary-foreground",
  "sidebar-accent",
  "sidebar-accent-foreground",
  "sidebar-border",
  "sidebar-ring",
];

/** The body of the first top-level block opened by `selector`. */
function block(css: string, selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  return start === -1 ? "" : css.slice(start, css.indexOf("}", start));
}

const selection = ["vite-react", "tailwind4", "base-ui", "shadcn"];

async function build(layout: "single" | "monorepo", names: readonly string[] = selection) {
  const built = await buildSelection(names, layout);
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  return built.plan.vfs;
}

describe("shadcn", () => {
  test("writes components.json aliases that match the shared-ui Target (single)", async () => {
    const vfs = await build("single");
    const config = componentsSchema.parse(JSON.parse(String(vfs.read("components.json"))));
    expect(config.aliases).toMatchObject({
      ui: "./src/components/ui",
      lib: "./src/components/lib",
      utils: "./src/components/lib/utils",
    });
    expect(String(vfs.read("src/components/lib/utils.ts"))).toContain("twMerge");
    expect(String(vfs.read("src/components/ui/sonner.tsx"))).toContain("sonner");
  });

  test("writes components.json aliases that match the shared-ui Target (monorepo)", async () => {
    const vfs = await build("monorepo");
    const config = componentsSchema.parse(JSON.parse(String(vfs.read("apps/web/components.json"))));
    expect(config.aliases).toMatchObject({
      ui: "../../packages/ui/ui",
      utils: "../../packages/ui/lib/utils",
    });
    expect(vfs.paths()).toContain("packages/ui/lib/utils.ts");
  });

  test("contributes theme tokens and the animation import to the stylesheet", async () => {
    const css = String((await build("single")).read("src/styles.css"));
    expect(css).toContain("tw-animate-css");
    expect(css).toContain("--background");
    expect(css).toContain("--color-primary");
  });

  test("adds the dark variant and the shadcn stylesheet", async () => {
    const css = String((await build("single")).read("src/styles.css"));
    expect(css).toContain('@import "shadcn/tailwind.css";');
    expect(css).toContain("@custom-variant dark (&:is(.dark *));");
  });

  test.each(colorTokens)("defines %s in light, dark and theme", async (token) => {
    const css = String((await build("single")).read("src/styles.css"));
    expect(block(css, ":root")).toContain(`--${token}:`);
    expect(block(css, ".dark")).toContain(`--${token}:`);
    expect(block(css, "@theme inline")).toContain(`--color-${token}: var(--${token})`);
  });

  test("gives every light token a dark and a theme counterpart", async () => {
    const css = String((await build("single")).read("src/styles.css"));
    const light = [...block(css, ":root").matchAll(/--([\w-]+):/g)].map((match) => match[1]);
    expect(new Set(light)).toEqual(new Set([...colorTokens, "radius"]));
    expect(block(css, "@theme inline")).toContain("--radius-lg: var(--radius)");
  });

  test.each([
    ["next", "single", "components.json", true],
    ["next", "monorepo", "apps/web/components.json", true],
    ["vite-react", "single", "components.json", false],
    ["vite-react", "monorepo", "apps/web/components.json", false],
  ] as const)("sets rsc for %s (%s)", async (base, layout, path, rsc) => {
    const vfs = await build(layout, [base, "tailwind4", "base-ui", "shadcn"]);
    expect(componentsSchema.parse(JSON.parse(String(vfs.read(path)))).rsc).toBe(rsc);
  });

  test("places its dependencies per Target", async () => {
    const single = packageSchema.parse(
      JSON.parse(String((await build("single")).read("package.json"))),
    );
    expect(single.dependencies).toMatchObject({ clsx: "^2.1.1", sonner: "^2.0.8" });
    expect(single.devDependencies).toMatchObject({
      shadcn: "^4.24.1",
      "tw-animate-css": "^1.4.0",
    });
    const ui = packageSchema.parse(
      JSON.parse(String((await build("monorepo")).read("packages/ui/package.json"))),
    );
    expect(ui.dependencies).toMatchObject({
      clsx: "catalog:",
      sonner: "catalog:",
      react: "catalog:",
    });
    expect(ui.devDependencies).toMatchObject({ "@types/react": "catalog:" });
    const web = packageSchema.parse(
      JSON.parse(String((await build("monorepo")).read("apps/web/package.json"))),
    );
    expect(web.devDependencies).toMatchObject({ shadcn: "catalog:", "tw-animate-css": "catalog:" });
  });

  test("ships its skill and appends the agents Region", async () => {
    const vfs = await build("single");
    expect(String(vfs.read(".claude/skills/shadcn/SKILL.md"))).toContain("name: shadcn");
    expect(String(vfs.read("AGENTS.md"))).toContain("aokit:begin shadcn:agents");
  });

  test.each([
    [["vite-react", "tailwind4", "shadcn"], "ui:primitives"],
    [["vite-react", "base-ui", "shadcn"], "styles.theme"],
    [["base-ui", "tailwind4", "shadcn"], "web:react"],
  ])("fails without %p, naming the missing requirement", async (names, missing) => {
    const built = await buildSelection(names, "single");
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.error.message).toContain(missing);
  });
});

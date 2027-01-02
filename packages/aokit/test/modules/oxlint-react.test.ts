import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { z } from "zod";

import { buildSelection } from "./support/index.ts";

type Layout = "single" | "monorepo";

const repositoryRoot = join(import.meta.dir, "..", "..", "..", "..");
const oxlint = join(repositoryRoot, "node_modules", "oxlint", "bin", "oxlint");
const selection = ["vite-react", "oxc", "oxlint-react"] as const;
const configPaths = {
  single: ".oxlintrc.json",
  monorepo: "packages/config/.oxlintrc.json",
} as const;

const plainNativeErrors = [
  "jsx-a11y/role-supports-aria-props",
  "jsx-a11y/anchor-has-content",
  "jsx-a11y/anchor-is-valid",
  "jsx-a11y/aria-activedescendant-has-tabindex",
  "jsx-a11y/aria-props",
  "jsx-a11y/aria-proptypes",
  "jsx-a11y/aria-role",
  "jsx-a11y/aria-unsupported-elements",
  "jsx-a11y/autocomplete-valid",
  "jsx-a11y/click-events-have-key-events",
  "jsx-a11y/heading-has-content",
  "jsx-a11y/html-has-lang",
  "jsx-a11y/iframe-has-title",
  "jsx-a11y/img-redundant-alt",
  "jsx-a11y/label-has-associated-control",
  "jsx-a11y/media-has-caption",
  "jsx-a11y/mouse-events-have-key-events",
  "jsx-a11y/no-access-key",
  "jsx-a11y/no-autofocus",
  "jsx-a11y/no-distracting-elements",
  "jsx-a11y/role-has-required-aria-props",
  "jsx-a11y/scope",
  "jsx-a11y/tabindex-no-positive",
  "react/error-boundaries",
  "react/globals",
  "react/immutability",
  "react/refs",
  "react/set-state-in-effect",
  "react/set-state-in-render",
  "react/static-components",
  "react/use-memo",
  "react/jsx-key",
  "react/display-name",
  "react/jsx-no-comment-textnodes",
  "react/jsx-no-duplicate-props",
  "react/jsx-no-undef",
  "react/no-children-prop",
  "react/no-danger-with-children",
  "react/no-direct-mutation-state",
  "react/no-find-dom-node",
  "react/no-is-mounted",
  "react/no-render-return-value",
  "react/no-string-refs",
  "react/no-unescaped-entities",
  "react/require-render-return",
  "react/rules-of-hooks",
];

const listRoles = ["listbox", "menu", "menubar", "radiogroup", "tablist", "tree", "treegrid"];
const keyboardHandlers = ["onKeyUp", "onKeyDown", "onKeyPress"];
const pointerHandlers = ["onClick", "onMouseDown", "onMouseUp", "onKeyPress", "onKeyDown"];

const nativeRules: Record<string, unknown> = {
  ...Object.fromEntries(plainNativeErrors.map((rule) => [rule, "error"])),
  "react/exhaustive-deps": "warn",
  "react/incompatible-library": "warn",
  "react/unsupported-syntax": "warn",
  "jsx-a11y/alt-text": ["error", { elements: ["img"], img: ["Image"] }],
  "jsx-a11y/interactive-supports-focus": [
    "error",
    {
      tabbable: ["button", "checkbox", "link", "searchbox", "spinbutton", "switch", "textbox"],
    },
  ],
  "jsx-a11y/no-noninteractive-element-interactions": [
    "error",
    {
      handlers: ["onClick", "onError", "onLoad", ...pointerHandlers.slice(1), "onKeyUp"],
      alert: keyboardHandlers,
      body: ["onError", "onLoad"],
      dialog: keyboardHandlers,
      iframe: ["onError", "onLoad"],
      img: ["onError", "onLoad"],
    },
  ],
  "jsx-a11y/no-noninteractive-element-to-interactive-role": [
    "error",
    {
      ul: listRoles,
      ol: listRoles,
      li: ["menuitem", "menuitemradio", "menuitemcheckbox", "option", "row", "tab", "treeitem"],
      table: ["grid"],
      td: ["gridcell"],
      fieldset: ["radiogroup", "presentation"],
    },
  ],
  "jsx-a11y/no-static-element-interactions": [
    "error",
    { allowExpressionValues: true, handlers: [...pointerHandlers, "onKeyUp"] },
  ],
};

const jsPluginRules: Record<string, unknown> = {
  "jsx-a11y-js/no-interactive-element-to-noninteractive-role": [
    "error",
    { tr: ["none", "presentation"], canvas: ["img"] },
  ],
  "jsx-a11y-js/no-noninteractive-tabindex": [
    "error",
    { tags: [], roles: ["tabpanel"], allowExpressionValues: true },
  ],
  "jsx-a11y-js/no-redundant-roles": "error",
  "react-hooks-js/config": "error",
  "react-hooks-js/gating": "error",
  "react-hooks-js/preserve-manual-memoization": "error",
  "react-hooks-js/purity": "error",
};

const jsPlugins = [
  { name: "react-hooks-js", specifier: "eslint-plugin-react-hooks" },
  { name: "jsx-a11y-js", specifier: "eslint-plugin-jsx-a11y" },
];

const configSchema = z.object({
  plugins: z.array(z.string()),
  jsPlugins: z.array(z.unknown()),
  rules: z.record(z.string(), z.unknown()),
  overrides: z.array(z.object({ rules: z.record(z.string(), z.unknown()) })),
});

const packageSchema = z.object({
  devDependencies: z.record(z.string(), z.string()).optional(),
});

const reportSchema = z.object({ diagnostics: z.array(z.object({ code: z.string() })) });

const printedSchema = z.object({ rules: z.record(z.string(), z.unknown()) });

async function build(layout: Layout, modules: readonly string[] = selection) {
  const built = await buildSelection(modules, layout);
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  return built.plan.vfs;
}

function parsed(text: string | Uint8Array | undefined): unknown {
  return JSON.parse(String(text));
}

async function renderedConfig(layout: Layout, modules: readonly string[] = selection) {
  return configSchema.parse(parsed((await build(layout, modules)).read(configPaths[layout])));
}

function unprefixed(rule: string): string {
  return rule.replace(/^eslint\//u, "");
}

/**
 * A stand-in for a jsPlugin that aokit does not install: each contributed rule of the alias reports
 * once, so a run proves the alias, the specifier and the rule ids line up.
 */
function stubPlugin(alias: string): string {
  const names = Object.keys(jsPluginRules)
    .filter((rule) => rule.startsWith(`${alias}/`))
    .map((rule) => rule.slice(alias.length + 1));
  return `const rule = {
  meta: { schema: [{ type: "object" }] },
  create: (context) => ({ Program: (node) => context.report({ node, message: "stub" }) }),
};
export default { meta: { name: "stub" }, rules: Object.fromEntries(${JSON.stringify(names)}.map((name) => [name, rule])) };
`;
}

async function runOxlint(layout: Layout, args: readonly string[]): Promise<string> {
  const vfs = await build(layout);
  const directory = await mkdtemp(join(tmpdir(), "aokit-oxlint-react-"));
  try {
    const files = new Map<string, string | Uint8Array>(
      vfs.paths().map((path) => [path, vfs.read(path) ?? ""]),
    );
    for (const { name, specifier } of jsPlugins) {
      files.set(`node_modules/${specifier}/package.json`, '{"type":"module","main":"index.js"}');
      files.set(`node_modules/${specifier}/index.js`, stubPlugin(name));
    }
    files.set(
      "sample.jsx",
      `import { useState } from "react";

export function Sample({ open }) {
  if (open) {
    useState(0);
  }
  return <img src="/sample.png" />;
}
`,
    );
    await Promise.all(
      [...files].map(async ([path, content]) => {
        await mkdir(dirname(join(directory, path)), { recursive: true });
        await writeFile(join(directory, path), content);
      }),
    );
    await symlink(
      join(repositoryRoot, "node_modules", ".bin"),
      join(directory, "node_modules", ".bin"),
      "dir",
    );
    const lint = Bun.spawn(
      [process.execPath, oxlint, "-c", configPaths[layout], ...args, "sample.jsx"],
      { cwd: directory, stdout: "pipe", stderr: "pipe" },
    );
    const output = await new Response(lint.stdout).text();
    await lint.exited;
    return output;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe("oxlint-react", () => {
  test.each(["single", "monorepo"] as const)(
    "contributes the reference rules, options and jsPlugin aliases (%s)",
    async (layout) => {
      const config = await renderedConfig(layout);
      expect(Object.keys(nativeRules)).toHaveLength(54);
      expect(Object.keys(jsPluginRules)).toHaveLength(7);
      for (const plugin of ["react", "jsx-a11y"]) expect(config.plugins).toContain(plugin);
      for (const plugin of jsPlugins) expect(config.jsPlugins).toContainEqual(plugin);
      expect(config.rules).toMatchObject({ ...nativeRules, ...jsPluginRules });
    },
  );

  test("turns no rule already set by oxc or by oxlint-next", async () => {
    const base = await renderedConfig("single", ["vite-react", "oxc"]);
    const taken = new Set(
      [base.rules, ...base.overrides.map((override) => override.rules)]
        .flatMap((rules) => Object.keys(rules))
        .map(unprefixed),
    );
    const contributed = async (module: string, web: string) => {
      const config = await renderedConfig("single", [web, "oxc", module]);
      return Object.keys(config.rules).filter((rule) => !Object.hasOwn(base.rules, rule));
    };
    const react = await contributed("oxlint-react", "vite-react");
    const next = await contributed("oxlint-next", "next");
    expect([...react, ...next].map(unprefixed).filter((rule) => taken.has(rule))).toEqual([]);
    expect(react.filter((rule) => next.includes(rule))).toEqual([]);
  });

  test.each(["single", "monorepo"] as const)(
    "the installed Oxlint enables no react or jsx-a11y rule beyond the reference (%s)",
    async (layout) => {
      const { rules } = printedSchema.parse(
        JSON.parse(await runOxlint(layout, ["--print-config"])),
      );
      const enabled = Object.entries(rules)
        .filter(([rule, severity]) => /^(react|jsx_a11y)\//u.test(rule) && severity !== "allow")
        .map(([rule]) => rule.replace("jsx_a11y", "jsx-a11y"));
      expect(enabled.toSorted()).toEqual(Object.keys(nativeRules).toSorted());
    },
  );

  test.each(["single", "monorepo"] as const)(
    "the installed Oxlint reports a conditional hook, a missing alt and each jsPlugin rule (%s)",
    async (layout) => {
      const codes = reportSchema
        .parse(JSON.parse(await runOxlint(layout, ["--format", "json"])))
        .diagnostics.map((diagnostic) => diagnostic.code);
      expect(codes).toContain("react-hooks(rules-of-hooks)");
      expect(codes).toContain("jsx-a11y(alt-text)");
      expect(codes).not.toContain("react(react-in-jsx-scope)");
      for (const rule of Object.keys(jsPluginRules)) {
        const [alias, name] = rule.split("/");
        expect(codes).toContain(`${alias}(${name})`);
      }
    },
  );

  test.each(["single", "monorepo"] as const)(
    "places its dependencies at the root (%s)",
    async (layout) => {
      const manifest = packageSchema.parse(parsed((await build(layout)).read("package.json")));
      expect(manifest.devDependencies).toMatchObject({
        "eslint-plugin-jsx-a11y": "^6.10.2",
        "eslint-plugin-react-hooks": "^7.1.1",
      });
    },
  );

  test.each(["single", "monorepo"] as const)(
    "resolves next to eslint-react and says which linter owns the React rules (%s)",
    async (layout) => {
      const vfs = await build(layout, [...selection, "eslint", "eslint-react"]);
      const agents = String(vfs.read("AGENTS.md"));
      expect(agents).toContain("aokit:begin oxlint-react:agents");
      expect(agents).toContain("Oxlint owns the React");
    },
  );

  test("fails without a React base, naming web:react", async () => {
    const built = await buildSelection(["oxc", "oxlint-react"], "single");
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.error.message).toContain("web:react");
  });

  test("fails without oxc, naming the lint Extension point", async () => {
    const built = await buildSelection(["vite-react", "oxlint-react"], "single");
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.error.message).toContain("lint.");
  });
});

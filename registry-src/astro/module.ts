import { defineModule } from "@aokit/module";

export default defineModule({
  name: "astro",
  version: "1.2.1",
  description: "Astro web app with React islands and static output.",
  provides: [
    { capability: "web", cardinality: { max: 1 } },
    { capability: "web:react", cardinality: { max: 1 } },
    { capability: "web:static", cardinality: { max: 1 } },
  ],
  files: [
    {
      from: "files/astro.config.ts",
      to: "astro.config.ts",
      target: "web",
      ownership: "managed",
    },
    { from: "files/tsconfig.json", to: "tsconfig.json", target: "web", ownership: "seed" },
    {
      from: "files/tsconfig.check.json",
      to: "tsconfig.check.json",
      target: "web",
      ownership: "managed",
    },
    { from: "files/styles.ts", to: "src/styles.ts", target: "web", ownership: "managed" },
    {
      from: "files/Layout.astro",
      to: "src/layouts/Layout.astro",
      target: "web",
      ownership: "managed",
    },
    { from: "files/index.astro", to: "src/pages/index.astro", target: "web", ownership: "seed" },
    {
      from: "files/Counter.tsx",
      to: "src/components/Counter.tsx",
      target: "web",
      ownership: "seed",
    },
    {
      from: "files/skill/SKILL.md",
      to: ".claude/skills/astro-page/SKILL.md",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/version-test/bun.ts",
      to: "tests/astro-typescript.test.ts",
      target: "root",
      ownership: "managed",
      when: "test-runner:bun",
    },
    {
      from: "files/version-test/vitest.ts",
      to: "tests/astro-typescript.test.ts",
      target: "root",
      ownership: "managed",
      when: "test-runner:vitest",
    },
  ],
  deps: {
    dependencies: {
      "@astrojs/react": { range: "catalog" },
      astro: { range: "catalog" },
      react: { range: "catalog" },
      "react-dom": { range: "catalog" },
    },
    devDependencies: {
      "@astrojs/ts-content-mapper": { range: "catalog" },
      "@types/react": { range: "catalog" },
      "@types/react-dom": { range: "catalog" },
      typescript: { range: "npm:@typescript/typescript6@6.0.2" },
      typescript7: { range: "catalog", pinGroup: "typescript7" },
      vite: { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## astro\n\n- `bun run dev`, `bun run build` (static output) and `bun run preview`.\n- `bun run typecheck` runs `astro sync` first and checks `.astro` files through `tsconfig.check.json`.\n- Import global stylesheets from `src/styles.ts`, never from single pages.\n- Add integrations and Vite plugins to the `integrations` and `plugins` arrays in `astro.config.ts`.\n- A React component ships no JavaScript without a `client:*` directive.\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: ".gitignore",
      region: "astro",
      content: "node_modules\ndist\n.astro\n*.tsbuildinfo\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          dev: "bun run --cwd {{target:web}} astro dev",
          build: "bun run --cwd {{target:web}} astro build",
          preview: "bun run --cwd {{target:web}} astro preview",
          typecheck:
            "bun run --cwd {{target:web}} astro sync && bun run --cwd {{target:web}} node_modules/typescript7/bin/tsc -p tsconfig.check.json --runExternalCode",
        },
      },
    },
    {
      op: "mergeJson",
      target: "root",
      file: "knip.json",
      value: { ignoreDependencies: ["@astrojs/ts-content-mapper", "typescript7"] },
      when: "unused-code",
    },
  ],
  extensionPoints: [
    {
      name: "astro.integrations",
      version: "1.0.0",
      target: "web",
      kind: "array",
      anchor: "integrations",
      file: "astro.config.ts",
    },
    {
      name: "vite.plugins",
      version: "1.0.0",
      target: "web",
      kind: "array",
      anchor: "plugins",
      file: "astro.config.ts",
    },
    {
      name: "web.styles",
      version: "1.0.0",
      target: "web",
      kind: "import-list",
      anchor: "stylesheets",
      file: "src/styles.ts",
    },
  ],
});

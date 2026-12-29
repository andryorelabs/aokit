import { defineModule } from "@aokit/module";

export default defineModule({
  name: "vite-react",
  version: "1.5.0",
  description: "Vite and React single-page web app with the React Compiler.",
  provides: [
    { capability: "web", cardinality: { max: 1 } },
    { capability: "web:spa", cardinality: { max: 1 } },
    { capability: "web:react", cardinality: { max: 1 } },
    { capability: "web:static", cardinality: { max: 1 } },
  ],
  files: [
    { from: "files/index.html", to: "index.html", target: "web", ownership: "managed" },
    { from: "files/vite.config.ts", to: "vite.config.ts", target: "web", ownership: "managed" },
    { from: "files/tsconfig.json", to: "tsconfig.json", target: "web", ownership: "seed" },
    { from: "files/main.tsx", to: "src/main.tsx", target: "web", ownership: "managed" },
    { from: "files/providers.tsx", to: "src/providers.tsx", target: "web", ownership: "managed" },
    { from: "files/router.tsx", to: "src/router.tsx", target: "web", ownership: "managed" },
    {
      from: "files/version-test/bun.test.ts",
      to: "tests/vite-react-typescript.test.ts",
      target: "root",
      ownership: "managed",
      when: "test-runner:bun",
    },
    {
      from: "files/version-test/vitest.test.ts",
      to: "tests/vite-react-typescript.test.ts",
      target: "root",
      ownership: "managed",
      when: "test-runner:vitest",
    },
  ],
  deps: {
    dependencies: {
      react: { range: "catalog" },
      "react-dom": { range: "catalog" },
    },
    devDependencies: {
      "@babel/core": { range: "catalog" },
      "@rolldown/plugin-babel": { range: "catalog" },
      "@types/react": { range: "catalog" },
      "@types/react-dom": { range: "catalog" },
      "@vitejs/plugin-react": { range: "catalog" },
      "babel-plugin-react-compiler": { range: "catalog" },
      typescript: { range: "npm:@typescript/typescript6@6.0.2" },
      typescript7: { range: "catalog" },
      vite: { range: "catalog" },
    },
  },
  migrations: [
    {
      from: ">=1.0.0 <1.1.0",
      to: "1.1.0",
      stage: "after",
      script: "migrations/routes-to-router.after.js",
    },
  ],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## vite-react\n\nVite and React provide the web Target as a single-page app.\n\nKey files:\n\n- `index.html`: the HTML entry of the web Target.\n- `vite.config.ts`: Vite configuration and plugins; React Compiler runs through `@rolldown/plugin-babel`.\n- `src/main.tsx`: mounts the app and imports the stylesheets other Modules register.\n- `src/providers.tsx`: wraps the app in its providers.\n- `src/router.tsx`: the route table; other Modules register routes here.\n- `tsconfig.json`: TypeScript options for the web Target, yours to edit.\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: ".gitignore",
      region: "vite-react",
      content: "node_modules\ndist\n*.tsbuildinfo\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          dev: "bun run --cwd {{target:web}} vite",
          build: "bun run --cwd {{target:web}} vite build",
          preview: "bun run --cwd {{target:web}} vite preview",
          typecheck: "bun run --cwd {{target:web}} node_modules/typescript7/bin/tsc --noEmit",
        },
      },
    },
    {
      op: "mergeJson",
      target: "root",
      file: "knip.json",
      value: { ignoreDependencies: ["typescript7"] },
      when: "unused-code",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "knip.json",
      value: { ignoreDependencies: ["@typescript/typescript6"] },
      when: ["unused-code", "test-runner"],
    },
  ],
  extensionPoints: [
    {
      name: "vite.plugins",
      version: "1.0.0",
      target: "web",
      kind: "array",
      anchor: "plugins",
      file: "vite.config.ts",
    },
    {
      name: "web.styles",
      version: "1.0.0",
      target: "web",
      kind: "import-list",
      anchor: "root",
      file: "src/main.tsx",
    },
    {
      name: "web.providers",
      version: "1.0.0",
      target: "web",
      kind: "array",
      anchor: "providers",
      file: "src/providers.tsx",
    },
    {
      name: "web.routes",
      version: "1.0.0",
      target: "web",
      kind: "array",
      anchor: "routes",
      file: "src/router.tsx",
    },
  ],
});

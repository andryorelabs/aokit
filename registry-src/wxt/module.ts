import { defineModule } from "@aokit/module";

export default defineModule({
  name: "wxt",
  version: "1.2.0",
  description: "Browser extension built with WXT and React.",
  provides: [{ capability: "extension", cardinality: { max: 1 } }],
  files: [
    {
      from: "files/wxt.config.ts",
      to: "wxt.config.ts",
      target: "extension",
      ownership: "seed",
      unless: "web:extension",
    },
    {
      from: "files/wxt.config.ts",
      to: "wxt.config.ts",
      target: "web",
      ownership: "seed",
      when: "web:extension",
    },
    {
      from: "files/extension.tsconfig.json",
      to: "tsconfig.json",
      target: "extension",
      ownership: "seed",
      unless: "web:extension",
    },
    {
      from: "files/extension.tsconfig.json",
      to: "tsconfig.json",
      target: "web",
      ownership: "seed",
      when: "web:extension",
    },
    {
      from: "files/entrypoints/background.ts",
      to: "entrypoints/background.ts",
      target: "extension",
      ownership: "seed",
      unless: "web:extension",
    },
    {
      from: "files/entrypoints/background.ts",
      to: "entrypoints/background.ts",
      target: "web",
      ownership: "seed",
      when: "web:extension",
    },
    {
      from: "files/entrypoints/popup/index.html",
      to: "entrypoints/popup/index.html",
      target: "extension",
      ownership: "seed",
      unless: "web:extension",
    },
    {
      from: "files/entrypoints/popup/index.html",
      to: "entrypoints/popup/index.html",
      target: "web",
      ownership: "seed",
      when: "web:extension",
    },
    {
      from: "files/entrypoints/popup/App.tsx",
      to: "entrypoints/popup/App.tsx",
      target: "extension",
      ownership: "seed",
      unless: "web:extension",
    },
    {
      from: "files/entrypoints/popup/App.tsx",
      to: "entrypoints/popup/App.tsx",
      target: "web",
      ownership: "seed",
      when: "web:extension",
    },
    {
      from: "files/entrypoints/popup/main.tsx",
      to: "entrypoints/popup/main.tsx",
      target: "extension",
      ownership: "managed",
      unless: "web:extension",
    },
    {
      from: "files/entrypoints/popup/main.web.tsx",
      to: "entrypoints/popup/main.tsx",
      target: "web",
      ownership: "managed",
      when: "web:extension",
    },
    {
      from: "files/entrypoints/popup/providers.tsx",
      to: "entrypoints/popup/providers.tsx",
      target: "web",
      ownership: "managed",
      when: "web:extension",
    },
    {
      from: "files/src/styles.ts",
      to: "src/styles.ts",
      target: "web",
      ownership: "managed",
      when: "web:extension",
    },
    {
      from: "files/src/css.d.ts",
      to: "src/css.d.ts",
      target: "web",
      ownership: "seed",
      when: "web:extension",
    },
    {
      from: "files/tests/typescript.bun.ts",
      to: "tests/wxt-typescript.test.ts",
      target: "root",
      ownership: "seed",
      when: "test-runner:bun",
    },
    {
      from: "files/tests/typescript.vitest.ts",
      to: "tests/wxt-typescript.test.ts",
      target: "root",
      ownership: "seed",
      when: "test-runner:vitest",
    },
    {
      from: "files/skill/SKILL.md",
      to: ".claude/skills/wxt/SKILL.md",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    dependencies: {
      "@wxt-dev/module-react": { range: "catalog" },
      react: { range: "catalog" },
      "react-dom": { range: "catalog" },
      wxt: { range: "catalog" },
    },
    devDependencies: {
      "@types/react": { range: "catalog" },
      "@types/node": { range: "catalog", target: "root", when: "test-runner:vitest" },
      "@types/react-dom": { range: "catalog" },
      typescript: { range: "npm:@typescript/typescript6@6.0.2" },
      typescript7: { range: "catalog", pinGroup: "typescript7", target: "root" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## wxt\n\nWXT with React provides the extension Target.\n\nCommands:\n\n- `bun run ext:dev`: launch a browser with the extension and hot reload.\n- `bun run ext:build`: build the extension into `.output/`.\n- `bun run ext:zip`: package the extension for a store.\n- `bun run ext:typecheck`: typecheck the extension with TypeScript 7.\n\nKey files:\n\n- `wxt.config.ts`: WXT configuration and the manifest source (permissions, name).\n- `entrypoints/background.ts`: the background service worker.\n- `entrypoints/popup/`: the React popup, yours to edit.\n- `tsconfig.json`: TypeScript options for the extension, yours to edit.\n\nSkills:\n\n- `.claude/skills/wxt/SKILL.md`: how to add entrypoints, change the manifest and build.\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: ".gitignore",
      region: "wxt",
      content: "node_modules\n.output\n.wxt\n*.tsbuildinfo\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      unless: "web:extension",
      value: {
        scripts: {
          "ext:dev": "bun run --cwd {{target:extension}} wxt",
          "ext:build": "bun run --cwd {{target:extension}} wxt build",
          "ext:zip": "bun run --cwd {{target:extension}} wxt zip",
          "ext:typecheck":
            "bun node_modules/typescript7/bin/tsc --noEmit -p {{target:extension}}/tsconfig.json",
        },
      },
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      when: "web:extension",
      value: {
        scripts: {
          "ext:dev": "bun run --cwd {{target:web}} wxt",
          "ext:build": "bun run --cwd {{target:web}} wxt build",
          "ext:zip": "bun run --cwd {{target:web}} wxt zip",
          "ext:typecheck":
            "bun node_modules/typescript7/bin/tsc --noEmit -p {{target:web}}/tsconfig.json",
        },
      },
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      unless: "web",
      value: {
        scripts: {
          typecheck:
            "bun node_modules/typescript7/bin/tsc --noEmit -p {{target:extension}}/tsconfig.json",
        },
      },
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      when: "web:extension",
      value: {
        scripts: {
          typecheck:
            "bun node_modules/typescript7/bin/tsc --noEmit -p {{target:web}}/tsconfig.json",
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
  ],
});

import { defineModule } from "@aokit/module";

export default defineModule({
  name: "tsdown",
  version: "1.1.3",
  description: "TypeScript library bundling with tsdown.",
  provides: [{ capability: "library", cardinality: { max: 1 } }],
  files: [
    { from: "files/tsdown.config.ts", to: "tsdown.config.ts", target: "lib", ownership: "managed" },
    {
      from: "files/tsconfig.lib.json",
      to: "tsconfig.lib.json",
      target: "lib",
      ownership: "seed",
    },
    { from: "files/index.ts", to: "src/index.ts", target: "lib", ownership: "seed" },
    { from: "files/cli.ts", to: "src/cli.ts", target: "lib", ownership: "seed" },
    {
      from: "files/skill/SKILL.md",
      to: ".claude/skills/tsdown-library/SKILL.md",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    devDependencies: {
      "@arethetypeswrong/cli": { range: "catalog" },
      "@types/bun": { range: "catalog" },
      "@size-limit/file": { range: "catalog" },
      publint: { range: "catalog" },
      "size-limit": { range: "catalog" },
      tsdown: { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## tsdown\n\n- `bun run build:lib` bundles the library to ESM with type declarations in `dist/`.\n- `bun run check:package` runs publint and Are the Types Wrong; run `build:lib` first.\n- `bun run compile` builds a standalone binary from `src/cli.ts` with `bun build --compile`.\n- Publish ESM only, and keep `exports` in `package.json` in step with the entries in `tsdown.config.ts`.\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: ".gitignore",
      region: "tsdown",
      content: "node_modules\ndist\n",
    },
    {
      op: "mergeJson",
      target: "lib",
      file: "package.json",
      value: {
        name: "my-library",
        version: "0.0.0",
        type: "module",
        main: "./dist/index.mjs",
        types: "./dist/index.d.mts",
        exports: {
          ".": "./dist/index.mjs",
          "./package.json": "./package.json",
        },
        files: ["dist"],
        "size-limit": [{ path: "dist/index.mjs", limit: "10 kB" }],
      },
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "build:lib": "bun run --cwd {{target:lib}} tsdown",
          "check:package":
            "bun run --cwd {{target:lib}} publint && bun run --cwd {{target:lib}} attw --pack . --profile esm-only",
          size: "bun run --cwd {{target:lib}} size-limit",
          compile:
            "bun build --compile {{target:lib}}/src/cli.ts --outfile {{target:lib}}/dist/cli",
        },
      },
    },
  ],
});

import { defineModule } from "@aokit/module";

export default defineModule({
  name: "turborepo",
  version: "1.0.2",
  description: "Monorepo task running and caching with Turborepo.",
  provides: [{ capability: "task-runner", cardinality: { max: 1 } }],
  files: [{ from: "files/turbo.json", to: "turbo.json", target: "root", ownership: "managed" }],
  deps: {
    devDependencies: { turbo: { range: "catalog" } },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## turborepo\n\n- Run tasks as `bun run task <name>`, for example `bun run task build`, to get caching.\n- Declare a new task and its `outputs` in `turbo.json`.\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: ".gitignore",
      region: "turborepo",
      content: ".turbo\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { packageManager: "bun@1.4.4", scripts: { task: "turbo run" } },
    },
  ],
});

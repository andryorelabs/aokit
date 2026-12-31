import { defineModule } from "@aokit/module";

export default defineModule({
  name: "shadcn-lint",
  version: "1.0.2",
  description: "Lint rules that keep shadcn/ui components consistent.",
  requires: ["ui:components", "lint"],
  files: [
    {
      from: "files/oxlintrc.shadcn.json",
      to: ".oxlintrc.shadcn.json",
      target: "config",
      ownership: "managed",
    },
  ],
  deps: {
    devDependencies: {
      "@shadcn/lint": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## shadcn-lint\n\n- `bun run lint:shadcn` flags raw colors, arbitrary values and inline styles in components.\n- Fix a finding with theme tokens and utility classes, then rerun it.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "lint:shadcn": "oxlint -c {{target:config}}/.oxlintrc.shadcn.json",
        },
      },
    },
  ],
});

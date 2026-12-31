import { defineModule } from "@aokit/module";

export default defineModule({
  name: "tanstack-table",
  version: "1.0.2",
  description: "Headless data tables with TanStack Table.",
  provides: [{ capability: "data-table", cardinality: { max: 1 } }],
  requires: ["web:react"],
  files: [
    {
      from: "files/example-table.tsx",
      to: "src/components/example-table.tsx",
      target: "web",
      ownership: "seed",
    },
  ],
  deps: {
    dependencies: {
      "@tanstack/react-table": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## tanstack-table\n\n- Build tables with `useTable` from `@tanstack/react-table`; it is headless, so write the markup yourself.\n",
    },
  ],
});

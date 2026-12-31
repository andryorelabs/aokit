import { defineModule } from "@aokit/module";

export default defineModule({
  name: "tanstack-virtual",
  version: "1.0.2",
  description: "List and grid virtualization with TanStack Virtual.",
  provides: [{ capability: "virtualization", cardinality: { max: 1 } }],
  requires: ["web:react"],
  files: [
    {
      from: "files/virtualized-list.ts",
      to: "src/lib/virtualized-list.ts",
      target: "web",
      ownership: "seed",
    },
  ],
  deps: {
    dependencies: {
      "@tanstack/react-virtual": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## tanstack-virtual\n\n- Render long lists with `useVirtualizer` from `@tanstack/react-virtual`, which mounts only the visible rows.\n",
    },
  ],
});

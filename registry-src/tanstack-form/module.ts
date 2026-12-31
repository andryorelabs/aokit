import { defineModule } from "@aokit/module";

export default defineModule({
  name: "tanstack-form",
  version: "1.0.2",
  description: "Type-safe forms with TanStack Form.",
  provides: [{ capability: "forms", cardinality: { max: 1 } }],
  requires: ["web:react"],
  files: [
    {
      from: "files/example-form.ts.txt",
      to: "src/lib/example-form.ts",
      target: "web",
      ownership: "seed",
    },
  ],
  deps: {
    dependencies: {
      "@tanstack/react-form": { range: "catalog" },
      zod: { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## tanstack-form\n\n- Build forms with TanStack Form and validate them with a Zod schema.\n",
    },
  ],
});

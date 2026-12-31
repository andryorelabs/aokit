import { defineModule } from "@aokit/module";

export default defineModule({
  name: "nuqs-vite",
  version: "1.0.2",
  description: "Type-safe URL query state for Vite and React with nuqs.",
  provides: [{ capability: "url-state", cardinality: { max: 1 } }],
  requires: ["web:spa", "ext:web.providers@^1"],
  deps: {
    dependencies: { nuqs: { range: "catalog" } },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## nuqs-vite\n\n- Keep URL query state with `useQueryState` from `nuqs`.\n- The React adapter is already registered through `web.providers`; do not add another.\n",
    },
    {
      op: "addImport",
      target: "web",
      extensionPoint: "web.providers",
      range: "^1",
      from: "nuqs/adapters/react",
      named: ["NuqsAdapter"],
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "web.providers",
      range: "^1",
      element: "NuqsAdapter",
    },
  ],
});

import { defineModule } from "@aokit/module";

export default defineModule({
  name: "nuqs-next",
  version: "1.0.2",
  description: "Type-safe URL query state for Next.js with nuqs.",
  provides: [{ capability: "url-state", cardinality: { max: 1 } }],
  requires: ["web:app-router", "ext:web.providers@^1"],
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
        "\n## nuqs-next\n\n- Keep URL query state with `useQueryState` from `nuqs` in client components.\n- The Next App Router adapter is already registered through `web.providers`; do not add another.\n",
    },
    {
      op: "addImport",
      target: "web",
      extensionPoint: "web.providers",
      range: "^1",
      from: "nuqs/adapters/next/app",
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

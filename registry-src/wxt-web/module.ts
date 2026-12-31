import { defineModule } from "@aokit/module";

export default defineModule({
  name: "wxt-web",
  version: "1.0.1",
  description:
    "Makes the WXT extension the web base, so styling and UI Modules can be used in the popup.",
  provides: [
    { capability: "web", cardinality: { max: 1 } },
    { capability: "web:react", cardinality: { max: 1 } },
    { capability: "web:extension", cardinality: { max: 1 } },
  ],
  requires: ["extension"],
  conflicts: ["e2e"],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## wxt-web\n\n- The extension is the web Target of this Project.\n- Add popup providers to `entrypoints/popup/providers.tsx` and global stylesheets to `src/styles.ts`, not to the popup entry.\n",
    },
  ],
  extensionPoints: [
    {
      name: "web.styles",
      version: "1.0.0",
      target: "web",
      kind: "import-list",
      anchor: "root",
      file: "src/styles.ts",
    },
    {
      name: "web.providers",
      version: "1.0.0",
      target: "web",
      kind: "array",
      anchor: "providers",
      file: "entrypoints/popup/providers.tsx",
    },
  ],
});

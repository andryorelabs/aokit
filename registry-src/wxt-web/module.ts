import { defineModule } from "@aokit/module";

export default defineModule({
  name: "wxt-web",
  version: "1.0.0",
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
        "\n## wxt-web\n\nThe extension is the web Target of this Project; its popup loads the shared styles and providers.\n\nKey files:\n\n- `entrypoints/popup/providers.tsx`: wraps the popup in its providers; register new ones through `web.providers`.\n- `src/styles.ts`: the stylesheets other Modules register.\n",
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

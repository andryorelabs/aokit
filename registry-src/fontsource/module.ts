import { defineModule } from "@aokit/module";

export default defineModule({
  name: "fontsource",
  version: "1.0.2",
  description: "Self-hosted fonts through Fontsource packages.",
  requires: ["ext:web.styles@^1"],
  deps: {
    dependencies: {
      "@fontsource-variable/geist": { range: "catalog" },
      "@fontsource-variable/geist-mono": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        '\n## fontsource\n\n- Use the self-hosted fonts in CSS as `"Geist Variable"` and `"Geist Mono Variable"`.\n- For another family, add its `@fontsource-variable/*` package and import it by hand.\n',
    },
    {
      op: "addImport",
      target: "web",
      extensionPoint: "web.styles",
      range: "^1",
      from: "@fontsource-variable/geist",
      sideEffect: true,
    },
    {
      op: "addImport",
      target: "web",
      extensionPoint: "web.styles",
      range: "^1",
      from: "@fontsource-variable/geist-mono",
      sideEffect: true,
    },
  ],
});

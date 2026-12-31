import { defineModule } from "@aokit/module";

export default defineModule({
  name: "next-themes",
  version: "1.0.3",
  description: "Light and dark theme switching for Next.js with next-themes.",
  requires: ["web:app-router", "ext:web.providers@^1"],
  files: [
    {
      from: "files/src/theme/provider.tsx",
      to: "src/theme/provider.tsx",
      target: "web",
      ownership: "managed",
    },
  ],
  deps: {
    dependencies: {
      "next-themes": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## next-themes\n\nThe theme follows the system by default; read or change it with `useTheme` from `next-themes`, which toggles `class` on `<html>`.\n",
    },
    {
      op: "addImport",
      target: "web",
      extensionPoint: "web.providers",
      range: "^1",
      from: "./theme/provider",
      named: ["ThemeProvider"],
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "web.providers",
      range: "^1",
      element: "ThemeProvider",
    },
  ],
});

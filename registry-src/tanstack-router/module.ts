import { defineModule } from "@aokit/module";

export default defineModule({
  name: "tanstack-router",
  version: "1.0.2",
  description: "File-based type-safe routing with TanStack Router.",
  provides: [{ capability: "routing", cardinality: { max: 1 } }],
  requires: ["web:spa", "ext:vite.plugins@^1"],
  override: [
    {
      file: "web:src/router.tsx",
      reason: "the file-based route tree replaces the vite-react route table",
    },
  ],
  files: [
    { from: "files/router.tsx.txt", to: "src/router.tsx", target: "web", ownership: "managed" },
    { from: "files/root.tsx.txt", to: "src/routes/__root.tsx", target: "web", ownership: "seed" },
    { from: "files/index.tsx.txt", to: "src/routes/index.tsx", target: "web", ownership: "seed" },
    {
      from: "files/routeTree.gen.ts.txt",
      to: "src/routeTree.gen.ts",
      target: "web",
      ownership: "seed",
    },
    {
      from: "files/skill/SKILL.md",
      to: ".claude/skills/tanstack-router/SKILL.md",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    dependencies: {
      "@tanstack/react-router": { range: "catalog" },
    },
    devDependencies: {
      "@tanstack/router-plugin": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## tanstack-router\n\n- Add and nest routes as files in `src/routes/`.\n- Never edit `src/routeTree.gen.ts`; `bun run dev` and `bun run build` regenerate it. Commit it.\n- `web.routes` contributors no longer apply: the file-based router replaced the route table.\n",
    },
    {
      op: "addImport",
      target: "web",
      extensionPoint: "vite.plugins",
      range: "^1",
      from: "@tanstack/router-plugin/vite",
      named: ["tanstackRouter"],
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "vite.plugins",
      range: "^1",
      element: 'tanstackRouter({ target: "react", autoCodeSplitting: true })',
    },
  ],
});

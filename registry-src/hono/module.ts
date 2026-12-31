import { defineModule } from "@aokit/module";

export default defineModule({
  name: "hono",
  version: "1.3.1",
  description: "Hono server with typed routes and middleware.",
  provides: [
    { capability: "server", cardinality: { max: 1 } },
    { capability: "api:http", cardinality: { max: 1 } },
  ],
  files: [
    { from: "files/app.ts", to: "src/app.ts", target: "server", ownership: "managed" },
    {
      from: "files/hono-add-route.SKILL.md",
      to: ".claude/skills/hono-add-route/SKILL.md",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    dependencies: { hono: { range: "catalog" } },
    devDependencies: { "@types/bun": { range: "catalog" } },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## hono\n\n- `bun run start` starts the server.\n- Add routes and middleware through `server.routes` and `server.middleware` in `src/app.ts`.\n- `src/app.ts` must keep exporting `type AppType`; typed clients import it.\n- Chain route handlers onto `new Hono()`, or they are missing from `AppType`.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { scripts: { start: "bun run {{target:server}}/src/app.ts" } },
    },
  ],
  extensionPoints: [
    {
      name: "server.middleware",
      version: "1.0.0",
      target: "server",
      kind: "array",
      anchor: "middleware",
      file: "src/app.ts",
    },
    {
      name: "server.routes",
      version: "1.0.0",
      target: "server",
      kind: "object",
      anchor: "routes",
      file: "src/app.ts",
    },
  ],
});

import { defineModule } from "@aokit/module";

export default defineModule({
  name: "hono-zod-validator",
  version: "1.0.2",
  description: "Request validation for Hono routes with Zod.",
  requires: ["ext:server.routes@^1"],
  deps: {
    dependencies: {
      "@hono/zod-validator": { range: "catalog" },
      hono: { range: "catalog" },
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
        '\n## hono-zod-validator\n\n- Validate request input with `zValidator("json", schema)` chained on the route; copy the sample `/echo` route.\n',
    },
    {
      op: "addImport",
      target: "server",
      extensionPoint: "server.routes",
      range: "^1",
      from: "@hono/zod-validator",
      named: ["zValidator"],
    },
    {
      op: "addImport",
      target: "server",
      extensionPoint: "server.routes",
      range: "^1",
      from: "zod",
      named: ["z"],
    },
    {
      op: "registerAt",
      target: "server",
      extensionPoint: "server.routes",
      range: "^1",
      key: '"/echo"',
      expression:
        'new Hono().post("/", zValidator("json", z.object({ message: z.string().min(1) })), (context) => context.json(context.req.valid("json")))',
    },
  ],
});

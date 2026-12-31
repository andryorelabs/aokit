import { defineModule } from "@aokit/module";

export default defineModule({
  name: "hono-rpc",
  version: "1.0.3",
  description: "Typed Hono RPC client shared with the frontend.",
  provides: [{ capability: "api:rpc", cardinality: { max: 1 } }],
  requires: ["ext:server.routes@^1"],
  files: [
    {
      from: "files/client.ts.txt",
      to: "client.ts",
      target: "api-client",
      ownership: "seed",
    },
  ],
  deps: {
    dependencies: { hono: { range: "catalog" } },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## hono-rpc\n\n- Call the Hono server with `createApiClient(baseUrl)` from the api-client Target, so requests and responses stay typed by the server's `AppType`.\n",
    },
  ],
});

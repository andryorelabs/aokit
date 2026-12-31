import { defineModule } from "@aokit/module";

export default defineModule({
  name: "msw",
  version: "1.0.3",
  description: "API mocking for tests and development with Mock Service Worker.",
  requires: ["test-runner:vitest"],
  files: [
    { from: "files/handlers.ts", to: "src/mocks/handlers.ts", target: "root", ownership: "seed" },
    { from: "files/server.ts", to: "src/mocks/server.ts", target: "root", ownership: "seed" },
    {
      from: "files/vitest.setup.ts",
      to: "src/mocks/vitest.setup.ts",
      target: "root",
      ownership: "seed",
    },
  ],
  deps: {
    devDependencies: {
      msw: { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## msw\n\n- Add request handlers to `src/mocks/handlers.ts`.\n- Mocks apply only when `src/mocks/vitest.setup.ts` is in `setupFiles` of your Vitest config.\n",
    },
  ],
});

import { defineModule } from "@aokit/module";

export default defineModule({
  name: "dotenvx",
  version: "1.1.1",
  description: "Encrypted .env files with dotenvx.",
  provides: [{ capability: "env:encryption", cardinality: { max: 1 } }],
  files: [
    { from: "files/env.example", to: ".env.example", target: "root", ownership: "seed" },
    { from: "files/env.production", to: ".env.production", target: "root", ownership: "seed" },
  ],
  deps: {
    dependencies: {
      "@dotenvx/dotenvx": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## dotenvx\n\n- `bun run env:run <command>`: loads the root, web and jobs `.env`, skipping missing ones; the shell wins, then the first file.\n- `bun run env:encrypt`: encrypts the root `.env` and `.env.production`; rerun after adding a value.\n- `.env.keys`: the private keys; never commit it, nor a workspace `.env` with secrets (not encrypted).\n- `env:run` skips `.env.production`, and `next build` or `next start` would read it encrypted: prefix `bunx dotenvx run -f .env.production --`.\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: ".gitignore",
      region: "keys",
      content: ".env.keys",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "env:run":
            "dotenvx run --ignore=MISSING_ENV_FILE -f ./.env -f {{target:web}}/.env -f {{target:jobs}}/.env --",
          "env:encrypt": "dotenvx encrypt -f .env -f .env.production",
        },
      },
    },
  ],
});

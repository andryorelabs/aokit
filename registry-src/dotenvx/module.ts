import { defineModule } from "@aokit/module";

export default defineModule({
  name: "dotenvx",
  version: "1.1.0",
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
        "\n## dotenvx\n\nDotenvx encrypts the root env files of this Project so they can be committed, and decrypts them for the commands that need them.\n\nCommands:\n\n- `bun run env:run <command>`: run a command with the root, web and jobs `.env` files loaded and decrypted. Missing files are ignored. A variable already set in the shell wins, then the first file that defines it, in that order.\n- `bun run env:encrypt`: encrypt `.env` and `.env.production` and write their private keys to `.env.keys`. Run it again after adding a value.\n\nKey files:\n\n- `.env`: root values for local work. `env:encrypt` does not cover a `.env` inside a workspace package, so never commit one that holds secrets.\n- `.env.production`: production values. `env:run` does not load it; encrypt it before committing. A tool that reads it by itself (`next build` and `next start` in a single Layout) gets the encrypted values as they are, so load it first: `bunx dotenvx run -f .env.production -- bun run build`.\n- `.env.example`: the variables the Project expects, without values.\n- `.env.keys`: the private decryption keys; ignored by Git, never commit it.\n",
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

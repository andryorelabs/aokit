import { defineModule } from "@aokit/module";

export default defineModule({
  name: "coolify",
  version: "1.2.1",
  description: "Compose file and deploy script for Coolify.",
  provides: [{ capability: "deploy", cardinality: "many" }],
  requires: ["container"],
  files: [
    {
      from: "files/docker-compose.coolify.yaml",
      to: "docker-compose.coolify.yaml",
      target: "root",
      ownership: "managed",
      unless: "env:encryption",
    },
    {
      from: "files/docker-compose.coolify.encrypted.yaml",
      to: "docker-compose.coolify.yaml",
      target: "root",
      ownership: "managed",
      when: "env:encryption",
    },
    {
      from: "files/scripts/coolify-deploy-and-wait.ts",
      to: "scripts/coolify-deploy-and-wait.ts",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: { devDependencies: { "@types/bun": { range: "catalog", target: "root" } } },
  env: [
    { key: "COOLIFY_API_TOKEN", scope: "root", example: "" },
    { key: "COOLIFY_APP_UUID", scope: "root", example: "" },
    { key: "COOLIFY_API_BASE_URL", scope: "root", example: "" },
  ],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## coolify\n\n- `bun run deploy:coolify` (`scripts/coolify-deploy-and-wait.ts`) deploys the configured branch, not your checkout; exit 0 means finished.\n- Set `COOLIFY_API_TOKEN` (`read`, `deploy`), `COOLIFY_APP_UUID` and `COOLIFY_API_BASE_URL` (`…/api/v1`) in `.env`; turn auto-deploy off.\n- Add each server variable to `environment` in `docker-compose.coolify.yaml` as `NAME=${NAME}`, and its value in Coolify.\n- With dotenvx, first enable `Use Docker Build Secrets` (BuildKit) in Coolify, or the key shows in `docker history`.\n- Only then add `DOTENV_PRIVATE_KEY_PRODUCTION` for build and runtime; if it was ever a build argument, replace it and the values it encrypts.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: { scripts: { "deploy:coolify": "bun run scripts/coolify-deploy-and-wait.ts" } },
      unless: "env:encryption",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: { "deploy:coolify": "bun run env:run bun run scripts/coolify-deploy-and-wait.ts" },
      },
      when: "env:encryption",
    },
  ],
});

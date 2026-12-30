import { defineModule } from "@aokit/module";

export default defineModule({
  name: "coolify",
  version: "1.2.0",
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
        "\n## coolify\n\nCoolify builds and runs the container image from a compose file.\n\nCommands:\n\n- `bun run deploy:coolify`: deploy the app and wait until the deployment ends. It exits 0 only when Coolify reports it as finished, so CI can run it after the checks.\n\nKey files:\n\n- `docker-compose.coolify.yaml`: the compose definition Coolify runs. Add each server variable the app needs to `environment` as `NAME=${NAME}`, then set its value in Coolify.\n- `scripts/coolify-deploy-and-wait.ts`: the deploy script. It waits up to 20 minutes.\n\nSetup:\n\n- Turn auto-deploy off for the app in Coolify. The script refuses to deploy while it is on or cannot be read. Coolify builds the latest commit of the configured branch, not the one you have checked out.\n- Set `COOLIFY_API_TOKEN` (with the `read` and `deploy` permissions), `COOLIFY_APP_UUID` and `COOLIFY_API_BASE_URL` (such as `https://coolify.example.com/api/v1`) in `.env`.\n- With dotenvx, first turn on `Use Docker Build Secrets` in the app's environment variables settings in Coolify (newer versions call it `Build secrets`: choose `Docker BuildKit secrets`). Without it Coolify passes every build variable as a build argument, so anyone with the image can read the key in `docker history`. It needs BuildKit on the build server; Coolify falls back to build arguments without it, so do not add the key there until BuildKit is available.\n- Only then add `DOTENV_PRIVATE_KEY_PRODUCTION` in Coolify, for both build and runtime: the compose file passes it as a build secret and to the container. If the key was ever built in as an argument, replace it and the values it encrypts.\n",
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

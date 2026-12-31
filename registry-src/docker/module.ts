import { defineModule } from "@aokit/module";

export default defineModule({
  name: "docker",
  version: "2.0.0",
  description: "Pinned, non-root container image that builds and runs the app.",
  provides: [
    { capability: "deploy", cardinality: "many" },
    { capability: "container", cardinality: { max: 1 } },
  ],
  files: [
    {
      from: "files/Dockerfile.ssr",
      to: "Dockerfile",
      target: "root",
      ownership: "managed",
      when: "web:ssr",
    },
    {
      from: "files/Dockerfile",
      to: "Dockerfile",
      target: "root",
      ownership: "managed",
      unless: "web:ssr",
    },
    {
      from: "files/dockerignore.encrypted",
      to: ".dockerignore",
      target: "root",
      ownership: "managed",
      when: "env:encryption",
    },
    {
      from: "files/dockerignore",
      to: ".dockerignore",
      target: "root",
      ownership: "managed",
      unless: "env:encryption",
    },
    {
      from: "files/docker/entrypoint.sh",
      to: "docker/entrypoint.sh",
      target: "root",
      ownership: "managed",
    },
    {
      from: "files/docker/check-env.sh",
      to: "docker/check-env.sh",
      target: "root",
      ownership: "managed",
      when: "env:encryption",
    },
    {
      from: "files/docker/with-env.encrypted.sh",
      to: "docker/with-env.sh",
      target: "root",
      ownership: "managed",
      when: "env:encryption",
    },
    {
      from: "files/docker/with-env.plain.sh",
      to: "docker/with-env.sh",
      target: "root",
      ownership: "managed",
      unless: "env:encryption",
    },
    {
      from: "files/docker/entrypoint.d/10-migrate.sh",
      to: "docker/entrypoint.d/10-migrate.sh",
      target: "root",
      ownership: "managed",
      when: "orm:prisma",
    },
  ],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      when: "web:ssr",
      content:
        '\n## docker\n\nDocker builds the Project into one image that listens on `PORT` (3000 by default) as the `bun` user. Every base image is pinned by tag and digest.\n\nKey files:\n\n- `Dockerfile`: installs from the `package.json` files and the lockfile alone, so dependency layers stay cached; builds under Node with `SKIP_ENV_VALIDATION=1`; then ships the Next standalone server in `/app`, and the production dependencies, the db Target and `docker/` in `/ops`.\n- `docker/entrypoint.sh`: runs every `docker/entrypoint.d/*.sh` in name order, stops the container if one fails, then starts the app through `docker/with-env.sh`. Add your own hooks there.\n- `docker/entrypoint.d/10-migrate.sh`, with prisma: applies the committed migrations with `bun run db:deploy` before the app starts.\n- `docker/with-env.sh`: runs a command with the production env.\n- `docker/check-env.sh`, with dotenvx: fails the image build when `.env.production` holds a value that is not encrypted.\n- `.dockerignore`: files kept out of the build context. `.env` and `.env.keys` are always among them.\n\nEnv:\n\n- Without dotenvx no env file enters the image: pass server variables when the container starts.\n- With dotenvx `.env.production` is the only env file in the image, and the build fails if any value in it is not encrypted; run `bun run env:encrypt` after adding one. Once it holds encrypted values, set `DOTENV_PRIVATE_KEY_PRODUCTION` when the container starts; it refuses to start without it. A variable set on the container wins over the file.\n- Never pass a key with `ARG`, `ENV` or `--build-arg`; they stay in the image.\n- Public variables (`NEXT_PUBLIC_*`) are inlined at build time. With dotenvx, keep them in `.env.production` and pass the key as a build secret: `docker build --secret id=DOTENV_PRIVATE_KEY_PRODUCTION .` reads it from the shell. Docker does not rebuild when only a secret changes, so add `--no-cache` the first time you pass it. Without dotenvx, declare each one as an `ARG` in the build stage and pass it with `--build-arg`.\n\nUpgrading from 1.x: in the image `bun run start` starts the standalone server, because the build replaces the `start` script there and drops `prestart` and `poststart`, so custom ones no longer run in it; `next start` still works locally but warns about `output: "standalone"`. The runtime image is now the slim Bun image, and package install scripts do not run during the build.\n',
    },
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      unless: "web:ssr",
      content:
        "\n## docker\n\nDocker builds the Project into one image that listens on `PORT` (3000 by default) as the `bun` user. Every base image is pinned by tag and digest.\n\nKey files:\n\n- `Dockerfile`: installs from the `package.json` files and the lockfile alone, so dependency layers stay cached; runs the `build` script when there is one, with `SKIP_ENV_VALIDATION=1`; then ships the Project with its production dependencies in `/app` and runs `bun run start`.\n- `docker/entrypoint.sh`: runs every `docker/entrypoint.d/*.sh` in name order, stops the container if one fails, then starts the app through `docker/with-env.sh`. Add your own hooks there.\n- `docker/entrypoint.d/10-migrate.sh`, with prisma: applies the committed migrations with `bun run db:deploy` before the app starts.\n- `docker/with-env.sh`: runs a command with the production env.\n- `docker/check-env.sh`, with dotenvx: fails the image build when `.env.production` holds a value that is not encrypted.\n- `.dockerignore`: files kept out of the build context. `.env` and `.env.keys` are always among them.\n\nEnv:\n\n- Without dotenvx no env file enters the image: pass server variables when the container starts.\n- With dotenvx `.env.production` is the only env file in the image, and the build fails if any value in it is not encrypted; run `bun run env:encrypt` after adding one. Once it holds encrypted values, set `DOTENV_PRIVATE_KEY_PRODUCTION` when the container starts; it refuses to start without it. A variable set on the container wins over the file.\n- Never pass a key with `ARG`, `ENV` or `--build-arg`; they stay in the image.\n- Public variables (`VITE_*`, `PUBLIC_*`) are inlined at build time. With dotenvx, keep them in `.env.production` and pass the key as a build secret: `docker build --secret id=DOTENV_PRIVATE_KEY_PRODUCTION .` reads it from the shell. Docker does not rebuild when only a secret changes, so add `--no-cache` the first time you pass it. Without dotenvx, declare each one as an `ARG` in the build stage and pass it with `--build-arg`.\n\nUpgrading from 1.x: the image now runs the `build` script when there is one. The runtime image is now the slim Bun image, and package install scripts do not run during the build.\n",
    },
    {
      op: "registerAt",
      target: "web",
      extensionPoint: "next.config",
      range: "^1",
      key: "output",
      expression: '"standalone"',
      when: "web:ssr",
    },
  ],
});

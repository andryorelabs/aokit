import { defineModule } from "@aokit/module";

export default defineModule({
  name: "docker",
  version: "2.0.1",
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
        "\n## docker\n\n- `Dockerfile` pins base images by tag and digest, builds with `SKIP_ENV_VALIDATION=1` and serves on `PORT` (3000) as `bun`.\n- `docker/entrypoint.sh` runs `docker/entrypoint.d/*.sh` (add hooks there; prisma: `docker/entrypoint.d/10-migrate.sh`), then `docker/with-env.sh`.\n- `.dockerignore` excludes `.env` and `.env.keys`; never pass a key with `ARG`, `ENV` or `--build-arg`.\n- dotenvx: run `bun run env:encrypt` or `docker/check-env.sh` fails the build; set `DOTENV_PRIVATE_KEY_PRODUCTION` at start. No dotenvx: pass env at start.\n- `NEXT_PUBLIC_*` are inlined at build: `docker build --secret id=DOTENV_PRIVATE_KEY_PRODUCTION .`; without dotenvx, `ARG` and `--build-arg`.\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      unless: "web:ssr",
      content:
        "\n## docker\n\n- `Dockerfile` pins base images by tag and digest, runs `build` with `SKIP_ENV_VALIDATION=1` and serves on `PORT` (3000) as `bun`.\n- `docker/entrypoint.sh` runs `docker/entrypoint.d/*.sh` (add hooks there; prisma: `docker/entrypoint.d/10-migrate.sh`), then `docker/with-env.sh`.\n- `.dockerignore` excludes `.env` and `.env.keys`; never pass a key with `ARG`, `ENV` or `--build-arg`.\n- dotenvx: run `bun run env:encrypt` or `docker/check-env.sh` fails the build; set `DOTENV_PRIVATE_KEY_PRODUCTION` at start. No dotenvx: pass env at start.\n- `VITE_*`, `PUBLIC_*` are inlined at build: `docker build --secret id=DOTENV_PRIVATE_KEY_PRODUCTION .`; without dotenvx, `ARG` and `--build-arg`.\n",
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

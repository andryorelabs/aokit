import { defineModule } from "@aokit/module";

export default defineModule({
  name: "docker",
  version: "1.2.0",
  description: "Dockerfile and .dockerignore to build and run the app as a container.",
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
    { from: "files/dockerignore", to: ".dockerignore", target: "root", ownership: "managed" },
  ],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      when: "web:ssr",
      content:
        "\n## docker\n\nDocker containerizes the Project for deployment.\n\nKey files:\n\n- `Dockerfile`: installs every dependency, builds the app with `SKIP_ENV_VALIDATION=1`, then runs it as the `bun` user.\n- `.dockerignore`: files kept out of the build context, env files included.\n\nPass server environment variables when the container starts; never copy secrets into the image. Public variables (`NEXT_PUBLIC_*`, `PUBLIC_*`) are inlined at build time: declare each one as an `ARG` in the build stage of `Dockerfile` and pass it with `--build-arg`.\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      unless: "web:ssr",
      content:
        "\n## docker\n\nDocker containerizes the Project for deployment.\n\nKey files:\n\n- `Dockerfile`: installs the production dependencies, then runs `bun run start` as the `bun` user.\n- `.dockerignore`: files kept out of the build context, env files included.\n",
    },
  ],
});

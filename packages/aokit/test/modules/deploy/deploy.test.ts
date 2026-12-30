import { expect, test } from "bun:test";

import { parseManifest } from "@aokit/module";

import dockerSource from "../../../../../registry-src/docker/module.ts";
import { buildSelection as buildCurated } from "../support/index.ts";
import { buildSelection, expectBuilt } from "./support.ts";

const runtimeDockerfile = `FROM oven/bun:1 AS base
WORKDIR /app

FROM base AS install
COPY . .
RUN bun install --frozen-lockfile --production

FROM base AS release
COPY --from=install /app ./
ENV NODE_ENV=production
EXPOSE 3000
USER bun
CMD ["bun", "run", "start"]
`;

test.each(["single", "monorepo"] as const)(
  "docker alone writes its root files (%s)",
  async (layout) => {
    const { plan } = expectBuilt(await buildSelection(["docker"], { layout }));
    expect(plan.vfs.paths()).toEqual([".dockerignore", "AGENTS.md", "CLAUDE.md", "Dockerfile"]);
    expect(String(plan.vfs.read("Dockerfile"))).toContain("FROM oven/bun");
    expect(String(plan.vfs.read(".dockerignore"))).toContain("node_modules");
  },
);

test.each(["single", "monorepo"] as const)(
  "coolify with docker writes root files only (%s)",
  async (layout) => {
    const { plan } = expectBuilt(await buildSelection(["docker", "coolify"], { layout }));
    expect(plan.vfs.paths()).toEqual([
      ".dockerignore",
      "AGENTS.md",
      "CLAUDE.md",
      "Dockerfile",
      "docker-compose.coolify.yaml",
    ]);
    expect(plan.vfs.has("package.json")).toBe(false);
  },
);

test("docker and coolify are two deploy providers", async () => {
  const { lockfile } = expectBuilt(await buildSelection(["docker", "coolify"]));
  expect(Object.keys(lockfile.modules).toSorted()).toEqual(["coolify", "docker"]);
});

test("coolify alone fails with the missing container error suggesting docker", async () => {
  const result = await buildSelection(["coolify"]);
  if (result.ok) throw new Error("expected a resolution failure");
  expect(result.error.code).toBe("requirement_unmet");
  expect(result.error.message).toContain('requires capability "container"');
  expect(result.error.message).toContain("docker");
  expect(result.error.fix).toContain("aokit add docker");
});

test.each(["single", "monorepo"] as const)(
  "docker without a web:ssr base keeps the runtime-only Dockerfile (%s)",
  async (layout) => {
    const { plan } = expectBuilt(await buildCurated(["hono", "docker"], layout));
    expect(String(plan.vfs.read("Dockerfile"))).toBe(runtimeDockerfile);
  },
);

test.each(["single", "monorepo"] as const)(
  "docker over next installs every dependency, builds, then ships the build (%s)",
  async (layout) => {
    const { plan } = expectBuilt(await buildCurated(["next", "docker"], layout));
    const [, , build = "", release = ""] = String(plan.vfs.read("Dockerfile")).split(/^FROM /m);
    expect(build).toStartWith("base AS build\n");
    expect(build).toContain("RUN bun install --frozen-lockfile\n");
    expect(build).toContain("RUN SKIP_ENV_VALIDATION=1 bun run build\n");
    expect(build.indexOf("bun install")).toBeLessThan(build.indexOf("bun run build"));
    expect(release).toStartWith("base AS release\n");
    expect(release).toContain("COPY --from=build --chown=bun:bun /app ./\n");
    expect(release).toContain("USER bun\n");
    expect(release).not.toContain("SKIP_ENV_VALIDATION");
  },
);

test("docker keeps env files and local builds of every directory out of the image", async () => {
  const { plan } = expectBuilt(await buildCurated(["next", "docker"], "monorepo"));
  const ignored = String(plan.vfs.read(".dockerignore")).split("\n");
  for (const pattern of ["**/.env", "**/.env.*", "**/node_modules", "**/.next"]) {
    expect(ignored).toContain(pattern);
  }
});

test("docker describes only the files it ships", async () => {
  const { plan } = expectBuilt(await buildCurated(["next", "docker"], "single"));
  expect(parseManifest(dockerSource).description).not.toContain("compose");
  expect(String(plan.vfs.read("AGENTS.md"))).toContain("`SKIP_ENV_VALIDATION=1`");
});

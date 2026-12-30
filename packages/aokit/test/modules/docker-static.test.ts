import { describe, expect, test } from "bun:test";

import { parseManifest } from "@aokit/module";

import dockerStaticSource from "../../../../registry-src/docker-static/module.ts";
import { buildSelection } from "./support/index.ts";

const dockerStatic = parseManifest(dockerStaticSource);

async function build(layout: "single" | "monorepo", names: readonly string[]) {
  const built = await buildSelection(names, layout);
  if (!built.ok) throw new Error(`${built.error.code}: ${built.error.message}`);
  return built;
}

const securityHeaders = [
  "X-Content-Type-Options",
  "X-Frame-Options",
  "Referrer-Policy",
  "Permissions-Policy",
  "Content-Security-Policy",
];

async function nginxConfig(layout: "single" | "monorepo", base: string): Promise<string> {
  const { plan } = await build(layout, [base, "docker-static"]);
  return String(plan.vfs.read("nginx.conf"));
}

function locations(config: string): { path: string; body: string }[] {
  return [...config.matchAll(/location (\S+) \{([^}]*)\}/g)].map(([, path = "", body = ""]) => ({
    path,
    body,
  }));
}

function locationBody(config: string, path: string): string {
  const location = locations(config).find((entry) => entry.path === path);
  if (location === undefined) throw new Error(`nginx.conf has no location ${path}`);
  return location.body;
}

describe("docker-static", () => {
  test.each([
    ["single", "."],
    ["monorepo", "apps/web"],
  ] as const)(
    "writes the nginx image files and copies the web output (%s)",
    async (layout, directory) => {
      const { plan } = await build(layout, ["vite-react", "docker-static"]);
      for (const path of ["Dockerfile", ".dockerignore", "nginx.conf", "docker-entrypoint.sh"]) {
        expect(plan.vfs.has(path)).toBe(true);
      }
      const dockerfile = String(plan.vfs.read("Dockerfile"));
      expect(dockerfile).toContain("FROM oven/bun:1 AS build");
      expect(dockerfile).toContain("FROM nginx:1-alpine");
      expect(dockerfile).toContain(`COPY --from=build /app/${directory}/dist`);
    },
  );

  describe.each(["single", "monorepo"] as const)("nginx.conf (%s)", (layout) => {
    test("an spa base keeps the SPA fallback", async () => {
      const config = await nginxConfig(layout, "vite-react");
      expect(locationBody(config, "/")).toContain("try_files $uri $uri/ /index.html;");
      expect(locationBody(config, "/assets/")).toContain("max-age=31536000, immutable");
      expect(config).not.toContain("/_astro/");
    });

    test("astro returns 404 for unknown URLs and caches /_astro/ as immutable", async () => {
      const config = await nginxConfig(layout, "astro");
      expect(locationBody(config, "/")).toContain("try_files $uri $uri/index.html =404;");
      expect(config).toContain("error_page 404 /404.html;");
      expect(config).not.toContain(" /index.html;");
      expect(locationBody(config, "/_astro/")).toContain("max-age=31536000, immutable");
      expect(config).not.toContain("/assets/");
    });

    test.each(["vite-react", "astro"])(
      "every location that sets a header repeats the security headers (%s)",
      async (base) => {
        const config = await nginxConfig(layout, base);
        const settingHeaders = locations(config).filter(({ body }) => body.includes("add_header"));
        expect(settingHeaders).not.toEqual([]);
        for (const body of [config.split("location ")[0], ...settingHeaders.map((l) => l.body)]) {
          for (const header of securityHeaders) {
            expect(body).toMatch(new RegExp(`add_header ${header} "[^"]+" always;`));
          }
        }
      },
    );
  });

  test("the CSP lets Astro's inline island script run", async () => {
    expect(await nginxConfig("single", "astro")).toMatch(
      /Content-Security-Policy "[^"]*script-src 'self' 'unsafe-inline'/,
    );
  });

  test("keeps env files of every directory out of the build context", async () => {
    const { plan } = await build("monorepo", ["astro", "docker-static"]);
    const ignored = String(plan.vfs.read(".dockerignore")).split("\n");
    expect(ignored).toContain("**/.env");
    expect(ignored).toContain("**/.env.*");
  });

  test("works over astro as the web:static provider", async () => {
    const { plan } = await build("single", ["astro", "docker-static"]);
    expect(plan.vfs.has("Dockerfile")).toBe(true);
  });

  test("appends the agents Region", async () => {
    const { plan } = await build("single", ["vite-react", "docker-static"]);
    expect(String(plan.vfs.read("AGENTS.md"))).toContain("aokit:begin docker-static:agents");
  });

  test("provides deploy and container and requires web:static", () => {
    expect(dockerStatic.provides.map((entry) => entry.capability)).toEqual(["deploy", "container"]);
    expect(dockerStatic.requires).toEqual(["web:static"]);
  });

  test("fails without a web:static provider", async () => {
    const built = await buildSelection(["docker-static"], "single");
    expect(built.ok).toBe(false);
  });

  test("selecting docker with docker-static fails naming both", async () => {
    const built = await buildSelection(["vite-react", "docker", "docker-static"], "single");
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.error.message).toContain("docker");
    expect(built.error.message).toContain("docker-static");
  });
});

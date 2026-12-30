import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import { join } from "node:path";

import { parseManifest } from "@aokit/module";
import { z } from "zod";

import {
  assertAutoDeployDisabled,
  deployAndWait,
  triggerDeployment,
  waitForDeployment,
} from "../../../../../registry-src/coolify/files/scripts/coolify-deploy-and-wait.ts";
import coolifySource from "../../../../../registry-src/coolify/module.ts";
import { buildSelection } from "../support/index.ts";
import { expectBuilt } from "./support.ts";

const script = join(
  import.meta.dir,
  "../../../../../registry-src/coolify/files/scripts/coolify-deploy-and-wait.ts",
);
const layouts = ["single", "monorepo"] as const;
const apiToken = "1|secret-token";
const target = { apiBaseUrl: "https://coolify.test/api/v1", apiToken, appUuid: "app-1" };
const polling = {
  apiBaseUrl: target.apiBaseUrl,
  apiToken,
  deploymentUuid: "deployment-1",
  timeoutMs: 1000,
  pollIntervalMs: 1,
};
const packageSchema = z.object({
  scripts: z.record(z.string(), z.string()),
  devDependencies: z.record(z.string(), z.string()),
});

afterEach(() => {
  mock.restore();
});

/** Replaces `fetch` with `answers`, one per call; the last one repeats. */
function mockFetch(...answers: (() => Response | Promise<Response>)[]) {
  let call = 0;
  const requests: { method: string; url: string; headers: Headers }[] = [];
  const answer = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input);
    requests.push({ method: init?.method ?? "GET", url, headers: new Headers(init?.headers) });
    const next = answers[Math.min(call, answers.length - 1)];
    call += 1;
    return (await next?.()) ?? Response.error();
  };
  spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(answer, { preconnect: () => undefined }),
  );
  return requests;
}

/** The message `promise` rejects with. */
async function failureOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("expected a rejection");
}

/** A response body that breaks while it is read. */
function unreadableBody(): ReadableStream {
  return new ReadableStream({
    start: (controller) => {
      controller.error(new Error("cut off"));
    },
  });
}

const json = (value: unknown) => () => Response.json(value);

describe("assertAutoDeployDisabled", () => {
  test("reads the application with the token and accepts auto-deploy off", async () => {
    const requests = mockFetch(json({ settings: { is_auto_deploy_enabled: false } }));
    await assertAutoDeployDisabled(target);
    expect(requests.map(({ method, url }) => `${method} ${url}`)).toEqual([
      "GET https://coolify.test/api/v1/applications/app-1",
    ]);
    expect(requests[0]?.headers.get("authorization")).toBe(`Bearer ${apiToken}`);
  });

  test("refuses when auto-deploy is on", async () => {
    mockFetch(json({ settings: { is_auto_deploy_enabled: true } }));
    expect(await failureOf(assertAutoDeployDisabled(target))).toContain("auto-deploy is on");
  });

  test.each([
    "{}",
    "null",
    "[]",
    '{"settings":null}',
    '{"settings":{"is_auto_deploy_enabled":"no"}}',
  ])("refuses when the setting cannot be read: %s", async (body) => {
    mockFetch(() => new Response(body));
    expect(await failureOf(assertAutoDeployDisabled(target))).toContain("cannot read");
  });
});

describe("triggerDeployment", () => {
  test("posts the app UUID and returns the deployment UUID", async () => {
    const requests = mockFetch(json({ deployments: [{ deployment_uuid: "deployment-1" }] }));
    expect(await triggerDeployment({ ...target, apiBaseUrl: `${target.apiBaseUrl}/` })).toBe(
      "deployment-1",
    );
    expect(requests.map(({ method, url }) => `${method} ${url}`)).toEqual([
      "POST https://coolify.test/api/v1/deploy?uuid=app-1",
    ]);
  });

  test.each([{}, { deployments: [] }, { deployments: [{ deployment_uuid: "" }] }])(
    "fails without a deployment UUID: %j",
    async (body) => {
      mockFetch(json(body));
      expect(await failureOf(triggerDeployment(target))).toContain("app-1");
    },
  );

  test("does not retry a network error, which could deploy twice", async () => {
    const requests = mockFetch(() => Promise.reject(new Error("socket closed")));
    expect(await failureOf(triggerDeployment(target))).toContain("socket closed");
    expect(requests).toHaveLength(1);
  });
});

describe("waitForDeployment", () => {
  test("polls through a missing status and a transient error until finished", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => undefined);
    const requests = mockFetch(
      json({ status: "queued" }),
      json({}),
      () => Promise.reject(new Error(`reset while sending ${apiToken}`)),
      json({ status: "in_progress" }),
      json({ status: "finished" }),
    );
    await waitForDeployment(polling);
    expect(requests).toHaveLength(5);
    expect(requests[0]?.url).toBe("https://coolify.test/api/v1/deployments/deployment-1");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).toContain("reset while sending");
    expect(JSON.stringify(warn.mock.calls)).not.toContain(apiToken);
  });

  test.each(["failed", "cancelled", "cancelled-by-user", "skipped"])(
    "fails at once on %s, naming the deployment",
    async (status) => {
      const requests = mockFetch(json({ status }));
      const message = await failureOf(waitForDeployment(polling));
      expect(message).toContain("deployment-1");
      expect(message).toContain(status);
      expect(requests).toHaveLength(1);
    },
  );

  test("fails at once on an HTTP error without printing the token", async () => {
    const requests = mockFetch(() => new Response(`bad token ${apiToken}`, { status: 401 }));
    const message = await failureOf(waitForDeployment(polling));
    expect(message).toContain("deployment-1");
    expect(message).toContain("401");
    expect(message).not.toContain(apiToken);
    expect(requests).toHaveLength(1);
  });

  test("an HTTP error whose body cannot be read still fails at once", async () => {
    const requests = mockFetch(() => new Response(unreadableBody(), { status: 502 }));
    expect(await failureOf(waitForDeployment(polling))).toContain("502");
    expect(requests).toHaveLength(1);
  });

  test("times out naming the deployment and its last status", async () => {
    mockFetch(json({ status: "in_progress" }));
    const message = await failureOf(waitForDeployment({ ...polling, timeoutMs: 20 }));
    expect(message).toContain("deployment-1");
    expect(message).toContain("in_progress");
  });

  test("a request that never answers does not outlive the timeout", async () => {
    spyOn(console, "warn").mockImplementation(() => undefined);
    using server = Bun.serve({ port: 0, fetch: () => new Promise<Response>(() => undefined) });
    const message = await failureOf(
      waitForDeployment({ ...polling, apiBaseUrl: server.url.href, timeoutMs: 50 }),
    );
    expect(message).toContain("deployment-1");
  });
});

/** Runs the script in this process and collects what it prints. */
async function deploy(env: Record<string, string>) {
  const lines: string[] = [];
  const collect = (line: string) => void lines.push(line);
  spyOn(console, "log").mockImplementation(collect);
  spyOn(console, "error").mockImplementation(collect);
  const exitCode = await deployAndWait(env);
  return { exitCode, output: lines.join("\n") };
}

/** Runs the script as a process against `apiBaseUrl`. */
async function run(env: Record<string, string>) {
  const child = Bun.spawn([process.execPath, "run", script], {
    env: { PATH: process.env.PATH ?? "", ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, output: stdout + stderr };
}

/** Serves the Coolify API with a fixed deployment `status`. */
function serve(status: string, autoDeploy: boolean) {
  const paths: string[] = [];
  const server = Bun.serve({
    port: 0,
    fetch: (request) => {
      const { pathname } = new URL(request.url);
      paths.push(`${request.method} ${pathname}`);
      if (pathname.startsWith("/applications/")) {
        return Response.json({ settings: { is_auto_deploy_enabled: autoDeploy } });
      }
      if (pathname === "/deploy") {
        return Response.json({ deployments: [{ deployment_uuid: "deployment-1" }] });
      }
      return Response.json({ status });
    },
  });
  return {
    paths,
    env: {
      COOLIFY_API_TOKEN: apiToken,
      COOLIFY_APP_UUID: "app-1",
      COOLIFY_API_BASE_URL: server.url.href,
    },
    [Symbol.dispose]: () => void server.stop(true),
  };
}

describe("the script", () => {
  test("exits 0 when the deployment finishes", async () => {
    using api = serve("finished", false);
    const { exitCode, output } = await run(api.env);
    expect(output).toContain("deployment-1");
    expect(output).not.toContain(apiToken);
    expect(exitCode).toBe(0);
    expect(api.paths).toEqual([
      "GET /applications/app-1",
      "POST /deploy",
      "GET /deployments/deployment-1",
    ]);
  });

  test("exits non-zero when the deployment fails", async () => {
    using api = serve("failed", false);
    const { exitCode, output } = await run(api.env);
    expect(exitCode).toBe(1);
    expect(output).toContain("deployment-1");
    expect(output).not.toContain(apiToken);
  });

  test("never triggers a deployment when auto-deploy is on", async () => {
    using api = serve("finished", true);
    expect((await deploy(api.env)).exitCode).toBe(1);
    expect(api.paths).toEqual(["GET /applications/app-1"]);
  });

  test.each(["COOLIFY_API_TOKEN", "COOLIFY_APP_UUID", "COOLIFY_API_BASE_URL"])(
    "fails naming %s when it is empty",
    async (name) => {
      using api = serve("finished", false);
      const { exitCode, output } = await deploy({ ...api.env, [name]: "" });
      expect(exitCode).toBe(1);
      expect(output).toContain(name);
      expect(api.paths).toEqual([]);
    },
  );

  test("waits for the deployment, or says which one failed", async () => {
    for (const [status, code] of [
      ["finished", 0],
      ["failed", 1],
    ] as const) {
      using api = serve(status, false);
      // oxlint-disable-next-line eslint/no-await-in-loop -- both runs share the console spies
      const { exitCode, output } = await deploy(api.env);
      expect(exitCode).toBe(code);
      expect(output).toContain(
        `deployment-1 ${status === "finished" ? "finished" : "ended as failed"}`,
      );
    }
  });

  test("never prints a token that is not a valid header", async () => {
    using api = serve("finished", false);
    const { exitCode, output } = await deploy({ ...api.env, COOLIFY_API_TOKEN: "secret\nvalue" });
    expect(exitCode).toBe(1);
    expect(output).not.toContain("secret");
  });
});

describe("the coolify Module", () => {
  const command = "bun run scripts/coolify-deploy-and-wait.ts";

  test.each(
    layouts.flatMap((layout) =>
      ["docker", "docker-static"].flatMap((container) =>
        [false, true].map((encrypted) => ({ layout, container, encrypted })),
      ),
    ),
  )(
    "renders for $container, dotenvx $encrypted ($layout)",
    async ({ layout, container, encrypted }) => {
      const selection = [
        container === "docker" ? "hono" : "vite-react",
        container,
        "coolify",
        ...(encrypted ? ["dotenvx"] : []),
      ];
      const { vfs } = expectBuilt(await buildSelection(selection, layout)).plan;
      const root = packageSchema.parse(JSON.parse(String(vfs.read("package.json"))));
      expect(root.scripts["deploy:coolify"]).toBe(
        encrypted ? `bun run env:run ${command}` : command,
      );
      expect(root.devDependencies["@types/bun"]).toBeDefined();
      expect(vfs.has("scripts/coolify-deploy-and-wait.ts")).toBe(true);

      const compose: unknown = Bun.YAML.parse(String(vfs.read("docker-compose.coolify.yaml")));
      const key = "DOTENV_PRIVATE_KEY_PRODUCTION";
      expect(compose).toEqual({
        services: {
          app: {
            build: {
              context: ".",
              dockerfile: "Dockerfile",
              ...(encrypted ? { secrets: [key] } : {}),
            },
            environment: ["PORT=3000", ...(encrypted ? [`${key}=\${${key}:-}`] : [])],
            expose: ["3000"],
            restart: "unless-stopped",
          },
        },
        ...(encrypted ? { secrets: { [key]: { environment: key } } } : {}),
      });
    },
  );

  test("seeds empty env values that env validation ignores", async () => {
    const { vfs } = expectBuilt(
      await buildSelection(["hono", "docker", "coolify", "t3-env"], "single"),
    ).plan;
    for (const name of ["COOLIFY_API_TOKEN", "COOLIFY_APP_UUID", "COOLIFY_API_BASE_URL"]) {
      expect(String(vfs.read(".env"))).toMatch(new RegExp(`^${name}=(?:"")?$`, "m"));
      expect(String(vfs.read("src/env.ts"))).not.toContain(name);
    }
  });

  test("its Region enables build secrets before the key is added", async () => {
    const { vfs } = expectBuilt(
      await buildSelection(["next", "docker", "coolify", "dotenvx"], "single"),
    ).plan;
    const guide = String(vfs.read("AGENTS.md"));
    const setup = guide.slice(guide.indexOf("\n## coolify\n"));
    const enable = setup.indexOf("Use Docker Build Secrets");
    expect(enable).toBeGreaterThan(-1);
    expect(setup.indexOf("add `DOTENV_PRIVATE_KEY_PRODUCTION`")).toBeGreaterThan(enable);
    expect(setup).toContain("`docker history`");
    expect(setup).toContain("BuildKit");
  });

  test("is one minor bump and its Region names what it ships", async () => {
    const manifest = parseManifest(coolifySource);
    expect(manifest.version).toBe("1.2.0");
    const { vfs } = expectBuilt(await buildSelection(["docker", "coolify"], "single")).plan;
    const guide = String(vfs.read("AGENTS.md"));
    for (const { to } of manifest.files) expect(guide).toContain(`\`${to}\``);
    for (const { key } of manifest.env) expect(guide).toContain(`\`${key}\``);
    expect(guide).toContain("`bun run deploy:coolify`");
  });
});

import { describe, expect, test } from "bun:test";

import { type ProxyStep, runProxyChain } from "../../../../registry-src/next/files/proxy-chain.ts";

const forwarded = () => new Response("page");

function run(
  url: string,
  steps: readonly ProxyStep[],
  options: {
    bypass?: readonly string[];
    headers?: Record<string, string>;
    forward?: (requestHeaders: Headers) => Response;
  } = {},
) {
  return runProxyChain({
    request: new Request(url, { headers: options.headers ?? {} }),
    steps,
    bypass: options.bypass ?? [],
    forward: options.forward ?? forwarded,
  });
}

describe("next proxy chain", () => {
  test("a returned redirect stops the chain and keeps earlier set-cookie values", async () => {
    const calls: string[] = [];
    const response = await run("http://app.test/dashboard", [
      ({ responseHeaders }) => {
        responseHeaders.append("set-cookie", "a=1; Path=/");
        return undefined;
      },
      ({ responseHeaders }) => {
        responseHeaders.append("set-cookie", "b=2; Path=/");
        responseHeaders.set("x-step", "second");
        return Promise.resolve(undefined);
      },
      () => Response.redirect("http://app.test/sign-in", 307),
      () => {
        calls.push("late");
        return undefined;
      },
    ]);

    expect(calls).toEqual([]);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://app.test/sign-in");
    expect(response.headers.getSetCookie()).toEqual(["a=1; Path=/", "b=2; Path=/"]);
    expect(response.headers.get("x-step")).toBe("second");
  });

  test("appends set-cookie to the response's own cookies and overwrites other headers", async () => {
    const response = await run(
      "http://app.test/",
      [
        ({ responseHeaders }) => {
          responseHeaders.append("set-cookie", "a=1");
          responseHeaders.set("cache-control", "no-store");
          return undefined;
        },
      ],
      {
        forward: () =>
          new Response("page", {
            headers: { "set-cookie": "own=1", "cache-control": "public" },
          }),
      },
    );

    expect(response.headers.getSetCookie()).toEqual(["own=1", "a=1"]);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toBe("page");
  });

  test("forwards the request headers the steps changed", async () => {
    let seen: string | null = null;
    await run(
      "http://app.test/",
      [
        ({ requestHeaders }) => {
          requestHeaders.set("cookie", "other=1; NEXT_LOCALE=es");
          return undefined;
        },
      ],
      {
        headers: { cookie: "other=1" },
        forward: (requestHeaders) => {
          seen = requestHeaders.get("cookie");
          return new Response("page");
        },
      },
    );

    expect(String(seen)).toBe("other=1; NEXT_LOCALE=es");
  });

  test.each([
    ["/ingest", []],
    ["/ingest/", []],
    ["/ingest/e?x=1", []],
    ["/ingestion", ["step"]],
    ["/app/ingest", ["step"]],
  ] as const)("runs steps on %s unless it is bypassed", async (path, expected) => {
    const calls: string[] = [];
    await run(
      `http://app.test${path}`,
      [
        () => {
          calls.push("step");
          return undefined;
        },
      ],
      { bypass: ["/ingest"] },
    );

    expect(calls).toEqual([...expected]);
  });
});

import { NextResponse } from "next/server";

import { type ProxyStep, runProxyChain } from "./proxy-chain";

/**
 * The steps every matched request goes through, in order.
 */
export const proxySteps: ProxyStep[] = [];

/**
 * Path prefixes that skip every step: the exact path and everything below it.
 */
export const proxyBypass: string[] = [];

/**
 * Next's request proxy.
 */
export function proxy(request: Request) {
  return runProxyChain({
    request,
    steps: proxySteps,
    bypass: proxyBypass,
    forward: (requestHeaders) => NextResponse.next({ request: { headers: requestHeaders } }),
  });
}

/**
 * Skips `_next` and paths with a file extension. Next reads the matcher at build time, so it
 * stays a literal.
 */
export const config = {
  matcher: ["/((?!_next/|.*\\..*).*)"],
};

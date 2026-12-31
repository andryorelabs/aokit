import type { Instrumentation } from "next";

import { distinctIdFromCookie } from "./distinct-id";

/**
 * Sends a request error to PostHog. The client loads only on Node, where posthog-node runs.
 */
export const captureRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context,
) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getPostHogServer } = await import("../server/posthog");
    const { cookie } = request.headers;
    const distinctId = distinctIdFromCookie(Array.isArray(cookie) ? cookie.join("; ") : cookie);
    await getPostHogServer()?.captureExceptionImmediate(error, {
      ...(distinctId === undefined ? {} : { distinctId }),
      properties: { method: request.method, routePath: context.routePath },
    });
  }
};

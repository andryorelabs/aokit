// oxlint-disable-next-line import/no-unassigned-import -- the import fails a client bundle that reaches this file
import "server-only";
import { PostHog } from "posthog-node";

import { postHogHost } from "../analytics/rewrites";

const cache: Partial<Record<symbol, PostHog>> = globalThis;
const clientKey = Symbol.for("aokit.posthog");

/**
 * The process's PostHog client, or null when `NEXT_PUBLIC_POSTHOG_KEY` is unset. It lives on
 * `globalThis` because Next can load this module more than once.
 */
export function getPostHogServer(): PostHog | null {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return null;
  cache[clientKey] ??= new PostHog(key, {
    host: postHogHost(process.env.NEXT_PUBLIC_POSTHOG_HOST),
  });
  return cache[clientKey];
}

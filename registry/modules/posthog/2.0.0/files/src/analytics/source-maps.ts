import { withPostHogConfig } from "@posthog/nextjs-config";
import type { NextConfig } from "next";

import { postHogHost } from "./rewrites";

/**
 * Uploads source maps to PostHog when `POSTHOG_API_KEY` and `POSTHOG_PROJECT_ID` are both set. A
 * failed upload is logged and the build continues.
 */
export function withPostHogSourceMaps(config: NextConfig) {
  const personalApiKey = process.env.POSTHOG_API_KEY;
  const projectId = process.env.POSTHOG_PROJECT_ID;
  if (!personalApiKey || !projectId) return config;
  return withPostHogConfig(config, {
    personalApiKey,
    projectId,
    host: postHogHost(process.env.NEXT_PUBLIC_POSTHOG_HOST),
    sourcemaps: { failOnError: false, deleteAfterUpload: true },
  });
}

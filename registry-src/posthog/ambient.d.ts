declare module "posthog-js" {
  interface PostHog {
    init(
      key: string,
      options?: {
        api_host?: string;
        ui_host?: string;
        defaults?: string;
        capture_exceptions?: boolean;
        mask_personal_data_properties?: boolean;
        session_recording?: { maskAllInputs?: boolean };
      },
    ): void;
  }

  export const posthog: PostHog;
}

declare module "posthog-node" {
  export class PostHog {
    constructor(key: string, options?: { host?: string });
    captureExceptionImmediate(
      error: unknown,
      options?: { distinctId?: string; properties?: Record<string, unknown> },
    ): Promise<void>;
  }
}

declare module "@posthog/nextjs-config" {
  import type { NextConfig } from "next";

  export function withPostHogConfig(
    config: NextConfig,
    options: {
      personalApiKey?: string;
      projectId?: string;
      host?: string;
      sourcemaps?: { failOnError?: boolean; deleteAfterUpload?: boolean };
    },
  ): (phase: string, context: Readonly<{ defaultConfig: NextConfig }>) => Promise<NextConfig>;
}

declare module "server-only" {}

declare module "next" {
  export interface NextConfig {
    reactCompiler?: boolean;
    poweredByHeader?: boolean;
    agentRules?: boolean;
    experimental?: { agentUpgrade?: false };
    transpilePackages?: string[];
    headers?: () => Promise<{ source: string; headers: { key: string; value: string }[] }[]>;
    rewrites?: () => Promise<
      | { source: string; destination: string }[]
      | { beforeFiles: { source: string; destination: string }[] }
    >;
  }
  export interface Metadata {
    title?: string;
    description?: string;
  }
  export namespace Instrumentation {
    export type onRequestError = (
      error: unknown,
      request: Readonly<{
        path: string;
        method: string;
        headers: Readonly<Record<string, string | string[] | undefined>>;
      }>,
      context: Readonly<{ routePath: string }>,
    ) => void | Promise<void>;
  }
}

declare module "next/server" {
  export const NextResponse: { next(init?: { request?: { headers?: Headers } }): Response };
}

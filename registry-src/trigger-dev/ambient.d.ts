declare module "@trigger.dev/sdk" {
  import type { BuildExtension } from "@trigger.dev/build";

  export function defineConfig(config: {
    project: string;
    runtime: "node-24";
    dirs: string[];
    maxDuration: number;
    retries: {
      default: {
        maxAttempts: number;
        factor: number;
        minTimeoutInMs: number;
        maxTimeoutInMs: number;
        randomize: boolean;
      };
    };
    build: { extensions: BuildExtension[] };
  }): object;
  export function task(definition: {
    id: string;
    run: (payload: { name: string }) => Promise<object>;
  }): object;
}

declare module "@trigger.dev/build" {
  export interface BuildExtension {
    name: string;
  }
}

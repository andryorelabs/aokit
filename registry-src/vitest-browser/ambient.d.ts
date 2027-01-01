declare module "vitest" {
  export function afterEach(run: () => void | Promise<void>): void;
  export const vi: { restoreAllMocks(): void };
  export namespace expect {
    function element(locator: unknown): { toHaveFocus(): Promise<void> };
  }
}

declare module "vitest/browser" {
  export const page: { getByRole(role: string, options?: { name?: string }): unknown };
  export const userEvent: { keyboard(text: string): Promise<void> };
}

declare module "vitest/config" {
  export function defineConfig(config: {
    test?: {
      include?: string[];
      setupFiles?: string[];
      browser?: {
        enabled: boolean;
        headless: boolean;
        provider: unknown;
        instances: { browser: string }[];
      };
    };
  }): object;
}

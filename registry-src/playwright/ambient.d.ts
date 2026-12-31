declare module "@playwright/test" {
  interface Locator {
    click(): Promise<void>;
  }
  interface Page {
    goto(url: string): Promise<unknown>;
    locator(selector: string): Locator;
    url(): string;
  }
  interface ConsoleMessage {
    type(): string;
    text(): string;
    location(): { url: string };
  }
  interface WebError {
    error(): Error;
    page(): Page | null;
  }
  interface Response {
    status(): number;
    url(): string;
  }
  export interface BrowserContext {
    on(event: "console", listener: (message: ConsoleMessage) => void): this;
    on(event: "weberror", listener: (webError: WebError) => void): this;
    on(event: "response", listener: (response: Response) => void): this;
  }
  interface Expectation {
    toBeVisible(): Promise<void>;
    toEqual(expected: unknown): void;
  }
  interface TestArguments {
    page: Page;
    context: BrowserContext;
    baseURL: string | undefined;
  }
  type Fixtures<Extension> = {
    [Name in keyof Extension]: [
      (args: TestArguments, use: (value: Extension[Name]) => Promise<void>) => void | Promise<void>,
      { auto?: boolean },
    ];
  };
  interface Test<Arguments> {
    (name: string, run: (fixtures: Arguments) => void | Promise<void>): void;
    extend<Extension extends object>(fixtures: Fixtures<Extension>): Test<Arguments & Extension>;
  }
  export const test: Test<TestArguments>;
  export function expect(value: unknown): Expectation;
  export function defineConfig(config: object): object;
  export const devices: Record<string, object>;
}

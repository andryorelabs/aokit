/** How a web base serves its production build on CI, and the path that answers once it is ready. */
export interface ServerData {
  command: string;
  readyPath: string;
}

/** The data contributed to the `e2e.server` Extension point; `playwright.config.ts` reads it. */
export const contributedServer: { server?: ServerData } = {};

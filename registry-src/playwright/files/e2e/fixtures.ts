import { expect, test as base } from "@playwright/test";
import type { BrowserContext } from "@playwright/test";

import { allowlist } from "./allowlist";
import { assertAllowlist, matchProblem } from "./browser-problems";
import type { BrowserProblem } from "./browser-problems";

const failedRequest = "Failed to load resource";
const failedStatus = `${failedRequest}: the server responded with a status of`;

function isSameOrigin(url: string, baseURL: string | undefined): boolean {
  if (baseURL === undefined || !URL.canParse(url)) return false;
  return new URL(url).origin === new URL(baseURL).origin;
}

function watchProblems(context: BrowserContext, baseURL: string | undefined): BrowserProblem[] {
  const problems: BrowserProblem[] = [];
  context.on("console", (message) => {
    const text = message.text();
    const { url } = message.location();
    const isReportedByResponse =
      text.startsWith(failedRequest) &&
      (text.startsWith(failedStatus) || !isSameOrigin(url, baseURL));
    if (message.type() === "error" && !isReportedByResponse) {
      problems.push({ kind: "console", message: text, url });
    }
  });
  context.on("weberror", (webError) => {
    const url = webError.page()?.url() ?? "";
    problems.push({ kind: "page", message: webError.error().message, url });
  });
  context.on("response", (response) => {
    const url = response.url();
    if (response.status() >= 400 && isSameOrigin(url, baseURL)) {
      problems.push({ kind: "response", message: `status ${response.status()} from ${url}`, url });
    }
  });
  return problems;
}

/** Playwright's `test`, failing on console errors, page errors and same-origin error responses. */
export const test = base.extend<{ browserProblems: BrowserProblem[] }>({
  browserProblems: [
    async ({ context, baseURL }, provide) => {
      assertAllowlist(allowlist);
      const problems = watchProblems(context, baseURL);
      await provide(problems);
      expect(problems.filter((problem) => !matchProblem(problem, allowlist))).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** The jobs of the `github-ci` Module's `ci.yml`, job id to check name, in file order. */
export const moduleCiJobs = {
  plan: "plan",
  check: "check",
  commitlint: "Commitlint",
  integration: "Integration tests",
  browser: "Browser tests",
  e2e: "E2E tests",
  drift: "Database drift",
  "ci-passed": "CI passed",
} as const;

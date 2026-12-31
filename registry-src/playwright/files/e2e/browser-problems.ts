/** Something the browser reported while a test ran. */
export interface BrowserProblem {
  kind: "console" | "page" | "response";
  message: string;
  url: string;
}

/** A known problem to let through: `pattern` is a substring of its message or URL. */
export interface AllowlistEntry {
  pattern: string;
  reason: string;
}

/** Raised for an allowlist entry that has an empty pattern or reason. */
export class AllowlistError extends Error {
  constructor(entry: AllowlistEntry, field: "pattern" | "reason") {
    super(`e2e/allowlist.ts: entry "${entry.pattern}" has an empty ${field}`);
    this.name = "AllowlistError";
  }
}

/** Rejects the whole allowlist when any entry is missing its pattern or its reason. */
export function assertAllowlist(allowlist: readonly AllowlistEntry[]): void {
  for (const entry of allowlist) {
    if (entry.pattern.trim() === "") throw new AllowlistError(entry, "pattern");
    if (entry.reason.trim() === "") throw new AllowlistError(entry, "reason");
  }
}

/** The allowlist entry that lets `problem` through, if there is one. */
export function matchProblem(
  problem: BrowserProblem,
  allowlist: readonly AllowlistEntry[],
): AllowlistEntry | undefined {
  assertAllowlist(allowlist);
  return allowlist.find(
    ({ pattern }) => problem.message.includes(pattern) || problem.url.includes(pattern),
  );
}

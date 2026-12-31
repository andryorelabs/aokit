/**
 * Source modules that no test imports, each mapped to the reason, for example
 * `"src/main.ts": "process entry point, exercised by the end-to-end run"`.
 * Add a test instead of adding an entry.
 */
export const coverageExemptions: Readonly<Record<string, string>> = {};

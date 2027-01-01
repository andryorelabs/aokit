# Testing

Tests run with `bun test`, through `bun run test`. Coverage is on by default and gated by a floor, so a regression fails the same command that runs the tests.

## Coverage threshold

`bunfig.toml` enables coverage, sets `coverageSkipTestFiles` so test files do not count toward their own score, and writes an lcov report next to the text table. `bun run test` runs `bun test` through `tools/coverage/run-tests.ts` and then `tools/coverage/check-threshold.ts`, which fails the command when the "All files" line or function coverage is below `LINE_THRESHOLD` (99.7%) or `FUNCTION_THRESHOLD` (99.9%). The figure is the mean of the per-file percentages, the same number as the "All files" row of the table. A filtered run (`bun run test <path>`) measures part of the suite and skips the gate. See [ADR 0028](../adr/0028-coverage-gate-on-the-all-files-figure.md).

The policy has two halves:

- Add tests instead of lowering the threshold.
- Raise the threshold when coverage rises, so the gain cannot silently erode.

A threshold is never lowered to make a gate pass, and a file is never added to `coveragePathIgnorePatterns` to hide it. Measure with `bun run test` before changing the value.

## Per-file floor and exceptions

The same check compares every file in the report with a floor of 97% lines and 98% functions, so a low file cannot hide behind the mean. A file under the floor fails the run, and the message names the file and both figures.

A file that cannot reach the floor is listed in `tools/coverage/coverage-exceptions.ts`. Each entry has the file path, a non-empty reason, and its own line and function floor set to the measured value. The check fails on an exception when:

- its file is missing from the report;
- its file now meets the floor, so the exception is stale and must be deleted;
- its reason is empty;
- its file is under the entry's own floor.

An exception is a last resort for code a test cannot reach, such as a branch shadowed by an earlier failure. Prefer writing the test, and never lower an entry's floor to make the gate pass.

## Coverage manifest

`tools/coverage/coverage-manifest.test.ts` requires every `packages/*/src/**/*.ts` module to be imported directly by at least one `*.test.ts`, or to be listed in `tools/coverage/coverage-exemptions.ts` with a non-empty reason.

- A new module with no importing test and no exemption fails the test.
- An exemption with an empty reason fails.
- A stale exemption fails: one that names a module that no longer exists, or one that a test now imports. Delete the entry when you add the test.

An exemption records why a module has no direct test, such as a process entry point that only spawned-CLI tests reach. It is a last resort; prefer writing the test.

## Gate rule

Rules from standard v2 carry their V number and project types, defined in the [legend](README.md#levels-and-project-types). The v1 rule E4 was numbered twice (here and in [tooling](tooling.md)); this one is renumbered E9.

- **E3** (V25, must, all) Coverage has a raise-only gate (a per-file coverage floor, such as the Vitest `perFile` option, plus a threshold that may only rise), and a coverage manifest or an equivalent check covers every source module of every package, whatever the test runner. Reason: a gain cannot erode, and no module hides from the gate.
- **E9** (V25, must, all) Every file meets the per-file floor (aokit: 97% lines and 98% functions) unless it is a listed coverage exception with a reason and its own floor, whatever the test runner. Reason: the mean cannot hide a low file.
- **E19** (V26, should, mono) Coverage floors are per workspace, in one JSON file. Reason: a workspace's floor is data, and one workspace cannot hide behind another.
- **E20** (V27, should, E2E) CI summarises tests that passed only on retry (flaky tests). Reason: a flaky test is visible before it becomes a failure.

## Test layers in generated Projects

aokit's own tests run with `bun test`. A generated Project can add layers, each named by its file suffix ([ADR 0035](../adr/0035-test-layers-are-named-by-file-suffix.md)) and run by its own script.

| Layer                           | Module              | Files                   | Script             |
| ------------------------------- | ------------------- | ----------------------- | ------------------ |
| Unit                            | `bun-test`          | `*.test.ts`             | `test`             |
| Component, in a real browser    | `vitest-browser`    | `*.browser-test.tsx`    | `test:browser`     |
| Integration, on a real Postgres | `integration-tests` | `*.integration.test.ts` | `test:integration` |
| End to end, with accessibility  | `playwright`, `axe` | `*.e2e.ts`              | `test:e2e`         |

The `vitest` Module is the Vitest alternative for the unit layer. `vitest-react`, which requires `vitest` and conflicts with `vitest-browser`, covers the component layers: its `test:react` script runs `*.dom-test.tsx` in a DOM environment and `*.browser-test.tsx` in a real browser. The [Module catalog](../architecture/module-catalog.md#quality-and-tooling) lists what each Module requires and conflicts with.

## Related

- [Tooling](tooling.md) covers the lint and format gates that run alongside tests in `bun run check`.
- Terms follow [GLOSSARY.md](../../GLOSSARY.md).

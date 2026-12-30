import { expect, test } from "bun:test";

import { AokitError } from "../../src/cli/envelope.ts";
import { mergeYaml } from "../../src/patchers/yaml/index.ts";

test("mergeYaml raises PATCH_INVALID with a fix on invalid YAML", () => {
  const failure = (() => {
    try {
      mergeYaml("a: [unclosed", { b: 1 });
    } catch (error) {
      return error;
    }
    return null;
  })();
  expect(failure).toBeInstanceOf(AokitError);
  if (!(failure instanceof AokitError)) throw new Error("expected an AokitError");
  expect(failure.code).toBe("PATCH_INVALID");
  expect(failure.fix).not.toBe("");
});

const source = `# top comment
base: &base
  image: node # inline comment
services:
  web:
    <<: *base
    ports: ["80"]
`;

test("mergeYaml keeps comments and anchors", () => {
  const result = mergeYaml(source, {
    services: { web: { ports: ["80", "443"] }, db: { image: "pg" } },
  });
  expect(result).toContain("# top comment");
  expect(result).toContain("# inline comment");
  expect(result).toContain("&base");
  expect(result).toContain("*base");
  expect(result).toContain("443");
  expect(result).toContain("db:");
});

test("mergeYaml is idempotent", () => {
  const patch = { services: { web: { ports: ["443"] } }, extra: 1 };
  const once = mergeYaml(source, patch);
  expect(mergeYaml(once, patch)).toBe(once);
});

test("mergeYaml creates a document from empty text", () => {
  expect(mergeYaml("", { a: 1 })).toBe("a: 1\n");
});

test("mergeYaml keeps anchors and the data behind an aliased value", () => {
  const result = mergeYaml("base: &b\n  a: 1\ndev: *b\n", { dev: { c: 2 } });
  expect(result).toContain("base: &b");
  expect(result).toContain("a: 1");
  expect(result).toContain("c: 2");
  expect(mergeYaml(result, { dev: { c: 2 } })).toBe(result);
});

test("mergeYaml does not duplicate a value already present through an alias", () => {
  const aliased = "x: &x foo\nlist: [*x]\n";
  expect(mergeYaml(aliased, { list: ["foo"] })).toBe(mergeYaml(aliased, {}));
});

test("mergeYaml lets a scalar patch replace an aliased value", () => {
  const result = mergeYaml("x: &x foo\ny: *x\n", { y: "bar" });
  expect(result).toContain("x: &x foo");
  expect(result).toContain("y: bar");
});

const workflow = `name: CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
  check:
    # A line longer than 80 columns must not be folded.
    runs-on: \${{ github.event.pull_request.head.repo.fork && 'ubuntu-latest' || vars.RUNNER || 'ubuntu-latest' }}
    steps:
      - run: |
          echo "one"
          echo "two"
`;

test("mergeYaml returns the text byte-identical when the patch changes nothing", () => {
  expect(mergeYaml(workflow, { on: { push: { branches: ["main"] } } })).toBe(workflow);
});

test("mergeYaml changes only the line the patch touches", () => {
  expect(mergeYaml(workflow, { on: { push: { branches: ["develop"] } } })).toBe(
    workflow.replace("[main]", "[main, develop]"),
  );
});

import type { ModuleManifest } from "@aokit/module";

/**
 * One broken limit of the Region budget (ADR 0034): `actual` is the measured value, `limit` the most allowed.
 */
export interface RegionProblem {
  module: string;
  rule: "lines" | "chars" | "key-files";
  actual: number;
  limit: number;
}

const limits: Readonly<Record<RegionProblem["rule"], number>> = {
  lines: 6,
  chars: 700,
  "key-files": 0,
};

const agentFile = "AGENTS.md";
const regionMarker = /^\s*<!-- aokit:(?:begin|end) \S+ -->\s*$/u;
const keyFilesHeading =
  /^(?:#{1,6}\s+(?:\*\*)?key files\b.*|(?:\*\*)?key files(?:\*\*)?(?:[,:(].*)?)$/iu;

function contentLinesOf(text: string): string[] {
  return text.split(/\r?\n/u).filter((line) => line.trim() !== "" && !regionMarker.test(line));
}

/**
 * The number of content lines: non-blank lines that are not Region markers.
 */
export function contentLines(text: string): number {
  return contentLinesOf(text).length;
}

function checkRegion(module: string, content: string): RegionProblem[] {
  const lines = contentLinesOf(content);
  const measured: Readonly<Record<RegionProblem["rule"], number>> = {
    lines: lines.length,
    chars: lines.reduce((total, line) => total + line.length, 0),
    "key-files": lines.filter((line) => keyFilesHeading.test(line.trim())).length,
  };
  return (["lines", "chars", "key-files"] as const)
    .filter((rule) => measured[rule] > limits[rule])
    .map((rule) => ({ module, rule, actual: measured[rule], limit: limits[rule] }));
}

/**
 * Checks every `AGENTS.md` Region of the manifests against the budget. Characters are those of the
 * content lines, line breaks excluded, measured on the manifest text before interpolation.
 */
export function checkRegionBudget(manifests: readonly ModuleManifest[]): RegionProblem[] {
  return manifests.flatMap((manifest) =>
    manifest.ops.flatMap((op) =>
      op.op === "appendRegion" && "file" in op && op.file === agentFile
        ? checkRegion(manifest.name, op.content)
        : [],
    ),
  );
}

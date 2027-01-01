/** One rule axe found broken, with the elements that break it. */
interface AccessibilityViolation {
  id: string;
  impact?: string | null;
  help: string;
  helpUrl: string;
  nodes: readonly { target: readonly (string | readonly string[])[] }[];
}

/** A rule to let through, by its axe id. */
export interface AccessibilityExemption {
  rule: string;
  reason: string;
}

/** Raised for an exemption that has an empty rule or no reason. */
class ExemptionError extends Error {
  constructor(exemption: AccessibilityExemption, field: "rule" | "reason") {
    super(`accessibility exemption "${exemption.rule}" has an empty ${field}`);
    this.name = "ExemptionError";
  }
}

/** Also true for a missing value, which an untyped caller can pass. */
function isBlank(value: string | undefined): boolean {
  return (value ?? "").trim() === "";
}

function describe({ id, impact, help, helpUrl, nodes }: AccessibilityViolation): string {
  const elements = nodes.map(({ target }) => `  element: ${target.flat().join(" ")}`);
  return [`[${impact ?? "unknown"}] ${id}: ${help}`, ...elements, `  help: ${helpUrl}`].join("\n");
}

/** Lists each broken rule with its impact, elements and help link. */
export class AccessibilityError extends Error {
  constructor(violations: readonly AccessibilityViolation[]) {
    super(`Accessibility violations:\n\n${violations.map(describe).join("\n\n")}`);
    this.name = "AccessibilityError";
  }
}

/** Rejects the whole list when any exemption is missing its rule or its reason. */
export function assertExemptions(exemptions: readonly AccessibilityExemption[]): void {
  for (const exemption of exemptions) {
    if (exemption.rule.trim() === "") throw new ExemptionError(exemption, "rule");
    if (isBlank(exemption.reason)) throw new ExemptionError(exemption, "reason");
  }
}

/** The violations that no exemption covers. */
export function unexempted(
  violations: readonly AccessibilityViolation[],
  exemptions: readonly AccessibilityExemption[],
): AccessibilityViolation[] {
  const exempted = new Set(exemptions.map(({ rule }) => rule));
  return violations.filter(({ id }) => !exempted.has(id));
}

import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

import { AccessibilityError, assertExemptions, unexempted } from "./accessibility-report";
import type { AccessibilityExemption } from "./accessibility-report";

const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];

/** Settings for one accessibility check. */
interface AccessibilityOptions {
  exemptions?: readonly AccessibilityExemption[];
}

/**
 * Fails when the page breaks a WCAG 2.2 A or AA rule, or a best-practice one, at any impact.
 * An exempted rule is let through; every exemption needs a reason.
 */
export async function expectAccessible(
  page: Page,
  options: AccessibilityOptions = {},
): Promise<void> {
  const exemptions = options.exemptions ?? [];
  assertExemptions(exemptions);
  const { violations } = await new AxeBuilder({ page }).withTags(tags).analyze();
  const remaining = unexempted(violations, exemptions);
  if (remaining.length > 0) throw new AccessibilityError(remaining);
}

import { definePlugin } from "@oxlint/plugins";

import { baselineLocalRules } from "../../registry-src/oxc/files/oxlint-plugin.ts";

/**
 * Project-local Oxlint rules, loaded as a jsPlugin under the `local` alias:
 * the `oxc` Module's baseline rules.
 */
export default definePlugin({
  meta: { name: "local" },
  rules: baselineLocalRules,
});

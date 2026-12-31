import { defineModule } from "@aokit/module";

const configsRegion = `import eslintReact from "@eslint-react/eslint-plugin";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";

contributedConfigs.push(
  jsxA11y.flatConfigs.recommended,
  reactHooks.configs.flat.recommended,
  { files: ["**/*.{ts,tsx,mts,cts}"], ...eslintReact.configs["recommended-type-checked"] },
);`;

export default defineModule({
  name: "eslint-react",
  version: "1.0.2",
  description: "React-specific ESLint rules from eslint-react.",
  requires: ["web:react", "ext:eslint.configs@^1"],
  deps: {
    devDependencies: {
      "@eslint-react/eslint-plugin": { range: "catalog" },
      "eslint-plugin-jsx-a11y": { range: "catalog" },
      "eslint-plugin-react-hooks": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      extensionPoint: "eslint.configs",
      range: "^1",
      region: "configs",
      content: configsRegion,
    },
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## eslint-react\n\n- `bun run lint:eslint` also checks React accessibility, hooks and best practices.\n- Fix findings with `bun run lint:eslint --fix`, then fix the rest in the code and rerun.\n",
    },
  ],
});

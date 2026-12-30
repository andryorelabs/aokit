import { defineModule } from "@aokit/module";

export default defineModule({
  name: "react-email",
  version: "2.0.0",
  description: "React Email templates for transactional emails.",
  provides: [{ capability: "email:templates", cardinality: { max: 1 } }],
  files: [
    {
      from: "files/welcome.tsx",
      to: "welcome.tsx",
      target: "emails",
      ownership: "seed",
    },
    {
      from: "files/_shared/email-theme.ts",
      to: "_shared/email-theme.ts",
      target: "emails",
      ownership: "seed",
    },
    {
      from: "files/_shared/email-tailwind.tsx",
      to: "_shared/email-tailwind.tsx",
      target: "emails",
      ownership: "managed",
    },
    {
      from: "files/render-email.ts",
      to: "render-email.ts",
      target: "emails",
      ownership: "managed",
    },
  ],
  deps: {
    dependencies: {
      react: { range: "catalog" },
      "react-email": { range: "catalog" },
    },
    devDependencies: {
      "@types/react": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## react-email\n\nReact Email builds HTML emails from React components.\n\nCommands:\n\n- `bun run email:dev`: preview the templates.\n- `bun run email:build`: build the preview app.\n- `bun run email:export`: export the templates as static HTML.\n\nKey files, in the emails directory:\n\n- `welcome.tsx`: a starter template, yours to edit.\n- `_shared/email-theme.ts`: the colors and font stack of every template, yours to edit.\n- `_shared/email-tailwind.tsx`: `EmailTailwind`, the Tailwind wrapper that reads the theme. Wrap every template in it.\n- `render-email.ts`: `renderEmail(element)` returns the HTML and the plain text of a template.\n\nImport components from `react-email`.\n\nUpgrading from 1.x: `welcome.tsx` and your other templates are yours, so an update does not rewrite them. In each, import the components from `react-email`; the old components package is no longer a dependency and its import fails to typecheck.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "email:dev": "bun run --cwd {{target:emails}} email dev --dir .",
          "email:build": "bun run --cwd {{target:emails}} email build --dir .",
          "email:export": "bun run --cwd {{target:emails}} email export --dir .",
        },
      },
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "next.transpile-packages",
      range: "^1",
      element: '"@react-email/render"',
      when: "web:app-router",
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "next.transpile-packages",
      range: "^1",
      element: '"prettier"',
      when: "web:app-router",
    },
  ],
});

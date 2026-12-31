import { defineModule } from "@aokit/module";

export default defineModule({
  name: "react-email",
  version: "2.0.1",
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
        "\n## react-email\n\n- `bun run email:dev` previews templates, `email:build` builds the preview app, `email:export` writes static HTML.\n- Wrap every template in `EmailTailwind` (`_shared/email-tailwind.tsx`); colors and fonts go in `_shared/email-theme.ts`.\n- `renderEmail(element)` returns both the HTML and the plain text.\n- Upgrading from 1.x: updates never rewrite your templates, so import the components from `react-email` in each.\n",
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

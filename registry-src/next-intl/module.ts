import { defineModule } from "@aokit/module";

export default defineModule({
  name: "next-intl",
  version: "1.2.1",
  description: "Internationalization for Next.js with next-intl.",
  provides: [{ capability: "i18n", cardinality: { max: 1 } }],
  requires: ["web:app-router", "ext:next.plugins@^1", "ext:next.proxy@^1"],
  files: [
    {
      from: "files/src/i18n/locale-step.ts.txt",
      to: "src/i18n/locale-step.ts",
      target: "web",
      ownership: "managed",
    },
    {
      from: "files/src/i18n/routing.ts",
      to: "src/i18n/routing.ts",
      target: "web",
      ownership: "managed",
    },
    {
      from: "files/src/i18n/messages.ts",
      to: "src/i18n/messages.ts",
      target: "web",
      ownership: "managed",
    },
    {
      from: "files/src/i18n/request.ts",
      to: "src/i18n/request.ts",
      target: "web",
      ownership: "managed",
    },
    {
      from: "files/src/app/layout.tsx.txt",
      to: "src/app/layout.tsx",
      target: "web",
      ownership: "managed",
    },
    {
      from: "files/src/messages/en.json",
      to: "src/messages/en.json",
      target: "web",
      ownership: "seed",
    },
  ],
  deps: {
    dependencies: {
      "next-intl": { range: "catalog" },
    },
  },
  override: [
    {
      file: "web:src/app/layout.tsx",
      reason: "renders the request locale and provides its messages to client components",
    },
  ],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## next-intl\n\n- No locale-prefixed routes: the `NEXT_LOCALE` cookie picks the locale, set from `Accept-Language` on a first visit.\n- To add a locale, list it in `src/i18n/routing.ts`, add its file in `src/messages/` and register it in `catalogs` in `src/i18n/messages.ts`.\n- `src/app/layout.tsx` replaces the Next layout: keep its `<html lang>` and the messages it passes to client components.\n",
    },
    {
      op: "addImport",
      target: "web",
      extensionPoint: "next.plugins",
      range: "^1",
      from: "next-intl/plugin",
      default: "createNextIntlPlugin",
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "next.plugins",
      range: "^1",
      element: 'createNextIntlPlugin("./src/i18n/request.ts")',
    },
    {
      op: "addImport",
      target: "web",
      extensionPoint: "next.proxy",
      range: "^1",
      from: "./i18n/locale-step",
      named: ["localeStep"],
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "next.proxy",
      range: "^1",
      element: "localeStep",
    },
  ],
});

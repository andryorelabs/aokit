import { defineModule } from "@aokit/module";

export default defineModule({
  name: "starlight",
  version: "1.0.2",
  description: "Documentation site built with Astro Starlight.",
  provides: [{ capability: "docs-site", cardinality: { max: 1 } }],
  requires: ["ext:astro.integrations@^1"],
  override: [
    {
      file: "web:src/pages/index.astro",
      reason: "the docs landing replaces the Astro starter home page",
    },
  ],
  files: [
    {
      from: "files/content.config.ts",
      to: "src/content.config.ts",
      target: "web",
      ownership: "managed",
    },
    { from: "files/index.astro", to: "src/pages/index.astro", target: "web", ownership: "seed" },
    {
      from: "files/example.mdx",
      to: "src/content/docs/guides/example.mdx",
      target: "web",
      ownership: "seed",
    },
    {
      from: "files/skill/SKILL.md",
      to: ".claude/skills/starlight-docs/SKILL.md",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    dependencies: {
      "@astrojs/starlight": { range: "catalog" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## starlight\n\n- Write docs as Markdown or MDX in `src/content/docs/`; every page needs a `title` in frontmatter.\n- Set the site title and sidebar in the Starlight options in `astro.config.ts`.\n- The landing page `src/pages/index.astro` takes precedence over a `src/content/docs/index.mdx` splash page.\n",
    },
    {
      op: "addImport",
      target: "web",
      extensionPoint: "astro.integrations",
      range: "^1",
      from: "@astrojs/starlight",
      default: "starlight",
    },
    {
      op: "addToArray",
      target: "web",
      extensionPoint: "astro.integrations",
      range: "^1",
      element: 'starlight({ title: "Docs" })',
    },
  ],
});

import { defineModule } from "@aokit/module";

export default defineModule({
  name: "shadcn",
  version: "1.1.0",
  description: "shadcn/ui component setup and configuration.",
  provides: [{ capability: "ui:components", cardinality: { max: 1 } }],
  requires: ["ui:primitives", "styling", "web:react", "ext:styles.theme@^1"],
  files: [
    {
      from: "files/components.json",
      to: "components.json",
      target: "web",
      ownership: "managed",
      unless: "web:app-router",
    },
    {
      from: "files/components.rsc.json",
      to: "components.json",
      target: "web",
      ownership: "managed",
      when: "web:app-router",
    },
    { from: "files/lib/utils.ts", to: "lib/utils.ts", target: "shared-ui", ownership: "seed" },
    { from: "files/ui/sonner.tsx", to: "ui/sonner.tsx", target: "shared-ui", ownership: "seed" },
    {
      from: "files/skill/SKILL.md",
      to: ".claude/skills/shadcn/SKILL.md",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    dependencies: {
      "class-variance-authority": { range: "catalog" },
      clsx: { range: "catalog" },
      "lucide-react": { range: "catalog" },
      react: { range: "catalog" },
      sonner: { range: "catalog" },
      "tailwind-merge": { range: "catalog" },
    },
    devDependencies: {
      "@types/react": { range: "catalog" },
      shadcn: { range: "catalog", target: "web" },
      "tw-animate-css": { range: "catalog", target: "web" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## shadcn\n\nshadcn components on Base UI provide `ui:components`; add items with `aokit add @shadcn/<item>`.\n\nKey files:\n\n- `components.json`: shadcn configuration for Base UI; its aliases match where `aokit add` places items.\n- `lib/utils.ts` (shared-ui Target): the `cn` helper.\n- `ui/sonner.tsx` (shared-ui Target): the toast host.\n- `src/styles.css`: the theme tokens as CSS variables.\n\nSkills:\n\n- `.claude/skills/shadcn/SKILL.md`: how to add and customize shadcn components.\n",
    },
    {
      op: "addCssAtRule",
      extensionPoint: "styles.theme",
      range: "^1",
      rule: "import",
      params: '"tw-animate-css"',
    },
    {
      op: "addCssAtRule",
      extensionPoint: "styles.theme",
      range: "^1",
      rule: "import",
      params: '"shadcn/tailwind.css"',
    },
    {
      op: "addCssAtRule",
      target: "web",
      file: "src/styles.css",
      rule: "custom-variant",
      params: "dark (&:is(.dark *))",
    },
    {
      op: "addCssVariables",
      target: "web",
      file: "src/styles.css",
      group: "light",
      variables: {
        "--radius": "0.625rem",
        "--background": "oklch(1 0 0)",
        "--foreground": "oklch(0.145 0 0)",
        "--card": "oklch(1 0 0)",
        "--card-foreground": "oklch(0.145 0 0)",
        "--popover": "oklch(1 0 0)",
        "--popover-foreground": "oklch(0.145 0 0)",
        "--primary": "oklch(0.205 0 0)",
        "--primary-foreground": "oklch(0.985 0 0)",
        "--secondary": "oklch(0.97 0 0)",
        "--secondary-foreground": "oklch(0.205 0 0)",
        "--muted": "oklch(0.97 0 0)",
        "--muted-foreground": "oklch(0.556 0 0)",
        "--accent": "oklch(0.97 0 0)",
        "--accent-foreground": "oklch(0.205 0 0)",
        "--destructive": "oklch(0.577 0.245 27.325)",
        "--border": "oklch(0.922 0 0)",
        "--input": "oklch(0.922 0 0)",
        "--ring": "oklch(0.708 0 0)",
        "--chart-1": "oklch(0.646 0.222 41.116)",
        "--chart-2": "oklch(0.6 0.118 184.704)",
        "--chart-3": "oklch(0.398 0.07 227.392)",
        "--chart-4": "oklch(0.828 0.189 84.429)",
        "--chart-5": "oklch(0.769 0.188 70.08)",
        "--sidebar": "oklch(0.985 0 0)",
        "--sidebar-foreground": "oklch(0.145 0 0)",
        "--sidebar-primary": "oklch(0.205 0 0)",
        "--sidebar-primary-foreground": "oklch(0.985 0 0)",
        "--sidebar-accent": "oklch(0.97 0 0)",
        "--sidebar-accent-foreground": "oklch(0.205 0 0)",
        "--sidebar-border": "oklch(0.922 0 0)",
        "--sidebar-ring": "oklch(0.708 0 0)",
      },
    },
    {
      op: "addCssVariables",
      target: "web",
      file: "src/styles.css",
      group: "dark",
      variables: {
        "--background": "oklch(0.145 0 0)",
        "--foreground": "oklch(0.985 0 0)",
        "--card": "oklch(0.205 0 0)",
        "--card-foreground": "oklch(0.985 0 0)",
        "--popover": "oklch(0.205 0 0)",
        "--popover-foreground": "oklch(0.985 0 0)",
        "--primary": "oklch(0.922 0 0)",
        "--primary-foreground": "oklch(0.205 0 0)",
        "--secondary": "oklch(0.269 0 0)",
        "--secondary-foreground": "oklch(0.985 0 0)",
        "--muted": "oklch(0.269 0 0)",
        "--muted-foreground": "oklch(0.708 0 0)",
        "--accent": "oklch(0.269 0 0)",
        "--accent-foreground": "oklch(0.985 0 0)",
        "--destructive": "oklch(0.704 0.191 22.216)",
        "--border": "oklch(1 0 0 / 10%)",
        "--input": "oklch(1 0 0 / 15%)",
        "--ring": "oklch(0.556 0 0)",
        "--chart-1": "oklch(0.488 0.243 264.376)",
        "--chart-2": "oklch(0.696 0.17 162.48)",
        "--chart-3": "oklch(0.769 0.188 70.08)",
        "--chart-4": "oklch(0.627 0.265 303.9)",
        "--chart-5": "oklch(0.645 0.246 16.439)",
        "--sidebar": "oklch(0.205 0 0)",
        "--sidebar-foreground": "oklch(0.985 0 0)",
        "--sidebar-primary": "oklch(0.488 0.243 264.376)",
        "--sidebar-primary-foreground": "oklch(0.985 0 0)",
        "--sidebar-accent": "oklch(0.269 0 0)",
        "--sidebar-accent-foreground": "oklch(0.985 0 0)",
        "--sidebar-border": "oklch(1 0 0 / 10%)",
        "--sidebar-ring": "oklch(0.556 0 0)",
      },
    },
    {
      op: "addCssAtRule",
      target: "web",
      file: "src/styles.css",
      rule: "theme",
      params: "inline",
      body:
        "--color-background: var(--background);\n" +
        "--color-foreground: var(--foreground);\n" +
        "--color-card: var(--card);\n" +
        "--color-card-foreground: var(--card-foreground);\n" +
        "--color-popover: var(--popover);\n" +
        "--color-popover-foreground: var(--popover-foreground);\n" +
        "--color-primary: var(--primary);\n" +
        "--color-primary-foreground: var(--primary-foreground);\n" +
        "--color-secondary: var(--secondary);\n" +
        "--color-secondary-foreground: var(--secondary-foreground);\n" +
        "--color-muted: var(--muted);\n" +
        "--color-muted-foreground: var(--muted-foreground);\n" +
        "--color-accent: var(--accent);\n" +
        "--color-accent-foreground: var(--accent-foreground);\n" +
        "--color-destructive: var(--destructive);\n" +
        "--color-border: var(--border);\n" +
        "--color-input: var(--input);\n" +
        "--color-ring: var(--ring);\n" +
        "--color-chart-1: var(--chart-1);\n" +
        "--color-chart-2: var(--chart-2);\n" +
        "--color-chart-3: var(--chart-3);\n" +
        "--color-chart-4: var(--chart-4);\n" +
        "--color-chart-5: var(--chart-5);\n" +
        "--color-sidebar: var(--sidebar);\n" +
        "--color-sidebar-foreground: var(--sidebar-foreground);\n" +
        "--color-sidebar-primary: var(--sidebar-primary);\n" +
        "--color-sidebar-primary-foreground: var(--sidebar-primary-foreground);\n" +
        "--color-sidebar-accent: var(--sidebar-accent);\n" +
        "--color-sidebar-accent-foreground: var(--sidebar-accent-foreground);\n" +
        "--color-sidebar-border: var(--sidebar-border);\n" +
        "--color-sidebar-ring: var(--sidebar-ring);\n" +
        "--radius-sm: calc(var(--radius) * 0.6);\n" +
        "--radius-md: calc(var(--radius) * 0.8);\n" +
        "--radius-lg: var(--radius);\n" +
        "--radius-xl: calc(var(--radius) * 1.4);\n" +
        "--radius-2xl: calc(var(--radius) * 1.8);\n" +
        "--radius-3xl: calc(var(--radius) * 2.2);\n" +
        "--radius-4xl: calc(var(--radius) * 2.6);\n",
    },
  ],
});

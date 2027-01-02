import { defineModule } from "@aokit/module";

const fromWebTarget = (compiler: string) => `bun run --cwd {{target:web}} ${compiler}`;

const appTypecheck = `${fromWebTarget("tsrs")} --noEmit --fast`;

const astroTypecheck = `${fromWebTarget("astro")} sync && ${fromWebTarget("tsrs")} -p tsconfig.check.json --runExternalCode --fast`;

const extensionTypecheck = "bun tsrs --noEmit -p {{target:web}}/tsconfig.json --fast";

const typecheckScript = (command: string) => ({ scripts: { "typecheck:tsrs": command } });

export default defineModule({
  name: "tsrs",
  version: "1.0.0",
  description: "Opt-in tsrs type-aware backend, the Rust port of the TypeScript 7 compiler.",
  requires: ["web", "lint"],
  deps: {
    devDependencies: {
      tsrs: { range: "catalog", pinGroup: "oxc" },
    },
  },
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## tsrs\n\n- `bun run typecheck:tsrs` typechecks with tsrs; `typecheck` stays on TypeScript 7.\n- Oxlint's type-aware rules also run on tsrs, so findings can differ.\n- To roll back, run `aokit remove tsrs`.\n",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: typecheckScript(appTypecheck),
      when: "web:app-router",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: typecheckScript(appTypecheck),
      when: "web:spa",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: typecheckScript(astroTypecheck),
      when: "web:static",
      unless: "web:spa",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: typecheckScript(extensionTypecheck),
      when: "web:extension",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "knip.json",
      value: { ignoreDependencies: ["tsrs"] },
      when: "unused-code",
    },
    {
      op: "mergeJson",
      extensionPoint: "renovate.rules",
      range: "^1",
      value: [
        {
          groupName: "oxc",
          matchPackageNames: ["tsrs"],
          rangeStrategy: "pin",
          automerge: false,
        },
      ],
      when: "dep-updates",
    },
  ],
});

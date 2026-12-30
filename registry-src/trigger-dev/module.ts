import { defineModule } from "@aokit/module";

export default defineModule({
  name: "trigger-dev",
  version: "1.1.0",
  description: "Background jobs and scheduled tasks with Trigger.dev.",
  provides: [{ capability: "jobs", cardinality: { max: 1 } }],
  files: [
    {
      from: "files/trigger.config.ts",
      to: "trigger.config.ts",
      target: "jobs",
      ownership: "managed",
    },
    {
      from: "files/src/trigger/hello-world.ts",
      to: "src/trigger/hello-world.ts",
      target: "jobs",
      ownership: "seed",
    },
    {
      from: "files/src/trigger/init.ts.txt",
      to: "src/trigger/init.ts",
      target: "jobs",
      ownership: "managed",
      when: "orm:prisma",
    },
    {
      from: "files/env.trigger-empty",
      to: ".env.trigger-empty",
      target: "jobs",
      ownership: "managed",
      when: "env:encryption",
    },
    {
      from: "files/skill/SKILL.md",
      to: ".claude/skills/trigger-dev/SKILL.md",
      target: "root",
      ownership: "managed",
    },
  ],
  deps: {
    dependencies: { "@trigger.dev/sdk": { range: "catalog" } },
    devDependencies: {
      "@trigger.dev/build": { range: "catalog" },
      "trigger.dev": { range: "catalog" },
    },
  },
  env: [{ key: "TRIGGER_SECRET_KEY", scope: "jobs", schema: "z.string().min(1)", example: "" }],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## trigger-dev\n\nTrigger.dev runs background jobs on the jobs Target.\n\nCommands:\n\n- `bun run jobs:dev`: connect a local worker.\n- `bun run jobs:deploy`: deploy the tasks.\n\nKey files:\n\n- `trigger.config.ts`: the project config, with retries and the `jobs.build-extensions` point; set `TRIGGER_PROJECT_REF` in `.env`.\n- `src/trigger/hello-world.ts`: a sample task, yours to edit.\n\nSet `TRIGGER_SECRET_KEY` in `.env`; aokit never generates secrets.\n\nSkills:\n\n- `.claude/skills/trigger-dev/SKILL.md`: how to add and run tasks.\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "prisma",
      content:
        "\nTrigger.dev and Prisma:\n\n- `src/trigger/init.ts` disconnects Prisma while a run waits.\n- Set a small `DATABASE_POOL_MAX`, such as 2, in the Trigger.dev environment variables: every run has its own pool.\n- Set `DATABASE_URL` there too.\n",
      when: "orm:prisma",
    },
    {
      op: "addImport",
      target: "jobs",
      extensionPoint: "jobs.build-extensions",
      range: "^1",
      from: "@trigger.dev/build/extensions/prisma",
      named: ["prismaExtension"],
      when: "orm:prisma",
    },
    {
      op: "addToArray",
      target: "jobs",
      extensionPoint: "jobs.build-extensions",
      range: "^1",
      element: 'prismaExtension({ mode: "modern" })',
      when: "orm:prisma",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "jobs:dev": "bun run --cwd {{target:jobs}} trigger dev",
          "jobs:deploy": "bun run --cwd {{target:jobs}} trigger deploy",
        },
      },
      unless: "env:encryption",
    },
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "jobs:dev":
            "bun run env:run bun run --cwd {{target:jobs}} trigger dev --env-file .env.trigger-empty",
          "jobs:deploy":
            "bun run env:run bun run --cwd {{target:jobs}} trigger deploy --env-file .env.trigger-empty",
        },
      },
      when: "env:encryption",
    },
  ],
  extensionPoints: [
    {
      name: "jobs.build-extensions",
      version: "1.0.0",
      target: "jobs",
      kind: "array",
      anchor: "buildExtensions",
      file: "trigger.config.ts",
    },
  ],
});

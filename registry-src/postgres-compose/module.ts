import { defineModule } from "@aokit/module";

export default defineModule({
  name: "postgres-compose",
  version: "1.1.1",
  description: "Local PostgreSQL database through Docker Compose.",
  provides: [{ capability: "db:postgres", cardinality: { max: 1 } }],
  files: [{ from: "files/compose.yml", to: "compose.yml", target: "root", ownership: "managed" }],
  env: [
    {
      key: "DATABASE_URL",
      scope: "root",
      example: "postgresql://postgres:postgres@localhost:5432/app",
    },
  ],
  ops: [
    {
      op: "mergeJson",
      target: "root",
      file: "package.json",
      value: {
        scripts: {
          "db:up": "docker compose up -d --wait postgres",
          "db:down": "docker compose stop postgres",
        },
      },
    },
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## postgres-compose\n\n- `bun run db:up` starts Postgres 17 and waits until healthy; `bun run db:down` stops it, keeping data.\n- Upgrading a Debian-image data volume: the Alpine image cannot use its collation data, so `CREATE DATABASE` and migrations fail.\n- Before updating, run `docker compose exec postgres pg_dumpall -U postgres > dump.sql`.\n- After updating, run `docker compose down -v` (deletes the volume), `bun run db:up`, then `docker compose exec -T postgres psql -U postgres < dump.sql`.\n",
    },
  ],
});

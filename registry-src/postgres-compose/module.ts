import { defineModule } from "@aokit/module";

export default defineModule({
  name: "postgres-compose",
  version: "1.1.0",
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
        "\n## postgres-compose\n\nDocker Compose runs a local Postgres 17 for development.\n\nCommands:\n\n- `bun run db:up`: start Postgres and wait for its healthcheck.\n- `bun run db:down`: stop Postgres and keep its data.\n\nUpgrading: a data volume created by the earlier Debian image has collation data the Alpine image cannot use, and `CREATE DATABASE` and migrations fail. Before updating, dump the data with `docker compose exec postgres pg_dumpall -U postgres > dump.sql`. After updating, run `docker compose down -v` (this deletes the volume), `bun run db:up`, then restore with `docker compose exec -T postgres psql -U postgres < dump.sql`.\n\nKey files:\n\n- `compose.yml`: the `postgres` service, pinned by digest and reachable only from this machine, and its data volume.\n- `.env`: `DATABASE_URL` points at this database.\n",
    },
  ],
});

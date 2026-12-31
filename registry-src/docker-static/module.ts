import { defineModule } from "@aokit/module";

export default defineModule({
  name: "docker-static",
  version: "1.0.3",
  description: "Dockerfile that serves a static build from a minimal web server container.",
  provides: [
    { capability: "deploy", cardinality: "many" },
    { capability: "container", cardinality: { max: 1 } },
  ],
  requires: ["web:static"],
  files: [
    { from: "files/Dockerfile", to: "Dockerfile", target: "root", ownership: "managed" },
    { from: "files/dockerignore", to: ".dockerignore", target: "root", ownership: "managed" },
    {
      from: "files/nginx.spa.conf",
      to: "nginx.conf",
      target: "root",
      ownership: "managed",
      when: "web:spa",
    },
    {
      from: "files/nginx.static.conf",
      to: "nginx.conf",
      target: "root",
      ownership: "managed",
      unless: "web:spa",
    },
    {
      from: "files/docker-entrypoint.sh",
      to: "docker-entrypoint.sh",
      target: "root",
      ownership: "managed",
    },
  ],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## docker-static\n\n- The image builds with Bun and serves only `dist/` through nginx on port 8080.\n- `nginx.conf` sets a `'self'` Content-Security-Policy: allow a new external origin in every block that declares it.\n",
    },
  ],
});

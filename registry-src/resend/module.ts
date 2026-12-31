import { defineModule } from "@aokit/module";

export default defineModule({
  name: "resend",
  version: "2.0.1",
  description: "Send transactional emails with Resend.",
  provides: [{ capability: "email:send", cardinality: { max: 1 } }],
  files: [
    {
      from: "files/send-email-core.ts",
      to: "send-email-core.ts",
      target: "emails",
      ownership: "managed",
    },
    { from: "files/send-email.ts", to: "send-email.ts", target: "emails", ownership: "managed" },
  ],
  deps: {
    dependencies: {
      resend: { range: "catalog" },
      "server-only": { range: "catalog" },
    },
    devDependencies: {
      "@types/node": { range: "catalog" },
    },
  },
  env: [
    {
      key: "EMAIL_TRANSPORT",
      scope: "root",
      schema: 'z.enum(["resend", "noop", "capture"]).default("resend")',
      example: "capture",
    },
    { key: "EMAIL_CAPTURE_PATH", scope: "root", schema: "z.string().optional()", example: "" },
    { key: "RESEND_API_KEY", scope: "root", schema: "z.string().optional()", example: "" },
  ],
  ops: [
    {
      op: "appendRegion",
      target: "root",
      file: ".gitignore",
      region: "resend",
      content: ".emails.jsonl\n",
    },
    {
      op: "appendRegion",
      target: "root",
      file: "AGENTS.md",
      region: "agents",
      content:
        "\n## resend\n\n- Send with `sendEmail({ from, to, subject, html, text })`: app code imports `send-email.ts` (server only), scripts and tests `send-email-core.ts`.\n- `EMAIL_TRANSPORT`: `capture` (set in `.env`) appends to `EMAIL_CAPTURE_PATH` (default `.emails.jsonl`), `noop` discards, unset sends.\n- Production: set `EMAIL_TRANSPORT=resend` and `RESEND_API_KEY`. The standalone server needs an absolute capture path.\n- Upgrading from 1.x: `createResendClient` and `client.ts` are gone; call `sendEmail(message)`, which reads the key.\n",
    },
  ],
});

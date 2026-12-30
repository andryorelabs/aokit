import { defineModule } from "@aokit/module";

export default defineModule({
  name: "resend",
  version: "2.0.0",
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
        "\n## resend\n\nResend sends transactional email from the emails Target.\n\nKey files, in the emails directory:\n\n- `send-email.ts`: `sendEmail({ from, to, subject, html, text })` returns the email id. Server only; import it from app code.\n- `send-email-core.ts`: the same function without the `server-only` marker, for scripts and tests.\n\n`EMAIL_TRANSPORT` chooses what sending does:\n\n- `capture`, set in `.env`: append the email as one JSON line to `EMAIL_CAPTURE_PATH` (default `.emails.jsonl`, ignored by Git). Nothing is delivered.\n- `noop`: discard the email.\n- `resend`, the default when unset: deliver it with `RESEND_API_KEY`.\n\nIn production set `EMAIL_TRANSPORT=resend` and `RESEND_API_KEY`; aokit never generates secrets. The standalone server changes its working directory, so give `EMAIL_CAPTURE_PATH` as an absolute path when capturing there.\n\nUpgrading from 1.x: an update deletes an unmodified `client.ts`, and `createResendClient` is gone. Import `sendEmail` from `send-email.ts` and call `sendEmail(message)`, with `{ from, to, subject, html, text? }`; it returns the id and reads `RESEND_API_KEY` itself, so pass no client.\n",
    },
  ],
});

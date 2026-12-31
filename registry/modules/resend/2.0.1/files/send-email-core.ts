import { appendFile } from "node:fs/promises";

import { Resend } from "resend";

/**
 * One email to send.
 */
export interface EmailMessage {
  from: string;
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
}

let client: Resend | undefined;

function setting(name: string): string | undefined {
  const value = process.env[name];
  return value === "" ? undefined : value;
}

function resendClient(): Resend {
  const apiKey = setting("RESEND_API_KEY");
  if (apiKey === undefined) {
    throw new Error("RESEND_API_KEY is empty; set it or choose another EMAIL_TRANSPORT");
  }
  client ??= new Resend(apiKey);
  return client;
}

async function sendWithResend(message: EmailMessage): Promise<string> {
  const { data, error } = await resendClient().emails.send(message);
  if (error !== null) {
    throw new Error(`Resend failed to send the email: ${error.message}`);
  }
  return data.id;
}

async function capture(message: EmailMessage): Promise<string> {
  const id = crypto.randomUUID();
  const path = setting("EMAIL_CAPTURE_PATH") ?? ".emails.jsonl";
  await appendFile(path, `${JSON.stringify({ id, ...message })}\n`, "utf8");
  return id;
}

/**
 * Sends an email through the `EMAIL_TRANSPORT` transport and returns its id. `resend`, the
 * default, delivers it; `capture` appends it to `EMAIL_CAPTURE_PATH` as one JSON line; `noop`
 * discards it.
 */
export async function sendEmail(message: EmailMessage): Promise<string> {
  const transport = setting("EMAIL_TRANSPORT") ?? "resend";
  switch (transport) {
    case "resend": {
      return sendWithResend(message);
    }
    case "capture": {
      return capture(message);
    }
    case "noop": {
      return crypto.randomUUID();
    }
    default: {
      throw new Error(`EMAIL_TRANSPORT must be resend, noop or capture, not "${transport}"`);
    }
  }
}

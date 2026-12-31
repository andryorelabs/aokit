import type { CallToolResult } from "@modelcontextprotocol/server";

import { failureEnvelope, stringifySorted, type Envelope } from "../cli/envelope.ts";

/**
 * Maps a command envelope to a tool result: the envelope is the structured content and its JSON
 * the text content, and a failed envelope is a tool error, never a protocol error.
 */
export function toToolResult(envelope: Envelope): CallToolResult {
  return {
    content: [{ type: "text", text: stringifySorted(envelope) }],
    structuredContent: { ...envelope },
    isError: !envelope.ok,
  };
}

/**
 * Rewrites the CLI-worded trust failure with a `fix` an agent can act on, which depends on whether
 * the tool has a `trust` field. Any other envelope is returned as it is.
 */
export function withTrustFix(envelope: Envelope, fix: string): Envelope {
  const error = envelope.error;
  if (error?.code !== "REGISTRY_UNTRUSTED") return envelope;
  return failureEnvelope(
    {
      code: error.code,
      message: error.message.replace(/ Rerun with `[^`]*` to trust it\.$/, ""),
      fix,
    },
    envelope.data,
  );
}

import type { z } from "zod";

import { runCommand, type AnyCommand, type CommandContext } from "../../cli/command.ts";
import { checkCommand } from "../../cli/commands/check.ts";
import { diffCommand } from "../../cli/commands/diff.ts";
import { createDoctorCommand } from "../../cli/commands/doctor.ts";
import type { Envelope } from "../../cli/envelope.ts";
import { resolveProjectDirectory } from "../directory.ts";
import { fromExplicitInput, toExplicitInput } from "../explicit-input.ts";
import type { PlanSession } from "../plan-id.ts";
import { withTrustFix } from "../result.ts";
import type { McpToolDefinition } from "./index.ts";

const ownerTrustFix =
  "this tool has no `trust` field: ask the owner to trust the Registry, by adding the name and source shown in `message` to `trustedRegistries` in the aokit user config, or with the CLI";

/** A tool over a command that writes nothing in the Project, so it needs no `planId`. */
function readOnlyTool(command: AnyCommand & { input: z.ZodObject }, description: string) {
  const input = toExplicitInput(command.input);
  return {
    name: command.name,
    description,
    input,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    async run(_session: PlanSession, value: unknown, context: CommandContext): Promise<Envelope> {
      const explicit = input.parse(value);
      const resolved = await resolveProjectDirectory(explicit);
      if (!resolved.ok) return resolved.envelope;
      const envelope = await runCommand(command, context, {
        ...fromExplicitInput(explicit),
        directory: resolved.directory,
      });
      return withTrustFix(envelope, ownerTrustFix);
    },
  } satisfies McpToolDefinition;
}

export const doctorTool = readOnlyTool(
  createDoctorCommand({ keepStashes: true }),
  "Report the health of a Project: Drift states, integrity, Resolver, dependencies and leftover stashes. Changes no file. `directory` must be absolute.",
);

export const checkTool = readOnlyTool(
  checkCommand,
  "Report whether a newer Release or Module version is available for a Project (`UPDATE_AVAILABLE`). Changes no file in the Project. `directory` must be absolute.",
);

export const diffTool = readOnlyTool(
  diffCommand,
  "Show how managed files differ from their Render (`to` null), or what the Release named in `to` would change. Changes no file in the Project. `directory` must be absolute.",
);

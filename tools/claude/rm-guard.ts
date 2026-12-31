import {
  decideRemoval,
  type RemovalRoots,
} from "../../registry-src/agent-setup/files/scripts/delete-guard.ts";

export {
  approvalOutput,
  readCommand,
  readWorkingDirectory,
} from "../../registry-src/agent-setup/files/scripts/delete-guard.ts";

/**
 * Whether the delete guard that the `agent-setup` Module ships approves a command. Anything else
 * falls back to the normal permission prompt.
 */
export function isApprovedRm(command: string, roots: RemovalRoots): boolean {
  return decideRemoval(command, roots) === "allow";
}

/** One ref of a push, as git describes it on the hook's standard input. */
export interface PushRef {
  readonly localSha: string;
  readonly remoteRef: string;
}

/** A branch name shape that may be pushed. */
export interface BranchPattern {
  readonly label: string;
  readonly expression: RegExp;
}

/** What a push is checked against. */
export interface PushRules {
  readonly protectedBranches: readonly string[];
  readonly branchPatterns: readonly BranchPattern[];
}

/** Outcome of checking a push. */
export type PushVerdict = { readonly ok: true } | { readonly ok: false; readonly reason: string };

const branchPrefix = "refs/heads/";
const zeroSha = /^0+$/u;

const branchPatterns: readonly BranchPattern[] = [
  {
    label: "<type>/<kebab-slug>",
    expression:
      /^(?:feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)\/[a-z0-9]+(?:-[a-z0-9]+)*$/u,
  },
  { label: "<key>-<n>-<slug>", expression: /^[a-z]+-\d+(?:-[a-z0-9]+)+$/u },
  { label: "worktree-<slug>", expression: /^worktree-[a-z0-9]+(?:-[a-z0-9]+)*$/u },
  { label: "spec/<id>[-w<n>]", expression: /^spec\/[A-Za-z]+-\d+(?:-w\d+)?$/u },
  { label: "renovate/*", expression: /^renovate\/.+$/u },
];

/** The rules of a Project: the trunk and `main` take no direct pushes. */
export function pushRules(trunk: string): PushRules {
  return { protectedBranches: [...new Set([trunk, "main"])], branchPatterns };
}

/** Reads the `<local ref> <local sha> <remote ref> <remote sha>` lines of a push. */
export function parseRefs(input: string): PushRef[] {
  return input.split("\n").flatMap((line) => {
    const [, localSha, remoteRef] = line.trim().split(/\s+/u);
    return localSha === undefined || remoteRef === undefined ? [] : [{ localSha, remoteRef }];
  });
}

/** Tags and deletions push no commits to a branch, so no rule or check applies to them. */
function updatesBranch({ localSha, remoteRef }: PushRef): boolean {
  return remoteRef.startsWith(branchPrefix) && !zeroSha.test(localSha);
}

/** Refuses the first ref that updates a protected or badly named branch. */
export function checkPush(refs: readonly PushRef[], rules: PushRules): PushVerdict {
  for (const ref of refs.filter((candidate) => updatesBranch(candidate))) {
    const branch = ref.remoteRef.slice(branchPrefix.length);
    if (rules.protectedBranches.includes(branch)) {
      return {
        ok: false,
        reason: `pushing to ${branch} is not allowed; push a feature branch and open a pull request`,
      };
    }
    if (!rules.branchPatterns.some(({ expression }) => expression.test(branch))) {
      const accepted = rules.branchPatterns.map(({ label }) => label).join(", ");
      return { ok: false, reason: `branch "${branch}" must match one of: ${accepted}` };
    }
  }
  return { ok: true };
}

const checks = ["typecheck", "format:check"];

async function packageScripts(directory: string): Promise<readonly string[]> {
  const manifest: unknown = await Bun.file(`${directory}/package.json`).json();
  if (typeof manifest !== "object" || manifest === null || !("scripts" in manifest)) return [];
  const { scripts } = manifest;
  return typeof scripts === "object" && scripts !== null ? Object.keys(scripts) : [];
}

/** A process ended by a signal has no exit code; that is a failure. */
function exitStatus(code: number | null): number {
  return code ?? 1;
}

/** Runs each check the Project has and returns the first failing exit code, or 0. */
async function runChecks(directory: string): Promise<number> {
  const available = await packageScripts(directory);
  for (const check of checks.filter((name) => available.includes(name))) {
    const { exitCode } = Bun.spawnSync(["bun", "run", check], {
      cwd: directory,
      stdout: "inherit",
      stderr: "inherit",
    });
    if (exitCode !== 0) return exitStatus(exitCode);
  }
  return 0;
}

/** Where {@link prePush} runs the checks and reports a refusal. */
export interface PrePushOptions {
  readonly directory?: string;
  readonly writeError?: (message: string) => void;
}

/** Checks the pushed refs, then the Project; returns the hook exit code. */
export async function prePush(
  trunk: string | undefined,
  input: string,
  {
    directory = ".",
    writeError = (message) => {
      process.stderr.write(message);
    },
  }: PrePushOptions = {},
): Promise<number> {
  if (trunk === undefined) {
    writeError("usage: bun scripts/pre-push.ts <trunk>\n");
    return 1;
  }
  const refs = parseRefs(input);
  const verdict = checkPush(refs, pushRules(trunk));
  if (!verdict.ok) {
    writeError(`pre-push: ${verdict.reason}\n`);
    return 1;
  }
  return refs.some((ref) => updatesBranch(ref)) ? runChecks(directory) : 0;
}

if (import.meta.main) process.exitCode = await prePush(process.argv[2], await Bun.stdin.text());

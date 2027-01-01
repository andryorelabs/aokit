import { spawn } from "node:child_process";

/** Extra environment and limits of one process. */
export interface ProcessOptions {
  readonly env?: Readonly<Record<string, string>>;
  /** How long {@link runCommand} waits before it stops the process. */
  readonly timeoutMs?: number;
  /** How long a process has to leave after `SIGTERM` before it gets `SIGKILL`. */
  readonly graceMs?: number;
  /** Lets {@link runCommand} start the process after {@link interruptProcesses}. */
  readonly cleanup?: boolean;
}

/** A started process and everything it started. */
export interface RunningProcess {
  readonly exited: Promise<number>;
  /** Everything written so far: stdout, then stderr. */
  output(): string;
  /** Stops the whole process group and resolves when it is gone. */
  stop(): Promise<void>;
}

const defaultTimeoutMs = 10 * 60_000;
const defaultGraceMs = 5000;
const pollMs = 20;
const timeoutExitCode = 124;
const interruptedExitCode = 130;

const running = new Set<() => Promise<void>>();
let interrupted = false;

/**
 * Signals the group led by `pid` and reports whether it still existed. macOS answers `EPERM`, not
 * `ESRCH`, for a group that only holds processes which have exited and are not reaped yet.
 */
function signalGroup(pid: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-pid, signal);
    return true;
  } catch (error) {
    const code = error instanceof Error && "code" in error ? error.code : undefined;
    if (code === "ESRCH" || code === "EPERM") return false;
    throw error;
  }
}

async function stopGroup(pid: number, graceMs: number): Promise<void> {
  const deadline = Date.now() + graceMs;
  let alive = signalGroup(pid, "SIGTERM");
  while (alive && Date.now() < deadline) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- waits for the group to leave
    await Bun.sleep(pollMs);
    alive = signalGroup(pid, 0);
  }
  if (alive) signalGroup(pid, "SIGKILL");
}

/** Starts `command` in `cwd` as the leader of its own process group. */
export function startProcess(
  command: readonly string[],
  cwd: string,
  options: ProcessOptions = {},
): RunningProcess {
  const [file = "", ...args] = command;
  const child = spawn(file, args, {
    cwd,
    env: { ...process.env, ...options.env },
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });
  const stop = async (): Promise<void> => {
    if (child.pid !== undefined) await stopGroup(child.pid, options.graceMs ?? defaultGraceMs);
    running.delete(stop);
  };
  running.add(stop);
  const closed = new Promise<void>((resolve) => {
    child.once("close", () => {
      resolve();
    });
    child.once("error", () => {
      resolve();
    });
  });
  const exited = new Promise<number>((resolve) => {
    child.once("error", (error) => {
      stderr += error.message;
      resolve(127);
    });
    child.once("exit", (code) => {
      resolve(code ?? 1);
    });
  }).then(async (code) => {
    await stop();
    await closed;
    return code;
  });
  return { exited, output: () => `${stdout}${stderr}`, stop };
}

/**
 * Runs `command` to its end, or stops it after `timeoutMs` with exit code 124. Nothing it started
 * survives it.
 */
export async function runCommand(
  command: readonly string[],
  cwd: string,
  options: ProcessOptions = {},
): Promise<{ readonly exitCode: number; readonly output: string }> {
  if (interrupted && options.cleanup !== true) {
    return { exitCode: interruptedExitCode, output: "interrupted" };
  }
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
  const child = startProcess(command, cwd, options);
  const timeout = new AbortController();
  const timer = setTimeout(() => {
    timeout.abort();
    void child.stop();
  }, timeoutMs);
  const code = await child.exited;
  clearTimeout(timer);
  if (!timeout.signal.aborted) return { exitCode: code, output: child.output() };
  return {
    exitCode: timeoutExitCode,
    output: `${child.output()}\ntimed out after ${timeoutMs} ms`,
  };
}

/** Stops every process still running. */
export async function stopAllProcesses(): Promise<void> {
  await Promise.all([...running].map((stop) => stop()));
}

/**
 * Stops every process still running and makes {@link runCommand} refuse all but cleanup commands, so
 * the interrupted step can still remove what it created.
 */
export async function interruptProcesses(): Promise<void> {
  interrupted = true;
  await stopAllProcesses();
}

/** Lets {@link runCommand} start processes again, for a test that interrupted them. */
export function resetInterruption(): void {
  interrupted = false;
}

/** Whether {@link interruptProcesses} was called. */
export function wasInterrupted(): boolean {
  return interrupted;
}

import type { Instrumentation } from "next";

/**
 * A check that runs before the app serves requests. It throws, naming variables and never their
 * values, when the app must refuse to serve.
 */
export type StartupCheck = () => void | Promise<void>;

/**
 * Receives every uncaught request error except client aborts.
 */
export type RequestErrorHandler = Instrumentation.onRequestError;

/**
 * Handlers that each receive every request error.
 */
export const requestErrorHandlers: RequestErrorHandler[] = [];

/**
 * Checks that run at startup, in order.
 */
export const startupChecks: StartupCheck[] = [];

/**
 * Runs every check, one at a time, and throws the failures together.
 */
export async function runStartupChecks(checks: readonly StartupCheck[]): Promise<void> {
  const failures = await checks.reduce<Promise<unknown[]>>(async (previous, check) => {
    const collected = await previous;
    try {
      await check();
    } catch (error) {
      collected.push(error);
    }
    return collected;
  }, Promise.resolve([]));
  if (failures.length === 0) return;
  const messages = failures.map((failure) =>
    failure instanceof Error ? failure.message : String(failure),
  );
  throw new AggregateError(failures, `Startup checks failed:\n${messages.join("\n")}`);
}

/**
 * Next's startup hook. A rejection makes the app refuse to serve.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  await runStartupChecks(startupChecks);
}

/**
 * True when the error only means the client went away while the response was streaming.
 */
function isClientAbort(error: unknown) {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error && error.code === "ERR_STREAM_PREMATURE_CLOSE") return true;
  return (
    "message" in error &&
    typeof error.message === "string" &&
    error.message.includes("The destination stream closed early.")
  );
}

/**
 * Next's request error hook. A failing handler is logged and does not stop the others.
 */
export const onRequestError: Instrumentation.onRequestError = async (
  requestError,
  request,
  context,
) => {
  if (isClientAbort(requestError)) return;
  const results = await Promise.allSettled(
    requestErrorHandlers.map(async (handler) => {
      await handler(requestError, request, context);
    }),
  );
  for (const result of results) {
    if (result.status === "rejected") {
      console.error("Request error handler failed:", result.reason);
    }
  }
};

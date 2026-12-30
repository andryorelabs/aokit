/// <reference types="bun" />
/**
 * Deploys the app on Coolify and waits until the deployment ends: exits 0 when it finishes and 1
 * otherwise. Run it with `bun run deploy:coolify`.
 */

const timeoutMs = 20 * 60_000;
const pollIntervalMs = 10_000;
const requestTimeoutMs = 30_000;

/** The statuses a deployment never leaves, other than `finished`. */
const failedStatuses = new Set(["failed", "cancelled", "cancelled-by-user", "skipped"]);

interface CoolifyApi {
  /** Base URL with its version, such as `https://coolify.example.com/api/v1`. */
  apiBaseUrl: string;
  apiToken: string;
}

/** Coolify answered with a non-2xx status, so asking again would not help. */
class CoolifyHttpError extends Error {
  override readonly name = "CoolifyHttpError";
}

/** The message of `error` with every copy of the token hidden. */
function safeMessage(error: unknown, apiToken: string): string {
  const message = error instanceof Error ? error.message : String(error);
  return apiToken === "" ? message : message.replaceAll(apiToken, "***");
}

/** Reads `key` of a JSON value; `undefined` when the value is not an object or has no such key. */
function readKey(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}

/** Sends one authenticated request and returns its JSON body. */
async function request(
  api: CoolifyApi,
  method: "GET" | "POST",
  path: string,
  timeout = requestTimeoutMs,
): Promise<unknown> {
  const response = await fetch(`${api.apiBaseUrl.replace(/\/+$/, "")}${path}`, {
    method,
    headers: { Accept: "application/json", Authorization: `Bearer ${api.apiToken}` },
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) {
    const body = safeMessage(await response.text().catch(() => ""), api.apiToken).slice(0, 500);
    throw new CoolifyHttpError(`${method} ${path} answered ${response.status}: ${body}`);
  }
  return response.json();
}

/** Rejects unless Coolify reports that auto-deploy is off for the app. */
export async function assertAutoDeployDisabled(options: {
  apiBaseUrl: string;
  apiToken: string;
  appUuid: string;
}): Promise<void> {
  const { appUuid } = options;
  const app = await request(options, "GET", `/applications/${encodeURIComponent(appUuid)}`);
  const autoDeploy = readKey(readKey(app, "settings"), "is_auto_deploy_enabled");
  if (typeof autoDeploy !== "boolean") {
    throw new TypeError(
      `cannot read whether auto-deploy is on for app ${appUuid}, so nothing was deployed`,
    );
  }
  if (autoDeploy) {
    throw new Error(
      `auto-deploy is on for app ${appUuid}, so Coolify already deploys every push; turn it off in Coolify first`,
    );
  }
}

/** Starts a deployment of the app and returns its UUID. It never retries, so it cannot deploy twice. */
export async function triggerDeployment(options: {
  apiBaseUrl: string;
  apiToken: string;
  appUuid: string;
}): Promise<string> {
  const { appUuid } = options;
  const answer = await request(options, "POST", `/deploy?uuid=${encodeURIComponent(appUuid)}`);
  const deploymentUuid = readKey(readKey(readKey(answer, "deployments"), "0"), "deployment_uuid");
  if (typeof deploymentUuid !== "string" || deploymentUuid === "") {
    throw new Error(`Coolify returned no deployment UUID for app ${appUuid}`);
  }
  return deploymentUuid;
}

/**
 * Resolves when the deployment finishes. Rejects at once when it fails or Coolify answers with an
 * HTTP error; any other request error is retried until `timeoutMs` has passed.
 */
export async function waitForDeployment(options: {
  apiBaseUrl: string;
  apiToken: string;
  deploymentUuid: string;
  timeoutMs: number;
  pollIntervalMs: number;
}): Promise<void> {
  const { apiToken, deploymentUuid } = options;
  const deadline = Date.now() + options.timeoutMs;
  let lastStatus = "unknown";
  for (let left = options.timeoutMs; left > 0; left = deadline - Date.now()) {
    try {
      const path = `/deployments/${encodeURIComponent(deploymentUuid)}`;
      // oxlint-disable-next-line eslint/no-await-in-loop -- each poll follows the previous one
      const deployment = await request(options, "GET", path, Math.min(left, requestTimeoutMs));
      const status = readKey(deployment, "status");
      if (typeof status === "string") lastStatus = status;
    } catch (error) {
      if (error instanceof CoolifyHttpError) {
        throw new Error(`cannot follow deployment ${deploymentUuid}: ${error.message}`, {
          cause: error,
        });
      }
      console.warn(
        `coolify: retrying deployment ${deploymentUuid} after: ${safeMessage(error, apiToken)}`,
      );
    }
    if (lastStatus === "finished") return;
    if (failedStatuses.has(lastStatus)) {
      throw new Error(`deployment ${deploymentUuid} ended as ${lastStatus}`);
    }
    // oxlint-disable-next-line eslint/no-await-in-loop -- each poll follows the previous one
    await Bun.sleep(Math.max(0, Math.min(options.pollIntervalMs, deadline - Date.now())));
  }
  throw new Error(
    `deployment ${deploymentUuid} did not finish in ${options.timeoutMs} ms; its last status was ${lastStatus}`,
  );
}

type Environment = Readonly<Record<string, string | undefined>>;

/** Reads a required variable of `env`. */
function requiredVariable(env: Environment, name: string): string {
  const value = env[name]?.trim() ?? "";
  if (value === "") throw new Error(`${name} is empty; set it in .env`);
  return value;
}

/** Deploys the app that `env` names, waits for the deployment and returns the exit code. */
export async function deployAndWait(env: Environment): Promise<number> {
  try {
    const apiToken = requiredVariable(env, "COOLIFY_API_TOKEN");
    if (!/^[\u0021-\u007E]+$/.test(apiToken)) {
      throw new Error("COOLIFY_API_TOKEN has characters that a token cannot have");
    }
    const appUuid = requiredVariable(env, "COOLIFY_APP_UUID");
    const apiBaseUrl = requiredVariable(env, "COOLIFY_API_BASE_URL");
    await assertAutoDeployDisabled({ apiBaseUrl, apiToken, appUuid });
    const deploymentUuid = await triggerDeployment({ apiBaseUrl, apiToken, appUuid });
    console.log(`coolify: waiting for deployment ${deploymentUuid}`);
    await waitForDeployment({ apiBaseUrl, apiToken, deploymentUuid, timeoutMs, pollIntervalMs });
    console.log(`coolify: deployment ${deploymentUuid} finished`);
    return 0;
  } catch (error) {
    console.error(`coolify: ${safeMessage(error, env.COOLIFY_API_TOKEN?.trim() ?? "")}`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await deployAndWait(process.env);

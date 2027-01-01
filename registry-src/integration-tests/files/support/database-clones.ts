const generatedPrefix = "aokit_test_";
const clonePrefix = `${generatedPrefix}run_`;
const templatePrefix = `${generatedPrefix}template_`;
const generatedName = /^aokit_test_(?:run|template)_[a-z0-9_]+$/;
const maxNameLength = 63;
const loopbackHost = /^(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])$/i;
const hostParameter = /^(?:host|hostaddr|hostname|path|service)$/i;

/** The admin operations on a Postgres server. Locks belong to this session and end with it. */
export interface DatabaseAdmin {
  /** Waits for the advisory lock called `name`. */
  lock(name: string): Promise<void>;
  /** Takes the advisory lock called `name`, or returns false when another session holds it. */
  tryLock(name: string): Promise<boolean>;
  unlock(name: string): Promise<void>;
  /** Names of the databases that start with `prefix`. */
  list(prefix: string): Promise<string[]>;
  /** Creates an empty database, or a copy of `template`. */
  create(name: string, template?: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  /** Drops a generated database if it exists, closing its connections. */
  drop(name: string): Promise<void>;
}

/** What identifies the template database: the Project and the content of its migrations. */
export interface TemplateSource {
  readonly project: string;
  readonly migrations: string;
  /** Applies the migrations to the empty database called `name`. */
  migrate(name: string): Promise<void>;
}

/**
 * Throws unless `name` is a database that these helpers generated, so nothing else can be dropped.
 */
export function assertDroppable(name: string): void {
  if (!generatedName.test(name) || name.length > maxNameLength) {
    throw new Error(
      `Refusing to drop "${name}": it is not a generated "${generatedPrefix}" database.`,
    );
  }
}

/**
 * The name of the database of one worker in one run.
 */
export function testDatabaseName(runId: string, worker: number | string): string {
  const name = `${clonePrefix}${runId}_${worker}`;
  if (!generatedName.test(name) || name.length > maxNameLength) {
    throw new Error(`"${name}" is not a valid test database name.`);
  }
  return name;
}

/**
 * Reads `INTEGRATION_ADMIN_URL`. A server that is not on this machine is refused unless
 * `INTEGRATION_ALLOW_REMOTE` is `true`. No error repeats the value, which holds a password.
 */
export function readAdminUrl(env: Readonly<Record<string, string | undefined>>): URL {
  const value = env.INTEGRATION_ADMIN_URL ?? "";
  if (value === "") {
    throw new Error("INTEGRATION_ADMIN_URL is not set. Add it to `.env`.");
  }
  if (!/^postgres(?:ql)?:\/\//.test(value) || !URL.canParse(value)) {
    throw new Error("INTEGRATION_ADMIN_URL is not a valid postgresql:// URL.");
  }
  const url = new URL(value);
  const isLocal =
    loopbackHost.test(url.hostname) &&
    ![...url.searchParams.keys()].some((key) => hostParameter.test(key));
  if (!isLocal && env.INTEGRATION_ALLOW_REMOTE !== "true") {
    throw new Error(
      "INTEGRATION_ADMIN_URL is not a local server. Set INTEGRATION_ALLOW_REMOTE=true to create and drop databases on it.",
    );
  }
  return url;
}

/**
 * The URL of another database on the same server.
 */
export function urlOfDatabase(adminUrl: URL, name: string): string {
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  return url.href;
}

/**
 * Replaces the password of `url` in `text`, as written in the URL and decoded.
 */
export function redactPassword(text: string, url: URL): string {
  const decoded = new URLSearchParams(`password=${url.password.replaceAll("+", "%2B")}`);
  return [url.password, ...decoded.getAll("password"), ...url.searchParams.getAll("password")]
    .filter((password) => password !== "")
    .reduce((redacted, password) => redacted.replaceAll(password, "***"), text);
}

async function dropAbandonedClones(admin: DatabaseAdmin): Promise<void> {
  for (const name of await admin.list(clonePrefix)) {
    // oxlint-disable-next-line no-await-in-loop -- one session runs one statement at a time
    if (await admin.tryLock(name)) {
      // oxlint-disable-next-line no-await-in-loop -- one session runs one statement at a time
      await admin.drop(name);
      // oxlint-disable-next-line no-await-in-loop -- one session runs one statement at a time
      await admin.unlock(name);
    }
  }
}

async function ensureTemplate(
  admin: DatabaseAdmin,
  source: TemplateSource,
  projectPrefix: string,
): Promise<string> {
  const template = `${projectPrefix}${source.migrations}`;
  const existing = await admin.list(projectPrefix);
  for (const name of existing.filter((candidate) => candidate !== template)) {
    // oxlint-disable-next-line no-await-in-loop -- one session runs one statement at a time
    await admin.drop(name);
  }
  if (!existing.includes(template)) {
    const unfinished = `${template}_building`;
    await admin.create(unfinished);
    await source.migrate(unfinished);
    await admin.rename(unfinished, template);
  }
  return template;
}

/**
 * Creates the database `name` as a copy of the migrated template and drops it when `run` settles.
 *
 * The session holds a lock on `name` for as long as the copy is in use. A killed process loses its
 * session, so the next run finds the lock free and drops what was left behind. The lock on the
 * templates of the Project lets one process build while the others wait, and a template gets its
 * final name only once its migrations are applied.
 */
export async function withClone<Result>(
  admin: DatabaseAdmin,
  source: TemplateSource,
  name: string,
  run: () => Promise<Result>,
): Promise<Result> {
  const projectPrefix = `${templatePrefix}${source.project}_`;
  await admin.lock(name);
  await using cleanup = new AsyncDisposableStack();
  cleanup.defer(() => admin.drop(name));

  await admin.lock(projectPrefix);
  await dropAbandonedClones(admin);
  await admin.create(name, await ensureTemplate(admin, source, projectPrefix));
  await admin.unlock(projectPrefix);

  return await run();
}

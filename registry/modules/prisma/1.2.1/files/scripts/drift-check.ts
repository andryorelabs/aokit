/** The side effects of {@link checkDrift}. */
export interface DriftTools {
  hasMigrations(): boolean;
  /**
   * Runs `prisma migrate diff` from a source to the schema and returns its exit code: 0 when they
   * match, 2 when they differ. Prisma replays migrations in the shadow database.
   */
  diff(from: readonly string[], shadowDatabaseUrl?: string): number;
  /** Creates an empty database, passes its URL to `run` and drops it afterwards. */
  withTemporaryDatabase(run: (databaseUrl: string) => number): Promise<number>;
  report(message: string): void;
}

const differentExitCode = 2;
const fromMigrations = ["--from-migrations", "prisma/migrations"];

async function compare(tools: DriftTools, shadowDatabaseUrl: string): Promise<number> {
  if (!tools.hasMigrations()) return tools.diff(["--from-empty"]);
  if (shadowDatabaseUrl !== "") return tools.diff(fromMigrations, shadowDatabaseUrl);
  return tools.withTemporaryDatabase((databaseUrl) => tools.diff(fromMigrations, databaseUrl));
}

/**
 * Compares the committed migrations with the schema and returns the exit code of the process.
 * Without a `shadowDatabaseUrl`, which Prisma empties, it uses a temporary database.
 */
export async function checkDrift(tools: DriftTools, shadowDatabaseUrl = ""): Promise<number> {
  const exitCode = await compare(tools, shadowDatabaseUrl);
  if (exitCode !== differentExitCode) return exitCode;
  tools.report(
    "The Prisma schema and the migrations differ. Run `bun run db:migrate` and commit the new migration.",
  );
  return 1;
}

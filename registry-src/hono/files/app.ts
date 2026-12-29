import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import type { BlankEnv, MergeSchemaPath } from "hono/types";
import type { UnionToIntersection } from "hono/utils/types";

export const middleware: MiddlewareHandler[] = [];

export const routes = {} satisfies Record<string, Hono>;

type Routes = typeof routes;

type Mounted<Route, Path extends string> =
  Route extends Hono<infer _Env, infer Schema, infer _Base> ? MergeSchemaPath<Schema, Path> : never;

const server = new Hono();

for (const handler of middleware) {
  server.use(handler);
}

const mounts: Record<string, Hono> = routes;

for (const [path, route] of Object.entries(mounts)) {
  server.route(path, route);
}

const app = server.get("/health", (context) => context.json({ status: "ok" }));

type Schemas = {
  [Path in Extract<keyof Routes, string>]: Mounted<Routes[Path], Path>;
} & { base: Mounted<typeof app, "/"> };

export type AppType = Hono<BlankEnv, UnionToIntersection<Schemas[keyof Schemas]>>;

export default app;

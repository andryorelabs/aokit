---
name: better-auth
description: Work on authentication with Better Auth. Use when adding sign-in, sessions, providers, plugins, protected routes or changing the auth models.
---

# Better Auth

Better Auth runs inside the Next App Router web Target and stores users in Postgres through Prisma.

## Where things live

- `src/server/auth-core.ts`: the server instance (`auth`), without an import condition, so jobs, scripts and the `auth` CLI can load it. Add plugins and social providers here.
- `src/server/auth.ts`: `auth`, `getSession()` and the `Session` type for Next server code. It imports `server-only`.
- `src/server/auth-gate.ts`: `authGateStep`, a step of the proxy chain in `src/proxy.ts`, with `protectedPrefixes` and `signInPath` (`/sign-in`).
- `src/lib/auth-client.ts`: the browser client (`authClient`) for `signIn`, `signUp`, `signOut` and `useSession`.
- `src/app/api/auth/[...all]/route.ts`: the route handler that serves every `/api/auth/*` request. The proxy chain skips these paths.
- `prisma/schema.prisma` (db Target): the `User`, `Session`, `Account` and `Verification` models live inside the `better-auth:schema` Region. `aokit update` never changes this file, so its models are yours to edit.

## Environment

- `BETTER_AUTH_SECRET`: a random string of at least 32 characters. Generate it yourself, for example `openssl rand -base64 32`; aokit never generates secrets.
- `BETTER_AUTH_URL`: the public base URL, `http://localhost:3000` in development.
- `DATABASE_URL`: owned by the prisma Module.

## Set up

1. Copy the `.env.example` values into `.env` and set a real `BETTER_AUTH_SECRET`.
2. Run `bun run db:migrate` so the tables and the Prisma client exist.
3. Create the sign-in page at `src/app/sign-in/page.tsx`; this Module does not ship one. Call `authClient.signUp.email(...)` and `authClient.signIn.email(...)` from client components.

## Protect a page

The gate is not authorization. It only checks that a session cookie is present, and anyone can send a cookie with that name. Every protected page, server action and route handler must call `getSession()` and handle `null`:

```tsx
import { redirect } from "next/navigation";

import { getSession } from "../../server/auth";

export default async function DashboardPage() {
  const session = await getSession();
  if (session === null) redirect("/sign-in");
  return <p>{session.user.email}</p>;
}
```

- Check in the page, not only in a layout: a layout does not run again on every navigation.
- `getSession()` is cached for one render, so calling it in several components costs one lookup.
- To redirect early, add a prefix such as `"/dashboard"` to `protectedPrefixes` (Extension point `auth.protected-prefixes`). It covers `/dashboard` and `/dashboard/...`, but not `/dashboards`. With an empty list the gate never redirects.
- The gate redirects to `/sign-in?callbackUrl=<path and query>`. The sign-in page reads `callbackUrl` from the URL, so anyone can set it: accept only values that resolve to your own origin before redirecting.
- If you set `advanced.cookiePrefix` or rename the session cookie, pass the same names to `getSessionCookie` in the gate.

## Add a plugin

1. Add the server plugin to `plugins` in `src/server/auth-core.ts` (Extension point `auth.plugins`). `nextCookies()` stays last in `betterAuth({...})`.
2. Add its client plugin, if it has one, to `clientPlugins` in `src/lib/auth-client.ts` (Extension point `auth.client-plugins`). Keep `as const satisfies` on both lists: without it the plugin types are lost.
3. If it needs tables or fields, run `bun run auth:generate`. It writes `auth-review.prisma` in the web Target, which Git ignores, and never changes the schema.
4. Compare the models with `prisma/schema.prisma` and copy what is new, including new fields on existing models. Ignore the `generator` and `datasource` blocks of the review file.
5. Run `bun run db:migrate`.

Fields added with `user.additionalFields` are typed on the server and, through `inferAdditionalFields`, on the client.

## Upgrade from 1.x

- `src/lib/auth.ts` moved to `src/server/auth-core.ts`, and `aokit update` carries your edits there. Change your own imports of the old path to `src/server/auth`, or to `src/server/auth-core` in jobs and scripts.
- Move plugins you had in `betterAuth({...})` to the `plugins` list. Remove your own `nextCookies()`.
- The `auth` CLI replaces `@better-auth/cli`: use `bun run auth:generate`.

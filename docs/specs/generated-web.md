### Requirement: Hono routes are typed for the RPC client

Source: #AO-4154 S5

#### Scenario: Hono routes are typed for the RPC client

- WHEN `hono`, `hono-rpc` and `hono-zod-validator` render THEN `client.echo.$post` typechecks with a valid body and fails with an invalid one
- WHEN `hono` renders alone THEN `client.health.$get` typechecks

### Requirement: Env variants follow the web base

Source: #AO-4154 S6

#### Scenario: Env variants follow the web base

- WHEN rendered with Next, Vite, Astro or no web base THEN package, prefix and runtime source match the table and exactly one `env.ts` exists

### Requirement: Runtime env map follows declared schemas

Source: #AO-4154 S7

#### Scenario: Runtime env map follows declared schemas

- WHEN a Module declares `DATABASE_URL` with a schema THEN `env.runtime` maps it from the base's accessor
- WHEN an entry has no schema THEN it is not mapped
- WHEN `SKIP_ENV_VALIDATION` is set THEN validation is skipped

### Requirement: PostHog public keys are validated

Source: #AO-4154 S8

#### Scenario: PostHog public keys are validated

- WHEN `posthog` and `t3-env` render THEN both public keys are validated as client keys

### Requirement: shadcn styles ship complete tokens

Source: #AO-4154 S9

#### Scenario: shadcn styles ship complete tokens

- WHEN rendered THEN the stylesheet has the dark variant, `shadcn/tailwind.css`, and card, popover, secondary, accent, destructive, input, chart and sidebar tokens in light, dark and theme

### Requirement: RSC flag follows the web base

Source: #AO-4154 S10

#### Scenario: RSC flag follows the web base

- WHEN `next` is selected THEN `rsc` is true
- WHEN `vite-react` is selected THEN it is false

### Requirement: Next layout tolerates theme hydration

Source: #AO-4154 S17

#### Scenario: Next layout tolerates theme hydration

- WHEN `next` renders THEN `<html>` has `suppressHydrationWarning`

### Requirement: The extension can be the web base

Source: #AO-4154 S21

#### Scenario: The extension can be the web base

- WHEN `wxt`, `wxt-web`, `tailwind4`, `base-ui` and `shadcn` are selected THEN they resolve, render in Target `web`, and the popup loads the styles
- WHEN `next` and `wxt` are selected without `wxt-web` THEN placement is as today
- WHEN `wxt-web` and `playwright` are selected THEN resolution fails with a conflict naming `e2e`

### Requirement: wxt typecheck covers the right Targets

Source: #AO-4154 S22

#### Scenario: wxt typecheck covers the right Targets

- WHEN `next` + `wxt` THEN `typecheck` checks web and `ext:typecheck` checks the extension
- WHEN `wxt` alone THEN `typecheck` checks the extension

### Requirement: next-intl uses the request locale

Source: #AO-4154 S25

#### Scenario: next-intl uses the request locale

- WHEN the request locale is the second locale THEN client components get its messages and `lang` matches
- `web.providers` has no intl entry

### Requirement: next-themes disables transitions

Source: #AO-4154 S26

#### Scenario: next-themes disables transitions

- WHEN rendered THEN the provider has `disableTransitionOnChange` and the Region has no hand-edit instruction

### Requirement: Next owns one proxy chain

`next` owns one proxy chain with steps and bypass prefixes.

Source: #AO-4168 S2

#### Scenario: Next owns one proxy chain

- WHEN a step returns a redirect THEN later steps do not run and the redirect carries `set-cookie` values added by earlier steps
- WHEN a path equals `/ingest` or starts with `/ingest/` THEN no step runs, and `/ingestion` is not bypassed
- WHEN `next` renders THEN `config.matcher` is a literal.

### Requirement: Next config is extensible

`next` exposes rewrites, headers and transpiled packages as points, and resolves plugins that return a config function.

Source: #AO-4168 S3

#### Scenario: Next config is extensible

- WHEN `next` renders alone THEN the config has the five security headers and `poweredByHeader: false`
- WHEN one plugin returns an async config function and a later one returns an object THEN the resolved config contains both changes.

### Requirement: Next request errors and startup checks

`next` fans request errors out to handlers, runs startup checks, and documents `src/server/`.

Source: #AO-4168 S4

#### Scenario: Next request errors and startup checks

- WHEN one error handler rejects THEN the others still run and the failure is logged
- WHEN the error is a client abort (`ERR_STREAM_PREMATURE_CLOSE` or `The destination stream closed early.`) THEN no handler runs
- WHEN two startup checks fail THEN `register()` rejects with both messages
- WHEN a check is slow THEN `register()` waits for it
- WHEN the runtime is not Node or no check is registered THEN nothing runs
- WHEN `next` renders THEN its skill explains `src/server/actions`, `src/server/data` and the core plus `server-only` pattern.

### Requirement: Prisma exposes one capped client

Prisma has one capped client, a `server-only` entry, a browser-types entry and install-time generation.

Source: #AO-4168 S7

#### Scenario: Prisma exposes one capped client

- WHEN `bun install` runs with `DATABASE_URL` unset THEN the client is generated
- WHEN `DATABASE_POOL_MAX` is unset THEN the pool cap is 10
- WHEN next is selected THEN `@prisma/client`, `@prisma/adapter-pg` and `pg` are transpiled, and WHEN it is not THEN Prisma still renders
- WHEN existing code imports `createPrismaClient` from `client.ts` THEN it still works
- WHEN a Project whose `client.ts` is a seed updates THEN that file is unchanged and `better-auth` still typechecks.

### Requirement: next-intl contributes a proxy step

next-intl contributes a proxy step instead of owning the proxy.

Source: #AO-4168 S8

#### Scenario: next-intl contributes a proxy step

- WHEN a request has no locale cookie and a supported `Accept-Language` THEN the step sets `NEXT_LOCALE` on the response and in the forwarded request `cookie` header, so the first render uses that locale
- WHEN the cookie exists THEN nothing changes
- WHEN next-intl renders THEN it writes no proxy file and has no proxy override.

### Requirement: PostHog is first party with server capture

PostHog runs without a provider, through `/ingest`, with server capture.

Source: #AO-4168 S9

#### Scenario: PostHog is first party with server capture

- WHEN the host is `https://eu.i.posthog.com` THEN assets rewrite to `https://eu-assets.i.posthog.com`
- WHEN the key is unset THEN neither client nor server client starts
- WHEN a request error occurs THEN it is captured with the distinct id from the PostHog cookie when present
- WHEN `POSTHOG_API_KEY` or `POSTHOG_PROJECT_ID` is unset THEN sourcemap upload is off, and WHEN an upload fails THEN the build continues.

### Requirement: Email templates use React Email 6

Email templates use React Email 6 and one shared theme.

Source: #AO-4168 S10

#### Scenario: Email templates use React Email 6

- WHEN react-email renders THEN no file or dependency names `@react-email/components`, `react-email` is a runtime dependency, the welcome template uses `EmailTailwind`, and `renderEmail` returns HTML and text
- WHEN next is selected THEN `@react-email/render` and `prettier` are transpiled.

### Requirement: Email sending has a transport switch

Email sending has a transport switch and is safe by default in development.

Source: #AO-4168 S11

#### Scenario: Email sending has a transport switch

- WHEN resend renders THEN the generated `.env` has `EMAIL_TRANSPORT=capture` and an empty `RESEND_API_KEY`, and env validation passes
- WHEN `EMAIL_TRANSPORT=capture` THEN one JSON line is appended to `EMAIL_CAPTURE_PATH` and no network call is made
- WHEN `noop` THEN it returns an id and does no IO
- WHEN `resend` and `RESEND_API_KEY` is empty THEN it throws an error naming the variable
- WHEN the variable is unset THEN the transport is `resend`.

### Requirement: better-auth has a core, gate and plugin points

better-auth has a core, a server entry, a cached session, a typed client, a cookie gate and plugin points.

Source: #AO-4168 S12

#### Scenario: better-auth has a core, gate and plugin points

- WHEN a Module adds to `auth.plugins` THEN its plugin precedes `nextCookies()`
- WHEN no prefix is listed THEN the gate never redirects
- WHEN `/dashboard` is listed and there is no session cookie THEN it redirects to `/sign-in?callbackUrl=<path and query>`
- WHEN better-auth renders THEN `auth-core.ts` does not import `server-only`, `auth` replaces `@better-auth/cli`, and `renames.json` maps the old auth path.

### Requirement: Regions point to installed docs

Source: #AO-4196 S3

#### Scenario: Regions point to installed docs

- WHEN a Project with `next`, `trigger-dev` or `posthog` is installed THEN each docs path named in its Region exists in the installed package

### Requirement: next dev leaves agent files unchanged

Source: #AO-4196 S4

#### Scenario: next dev leaves agent files unchanged

- WHEN `next dev` starts in a generated Project THEN `AGENTS.md` is byte-identical, no other `AGENTS.md` appears, and `aokit doctor` reports no drift

### Requirement: E2E waits for a declared ready path

Source: #AO-4196 S12

#### Scenario: E2E waits for a declared ready path

- WHEN `next` and `playwright` are both selected, in any order, THEN the server data has ready path `/api/health` and that route answers 200 without a database; WHEN `playwright` is absent THEN no health route is added for it

---
name: next
description: Work on the Next.js App Router web Target of this Project. Use when the user adds a page, layout, provider, stylesheet, proxy rule, server action, startup check or next.config option.
---

# Next.js web Target

The web Target is a Next 16 App Router app with TypeScript and React Compiler on (`reactCompiler: true`).

## Where things live

- `src/app/layout.tsx`: the root layout. It imports `../styles` and wraps pages in `Providers`.
- `src/app/page.tsx`: the home page. Add routes as `src/app/<segment>/page.tsx`.
- `src/providers.tsx`: a client component. Register providers in the `providers` array (extension point `web.providers`).
- `src/styles.ts`: a list of side-effect imports (extension point `web.styles`), for example tailwind's `./styles.css`.
- `next.config.ts`: see "Next configuration".
- `src/proxy.ts` and `src/proxy-chain.ts`: see "Request proxy".
- `src/instrumentation.ts`: see "Startup checks and request errors".
- `src/server/`: see "Server code".

## Steps

1. Add a page by creating `src/app/<segment>/page.tsx` with a default export.
2. Keep server components the default; add `"use client"` only where state, effects or browser APIs are needed.
3. Add global styles by importing them from `src/styles.ts`, never from individual pages.
4. Run `bun run dev` and open the route to check it.

## Next configuration

`next.config.ts` applies each plugin in order, including plugins that are async or return a config function. Its arrays are extension points:

- `nextConfig` (`next.config`): the base object.
- `configPlugins` (`next.plugins`): `(config) => config` wrappers; one may return a config function.
- `rewrites` (`next.rewrites`), `headers` (`next.headers`) and `transpilePackages` (`next.transpile-packages`).

The default export is a plain object while every plugin is synchronous and returns one. It becomes a config function once a plugin is async or returns a function, as PostHog's does when `POSTHOG_API_KEY` and `POSTHOG_PROJECT_ID` are set. Add your own wrapper to `configPlugins` instead of wrapping the default export: spreading a function loses every key without an error.

`headers` starts with the default security headers. A later rule wins for the same header. HSTS has no `includeSubDomains`; add it only when every subdomain serves HTTPS.

## Request proxy

`src/proxy.ts` replaces `middleware.ts` and runs one chain:

- `proxySteps` (`next.proxy`): each step gets `{ request, requestHeaders, responseHeaders }`. It may change both header objects. Returning a `Response` ends the chain.
- Response headers added by earlier steps are applied to whichever response is sent; `set-cookie` values are appended and other headers are set.
- `proxyBypass` (`next.proxy-bypass`): a prefix such as `/ingest` skips every step for `/ingest` and `/ingest/...`, but not `/ingestion`.

The matcher is a literal that skips `_next` and paths with a file extension, so a redirect in a step is an optimistic check, not authorization. Check access again where the data is read.

## Startup checks and request errors

- `startupChecks` (`next.startup-checks`): each `() => void | Promise<void>` runs once at startup, in order, on the Node runtime only. Every check runs, and the failures are thrown together. The app then refuses to serve: `next start` stays up and every request fails. Name the variable that is wrong, never its value.
- `requestErrorHandlers` (`next.request-error-handlers`): each receives every uncaught request error. Client aborts are skipped. A failing handler is logged and does not stop the others.

## Server code

- `src/server/actions/`: server actions (files starting with `"use server"`). Validate input and check access inside each action.
- `src/server/data/`: reads and writes of data, called from server components and actions.
- Put logic that jobs, scripts or a CLI also need in a `*-core.ts` file with no import condition. Add a sibling entry for Next code that imports `server-only` and re-exports it (install the `server-only` package when you first use it):

```ts
import "server-only";

export * from "./report-core";
```

## Notes

- Do not add `useMemo` or `useCallback` for performance; React Compiler handles it.
- Files marked managed (`next.config.ts`, `src/app/layout.tsx`, `src/providers.tsx`, `src/styles.ts`, `src/proxy.ts`, `src/proxy-chain.ts`, `src/instrumentation.ts`) are updated through extension points; prefer those over hand edits.

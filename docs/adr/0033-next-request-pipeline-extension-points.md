# 0033. Next request pipeline Extension points

Status: Accepted (2026-12-30)
Spec: S2, S3, S4 (Next stack parity spec)
Architecture: [Module contract](../architecture/module-contract.md), [Module catalog](../architecture/module-catalog.md)

## Context

A Next Project has one proxy, one `next.config.ts` and one `instrumentation.ts`, but several Modules need to add to each. When a Module owns one of these files through an override, no second Module can use it. Next also reads `config.matcher` at build time by static analysis, so the matcher cannot be computed from contributions.

## Decision

- `next` owns the three files and declares array Extension points for proxy steps, proxy bypass prefixes, rewrites, headers, transpiled packages, request error handlers and startup checks. `next.plugins` also accepts plugins that return a config function.
- The proxy matcher is a literal that skips `_next` and paths with a file extension. A Module that needs to leave a path alone adds a bypass prefix, which the chain checks at run time.
- A proxy step that returns a `Response` ends the chain. The response headers accumulated so far are applied to it, so a redirect keeps the cookies of earlier steps.
- Startup checks all run, one at a time and on the Node runtime only, and their failures are thrown together. The app then refuses to serve.

## Consequences

- A Module adds behavior to the request pipeline without owning a file, and Module order is the execution order.
- A step placed after one that returns a response does not run, so a Module cannot rely on seeing every request.
- Paths with a file extension never reach a step. A gate in the chain is an optimistic redirect, not authorization.
- A rejected startup check leaves `next start` running while every request fails, so deployments must check responses and not only the process.

## Alternatives considered

- **A matcher built from contributions:** Next requires a literal, so contributions could not be read.
- **Steps that call `next()` like middleware:** more power than any current Module needs, and a step that forgets the call drops the request.
- **Overrides of `src/proxy.ts`:** only one Module can override a file.

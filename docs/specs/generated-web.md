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

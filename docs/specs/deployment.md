### Requirement: Static containers serve per base

Source: #AO-4154 S12

#### Scenario: Static containers serve per base

- WHEN `astro` is selected THEN unknown URLs return 404 and `/_astro/` is immutable
- WHEN `vite-react` is selected THEN the SPA fallback stays

### Requirement: Node containers build before shipping

Docker images build the app, are pinned and run as non-root.

Source: #AO-4168 S14

#### Scenario: Node containers build before shipping

- WHEN docker and next are selected THEN `output: "standalone"` is set, the build runs under a real Node binary, and the runtime starts the standalone server
- WHEN prisma is selected THEN migrations run before start
- WHEN dotenvx is selected THEN the key is a BuildKit secret, `.env.production` is the only env file in the build context, and the build fails if that file is not encrypted
- WHEN hono is selected instead THEN the generic Dockerfile is written and no Next file is.

### Requirement: Coolify deploys can be awaited

Coolify deploys can be awaited.

Source: #AO-4168 S15

#### Scenario: Coolify deploys can be awaited

- WHEN the deployment reports `finished` THEN the script exits 0
- WHEN it reports `failed` or `cancelled`, returns a non-2xx response or exceeds the timeout THEN it exits non-zero naming the deployment and never prints the token
- WHEN auto-deploy is on or cannot be read THEN it refuses to deploy
- WHEN `COOLIFY_APP_UUID` is empty THEN it fails naming the variable.

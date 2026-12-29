### Requirement: Static containers serve per base

Source: #AO-4154 S12

#### Scenario: Static containers serve per base

- WHEN `astro` is selected THEN unknown URLs return 404 and `/_astro/` is immutable
- WHEN `vite-react` is selected THEN the SPA fallback stays

### Requirement: Node containers build before shipping

Source: #AO-4154 S13

#### Scenario: Node containers build before shipping

- WHEN `next` is selected THEN the Dockerfile installs all dependencies, builds, then ships the build
- WHEN only `hono` is selected THEN the file is unchanged

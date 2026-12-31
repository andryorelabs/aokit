# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS base
WORKDIR /app

FROM base AS source
COPY . .
RUN if [ -f docker/check-env.sh ]; then sh docker/check-env.sh; fi
RUN mkdir -p /manifests /env \
  && find . -type f \( -name package.json -o -name bun.lock -o -name bunfig.toml -o -path './patches/*' \) -exec cp --parents -t /manifests {} + \
  && find . -maxdepth 1 -name .env.production -exec cp -t /env {} +

FROM base AS deps
COPY --from=source /manifests ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
  bun install --frozen-lockfile --ignore-scripts

FROM deps AS build
COPY . .
RUN bun run --if-present db:generate
RUN --mount=type=secret,id=DOTENV_PRIVATE_KEY_PRODUCTION,env=DOTENV_PRIVATE_KEY_PRODUCTION \
  if [ -z "${DOTENV_PRIVATE_KEY_PRODUCTION:-}" ]; then rm -f .env.production; fi \
  && SKIP_ENV_VALIDATION=1 sh docker/with-env.sh bun run --if-present build
RUN --mount=type=cache,target=/root/.bun/install/cache \
  find . -name node_modules -type d -prune -exec rm -rf {} + \
  && bun install --frozen-lockfile --production --ignore-scripts
RUN if [ -f {{target:db}}/prisma.config.ts ]; then bun run --cwd {{target:db}} prisma version; fi

FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS release
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=build --chown=bun:bun /app ./
COPY --from=source --chown=bun:bun /env ./
ENTRYPOINT ["sh", "/app/docker/entrypoint.sh"]
EXPOSE 3000
USER bun
CMD ["bun", "run", "start"]

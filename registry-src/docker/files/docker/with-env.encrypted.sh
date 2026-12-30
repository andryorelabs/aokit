#!/bin/sh
set -eu

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
env_file="$root/.env.production"

if [ ! -f "$env_file" ] || ! grep -Eq "^[^#]*[=:][[:space:]]*[\"'\`]?encrypted:" "$env_file"; then
  exec "$@"
fi

if [ -z "${DOTENV_PRIVATE_KEY_PRODUCTION:-}" ]; then
  echo "docker: DOTENV_PRIVATE_KEY_PRODUCTION is not set, so .env.production cannot be decrypted" >&2
  exit 1
fi

exec "$root/node_modules/.bin/dotenvx" run --strict -f "$env_file" -- "$@"

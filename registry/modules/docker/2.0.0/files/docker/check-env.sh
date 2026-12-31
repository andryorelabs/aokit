#!/bin/sh
set -eu

env_file="$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)/.env.production"
[ -f "$env_file" ] || exit 0

name='^[[:space:]]*(export[[:space:]]+)?[A-Za-z0-9_.-]+([[:space:]]*=|:[[:space:]])[[:space:]]*'
public_key='^[[:space:]]*(export[[:space:]]+)?DOTENV_PUBLIC_KEY[A-Z0-9_]*[[:space:]]*='
encrypted="${name}[\"'\`]?encrypted:"
empty="${name}(\"\"|''|\`\`)?([[:space:]]+#.*)?[[:space:]]*\$"

plain=$(grep -E "$name" "$env_file" | grep -Ev "$public_key|$encrypted|$empty" |
  sed -E 's/^[[:space:]]*(export[[:space:]]+)?([A-Za-z0-9_.-]+).*/\2/' | tr '\n' ' ')

if [ -n "$plain" ]; then
  echo "docker: .env.production has values that are not encrypted: ${plain% }. Run \`bun run env:encrypt\`." >&2
  exit 1
fi

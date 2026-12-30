#!/bin/sh
set -eu

directory=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)

for hook in "$directory"/entrypoint.d/*.sh; do
  [ -f "$hook" ] || continue
  sh "$hook" || {
    status=$?
    echo "docker: ${hook##*/} failed with exit code $status" >&2
    exit "$status"
  }
done

exec sh "$directory/with-env.sh" "$@"

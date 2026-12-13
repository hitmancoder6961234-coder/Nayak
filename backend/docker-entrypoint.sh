#!/bin/sh
set -e

# Apply database migrations before the API starts (skip with RUN_MIGRATIONS=false)
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "[entrypoint] Running database migrations..."
  alembic upgrade head
fi

exec "$@"

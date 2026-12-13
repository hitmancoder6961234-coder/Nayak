#!/bin/sh
set -e

# 1. Decrypt any <NAME>_ENC variables (Fernet, key from $SECRETS_KEY_FILE) and re-run this
#    entrypoint with the plaintext values in the environment. Values are never printed.
if [ -z "${NAYAK_SECRETS_DONE:-}" ]; then
  export NAYAK_SECRETS_DONE=1
  exec python /usr/local/bin/docker-secrets.py /usr/local/bin/docker-entrypoint.sh "$@"
fi

# 2. Database setup before the API starts (skip with RUN_MIGRATIONS=false).
# The Alembic history assumes the base tables already exist, so a brand-new
# (empty) database is created from the models and stamped at head; an existing
# database is upgraded normally.
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  if python - <<'PY'
import sys
from sqlalchemy import inspect
from app.models import Base, engine

tables = set(inspect(engine).get_table_names())
if tables - {"alembic_version"}:
    sys.exit(1)          # existing database -> run migrations
print("[entrypoint] Empty database: creating schema from models...")
Base.metadata.create_all(engine)
PY
  then
    alembic stamp head
  else
    echo "[entrypoint] Running database migrations..."
    alembic upgrade head
  fi
fi

exec "$@"

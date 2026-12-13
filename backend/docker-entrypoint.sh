#!/bin/sh
set -e

# Database setup before the API starts (skip with RUN_MIGRATIONS=false).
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

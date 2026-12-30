#!/usr/bin/env bash
# Writes `.sqlx`: what the database says of each query of the backend, so that it compiles
# without one. Run it when a query or the schema changes, with DATABASE_URL set, and commit
# what changes. CI runs it too, and refuses a difference.
set -euo pipefail
cd "$(dirname "$0")"
: "${DATABASE_URL:?names the database whose schema is the one of migrations/}"
rm -rf .sqlx && mkdir .sqlx
# So that the queries are looked at again even if nothing changed.
touch src/lib.rs
SQLX_OFFLINE=false SQLX_OFFLINE_DIR="$PWD/.sqlx" cargo check --quiet --lib
echo "$(find .sqlx -name '*.json' | wc -l) queries"

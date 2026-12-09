#!/usr/bin/env bash
# Start/stop/restart the local PowerSync service (needs `supabase start` first).
# Usage: scripts/powersync-local.sh start|stop|restart|logs
set -euo pipefail
cd "$(dirname "$0")/.."

DB=supabase_db_titan-eye-service
COMPOSE=(docker compose -f powersync/docker-compose.yml)

ensure_storage_db() {
  if ! docker exec "$DB" psql -U postgres -Atc "select 1 from pg_database where datname = 'powersync_storage'" | grep -q 1; then
    docker exec "$DB" psql -U postgres -c 'create database powersync_storage' >/dev/null
    echo "Created database powersync_storage"
  fi
}

case "${1:-start}" in
  start)   ensure_storage_db; "${COMPOSE[@]}" up -d ;;
  stop)    "${COMPOSE[@]}" down ;;
  # After `supabase db reset` the replication slot is gone: restart PowerSync.
  restart) ensure_storage_db; "${COMPOSE[@]}" down; "${COMPOSE[@]}" up -d ;;
  logs)    "${COMPOSE[@]}" logs -f --tail 100 ;;
  *) echo "usage: $0 start|stop|restart|logs" >&2; exit 1 ;;
esac

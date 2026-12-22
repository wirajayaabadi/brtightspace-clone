#!/bin/sh
# Local development PostgreSQL cluster for Brightspace / BrightMatch.
#
# A dedicated cluster under ./var/pg keeps this project isolated from any
# other PostgreSQL server on the machine. Nothing here touches other clusters.
# The cluster accepts TCP connections from 127.0.0.1 only, with a password
# generated at init time and written to .env.local (ignored by git).
#
# Usage: scripts/db/cluster.sh init | start | stop | status
set -eu

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGDATA_DIR="$ROOT/var/pg/data"
RUN_DIR="$ROOT/var/pg/run"
LOG_FILE="$ROOT/var/pg/server.log"
PORT="${BRIGHTSPACE_PG_PORT:-55432}"
APP_ROLE="brightspace_app"
ENV_FILE="$ROOT/.env.local"

need() { command -v "$1" >/dev/null 2>&1 || { echo "Perintah '$1' tidak ditemukan. Pasang PostgreSQL 17 lebih dulu." >&2; exit 1; }; }

running() { pg_ctl -D "$PGDATA_DIR" status >/dev/null 2>&1; }

start() {
  if running; then echo "Cluster sudah berjalan di port $PORT."; return; fi
  mkdir -p "$RUN_DIR"; chmod 700 "$RUN_DIR"
  pg_ctl -D "$PGDATA_DIR" -l "$LOG_FILE" -w -t 30 start >/dev/null
  echo "Cluster berjalan di 127.0.0.1:$PORT."
}

case "${1:-}" in
  init)
    need initdb; need pg_ctl; need psql
    if [ -f "$PGDATA_DIR/PG_VERSION" ]; then echo "Cluster sudah ada di var/pg/data."; start; exit 0; fi
    mkdir -p "$ROOT/var/pg" "$RUN_DIR"; chmod 700 "$ROOT/var/pg" "$RUN_DIR"
    initdb -D "$PGDATA_DIR" -U postgres --auth-local=trust --auth-host=scram-sha-256 -E UTF8 --locale=C >/dev/null
    cat >> "$PGDATA_DIR/postgresql.conf" <<CONF

# Brightspace local development
listen_addresses = '127.0.0.1'
port = $PORT
unix_socket_directories = '$RUN_DIR'
unix_socket_permissions = 0700
timezone = 'UTC'
# Keep the write-ahead log small: this is a development cluster on a laptop disk.
max_wal_size = '96MB'
min_wal_size = '32MB'
CONF
    start
    # Password dibuat acak, tidak pernah ditampilkan, hanya ditulis ke .env.local.
    PASS="$(LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 32)"
    psql -h "$RUN_DIR" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q \
      -c "CREATE ROLE $APP_ROLE LOGIN PASSWORD '$PASS'" \
      -c "CREATE DATABASE brightspace_dev OWNER $APP_ROLE" \
      -c "CREATE DATABASE brightspace_test OWNER $APP_ROLE"
    for db in brightspace_dev brightspace_test; do
      psql -h "$RUN_DIR" -p "$PORT" -U postgres -d "$db" -v ON_ERROR_STOP=1 -q -c "CREATE EXTENSION IF NOT EXISTS citext"
    done
    touch "$ENV_FILE"; chmod 600 "$ENV_FILE"
    grep -v '^DATABASE_URL' "$ENV_FILE" > "$ENV_FILE.tmp" || true
    {
      cat "$ENV_FILE.tmp"
      echo "DATABASE_URL=postgresql://$APP_ROLE:$PASS@127.0.0.1:$PORT/brightspace_dev"
      echo "DATABASE_URL_TEST=postgresql://$APP_ROLE:$PASS@127.0.0.1:$PORT/brightspace_test"
    } > "$ENV_FILE"
    rm -f "$ENV_FILE.tmp"
    echo "Database brightspace_dev dan brightspace_test dibuat. Koneksi ditulis ke .env.local."
    ;;
  start) need pg_ctl; [ -f "$PGDATA_DIR/PG_VERSION" ] || { echo "Cluster belum dibuat. Jalankan: npm run db:init" >&2; exit 1; }; start ;;
  stop) need pg_ctl; if running; then pg_ctl -D "$PGDATA_DIR" -m fast -w stop >/dev/null; echo "Cluster berhenti."; else echo "Cluster tidak berjalan."; fi ;;
  status) need pg_ctl; if running; then echo "Cluster berjalan di 127.0.0.1:$PORT."; else echo "Cluster tidak berjalan."; fi ;;
  *) echo "Pemakaian: $0 init|start|stop|status" >&2; exit 2 ;;
esac

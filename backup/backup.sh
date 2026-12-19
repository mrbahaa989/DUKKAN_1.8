#!/bin/sh
set -eu
umask 077
: "${PGHOST:=postgres}"
: "${PGPORT:=5432}"
: "${PGDATABASE:=dukkan}"
: "${PGUSER:=dukkan}"
: "${BACKUP_DIR:=/backups}"
: "${BACKUP_RETENTION_DAYS:=30}"
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FINAL="$BACKUP_DIR/dukkan-$STAMP.dump"
TMP="$FINAL.tmp"
cleanup() { rm -f "$TMP"; }
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
export PGPASSWORD="${PGPASSWORD:?PGPASSWORD is required for database backup}"
pg_dump --host="$PGHOST" --port="$PGPORT" --username="$PGUSER" --dbname="$PGDATABASE" \
  --format=custom --no-owner --no-privileges --file="$TMP"
# Verify the archive index before making it visible as a completed backup.
pg_restore --list "$TMP" >/dev/null
mv "$TMP" "$FINAL"
if command -v sha256sum >/dev/null 2>&1; then
  HASH="$(sha256sum "$FINAL" | awk '{print $1}')"
elif command -v openssl >/dev/null 2>&1; then
  HASH="$(openssl dgst -sha256 "$FINAL" | awk '{print $NF}')"
else
  echo "Neither sha256sum nor openssl is available." >&2
  rm -f "$FINAL"
  exit 1
fi
# Use one checksum sidecar format regardless of the hashing utility.
printf '%s  %s\n' "$HASH" "$(basename "$FINAL")" > "$FINAL.sha256"
find "$BACKUP_DIR" -type f \( -name 'dukkan-*.dump' -o -name 'dukkan-*.dump.sha256' \) -mtime "+$BACKUP_RETENTION_DAYS" -delete
printf '%s\n' "Backup completed: $FINAL"

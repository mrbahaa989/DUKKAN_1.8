#!/bin/sh
set -eu
: "${BACKUP_INTERVAL_SECONDS:=86400}"
while true; do
  /opt/dukkan-backup/backup.sh || echo "Dukkan backup failed at $(date -u +%FT%TZ)" >&2
  sleep "$BACKUP_INTERVAL_SECONDS"
done

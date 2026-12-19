#!/bin/sh
set -eu
BACKUP_FILE="${1:-}"
if [ -z "$BACKUP_FILE" ] || [ ! -f "$BACKUP_FILE" ]; then
  echo "Usage: DATABASE_URL=postgresql://... $0 /backups/dukkan-YYYYMMDDTHHMMSSZ.dump" >&2
  exit 2
fi
: "${DATABASE_URL:?DATABASE_URL is required}"
if [ ! -f "$BACKUP_FILE.sha256" ]; then
  echo "Backup checksum sidecar is missing; refusing to restore an unverified archive." >&2
  exit 1
fi
EXPECTED="$(awk 'NR==1 {print $1}' "$BACKUP_FILE.sha256")"
case "$EXPECTED" in
  *[!a-fA-F0-9]*|'') echo "Checksum sidecar is invalid." >&2; exit 1 ;;
esac
[ "${#EXPECTED}" -eq 64 ] || { echo "Checksum must be a 64-character SHA-256 digest." >&2; exit 1; }
if command -v sha256sum >/dev/null 2>&1; then
  ACTUAL="$(sha256sum "$BACKUP_FILE" | awk '{print $1}')"
elif command -v openssl >/dev/null 2>&1; then
  ACTUAL="$(openssl dgst -sha256 "$BACKUP_FILE" | awk '{print $NF}')"
else
  echo "Neither sha256sum nor openssl is available." >&2
  exit 1
fi
if [ "$ACTUAL" != "$EXPECTED" ]; then
  echo "Backup checksum mismatch; refusing to restore." >&2
  exit 1
fi
pg_restore --list "$BACKUP_FILE" >/dev/null
printf '%s\n' 'WARNING: restore can overwrite database objects. Confirm DATABASE_URL targets a maintenance/staging database.'
pg_restore --exit-on-error --clean --if-exists --no-owner --no-privileges --dbname="$DATABASE_URL" "$BACKUP_FILE"
printf '%s\n' 'Restore completed. Run application smoke tests before returning traffic.'

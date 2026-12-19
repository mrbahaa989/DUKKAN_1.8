# PostgreSQL backup and restore

## Automated backup

Compose defines a dedicated `backup` service that starts only after PostgreSQL is healthy and migrations have completed. It runs `backup/backup-loop.sh`, which invokes `backup/backup.sh` every 24 hours by default.

- Output: `./backups/dukkan-YYYYMMDDTHHMMSSZ.dump`
- Format: PostgreSQL custom archive (`pg_dump -Fc`)
- Verification: `pg_restore --list` before promoting the temporary file
- Integrity: SHA-256 sidecar in a fixed format; restore refuses missing, malformed, or mismatched checksums
- File permissions: backup script uses `umask 077`; the Compose helper runs as root so a newly created host bind-mount directory remains writable (restrict host access to `./backups`)
- Retention: 30 days by default (`BACKUP_RETENTION_DAYS`)
- Frequency: 86400 seconds by default (`BACKUP_INTERVAL_SECONDS`)

Backups are mounted to a host directory. For production, move/copy them to encrypted off-server storage and restrict access. A backup on the same disk as PostgreSQL is not a disaster-recovery plan.

## Manual backup

```sh
PGHOST=127.0.0.1 PGPORT=5432 PGDATABASE=dukkan PGUSER=dukkan \
PGPASSWORD='...' BACKUP_DIR=./backups sh backup/backup.sh
```

## Restore to a staging/maintenance database

Do not restore over the live production database without an approved maintenance window and a separate fresh backup.

```sh
DATABASE_URL='postgresql://user:password@host:5432/dukkan_restore_test' \
sh backup/restore.sh ./backups/dukkan-YYYYMMDDTHHMMSSZ.dump
```

Then run migrations if needed, verify tenant/branch counts, run API smoke tests, compare trial balance and stock balances with the source backup, and only then declare the recovery valid.

The scripts and shell syntax are checked in this code workspace; no real `pg_dump` or `pg_restore` has run here. A scheduled backup and restore rehearsal must still be performed against a PostgreSQL installation.

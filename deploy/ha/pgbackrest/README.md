# Production database backups

PostgreSQL and the backup runner use pgBackRest 2.59.1, the `pointfinder-production` stanza and the existing encrypted S3 repository. The [production manifest](../postgres-production.yml) and [database settings](../postgres/postgresql.conf) define the live mounts and WAL archiving. PGDATA is read-only in the backup sidecar. The postgres process and the backup runner each read their own protected config at `/run/pgbackrest/pgbackrest.conf`.

## Runner behaviour

- Every tick merges the local success file with `pgbackrest info --output=json`
  from the repository so restarting the sidecar does not repeat a completed backup. If `info` fails it falls back to the
  local record only and logs a warning.
- Decision: full if no full since the latest weekly slot; else differential if
  no backup since the latest daily slot; else sleep until the next slot.
- Role check via `SELECT pg_is_in_recovery()` over the shared socket as `scout`
  (local trust in `pg_hba`). Standby or unknown role: nothing runs, poll every
  60 s. Role changes are logged once.
- Only a zero exit writes `state.json` (atomic replace + fsync). Failures retry
  every `RETRY_SECONDS` (900) up to `MAX_RETRIES` (6) per daily slot, then wait
  for the next slot. Backup timestamps in the state file are wall-clock at
  completion and the repository's own stop times, whichever is newer.
- `SIGTERM`/`SIGINT` set a stop flag and forward `terminate()` to a running
  pgBackRest process; an interrupted backup is never recorded. Set
  `stop_grace_period` long enough for pgBackRest to abort cleanly.
- Logging: exit codes, timestamps, role and schedule only. pgBackRest console
  output is captured and discarded (`--log-level-console=off` as well); the
  detailed record is pgBackRest's file log under `/var/log/pgbackrest`.
  Credentials live only in the config file pgBackRest reads itself.
- Starts as root only to copy `/run/secrets/pgbackrest.conf` to a
  postgres-owned `0400` file under `/run/pgbackrest`, fix directory ownership,
  then re-executes itself as `postgres` through `gosu`.

Environment overrides, all prefixed `POINTFINDER_PGBACKREST_`: `STANZA`,
`BINARY`, `CONFIG`, `CONFIG_SOURCE`, `STATE`, `SOCKET_DIR`, `PG_USER`,
`FULL_WEEKDAY` (0=Monday … 6=Sunday), `HOUR`, `MINUTE`, `RETRY_SECONDS`,
`MAX_RETRIES`, `POLL_SECONDS`.

## Checking a backup

Run the `check` command in the [operations guide](../OPERATIONS.md). In the same container, as the same user, `info` lists completed backups and `--type=diff backup` takes a differential against the current full. A successful backup is not itself a restore test.

`restore-production-s3-test.py TARGET EXPECTED_MIGRATIONS EXPECTED_TABLES` restores to a new volume and verifies the production identity and the schema expected at that time. Supply an ISO timestamp with a time zone, or UTC if no offset is given. The helper never mounts live PGDATA or joins the application network. Protect restored volumes as production data. `isolated-pitr-test.py` tests before/after target rows using synthetic data without a network.

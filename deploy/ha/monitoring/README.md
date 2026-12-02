# Database monitoring sidecar (read-only)

The production `monitor` service runs beside PostgreSQL in the
[database Compose](../postgres-production.yml) and watches the single primary.
The [alert pusher](../alerting/README.md) forwards its status changes to email.

`monitor.py` runs as uid 999 and only observes. It never writes to PostgreSQL,
never runs a pgBackRest command other than `info`, never calls the Dokploy API
and never restarts anything. It writes a secret-free `/state/health.json`, and
its `--healthcheck` mode turns that file into the container's health status.

| File | Purpose |
| --- | --- |
| `monitor.py` | The sidecar and its `--healthcheck` entry point. |
| `test_monitor.py`, `test_monitor_review_regressions.py` | Unit tests with a fake database, process launcher, clock and filesystem. |
| `../postgres/Dockerfile` | Builds the shared production image, including the monitor. |
| `../postgres-production.yml` | Defines the service, its read-only mounts and its health command. |

Run the tests from the repository root:

```
python3 -m unittest discover -s deploy/ha/monitoring -v
```

## Checks

Every 60 s (`FAST_SECONDS`), one short read-only SQL session over the shared
socket as `scout` (`default_transaction_read_only=on`, 5 s statement timeout):

| Check | Source | ok / warning / critical |
| --- | --- | --- |
| `sql` | connect + `pg_is_in_recovery()` | unreachable → critical (only the exception class is recorded); in recovery → critical, because production must be a primary |
| `connections` | client backends vs `max_connections` | ≥ 80 % warning, ≥ 95 % critical |
| `archiver` | `pg_stat_archiver` | `archive_mode` not `on` → critical; `last_failed_time` newer than `last_archived_time` → critical. A failure older than the last success is history and stays ok, so `failed_count` alone never alarms. |
| `disk` | `statvfs` of PGDATA | < 20 % free warning; < 10 % or < 2 GiB free critical |
| `wal` | sum of files under `PGDATA/pg_wal` | ≥ 2 GiB warning, ≥ 8 GiB critical (archive stalls grow this) |

Every 300 s (`SLOW_SECONDS`):

| Check | Source | ok / warning / critical |
| --- | --- | --- |
| `backup` | `pgbackrest … --output=json info` (60 s timeout) | stanza status ≠ 0 → critical; no successful backup → critical; newest successful backup older than 36 h (`BACKUP_MAX_AGE_HOURS`) → critical; `info` failing or unparseable → unknown |

The pgBackRest output is parsed in memory and dropped; only timestamps and the
stanza status code reach the report or the log.

Overall status is the worst check (`ok < warning < unknown < critical`).

## Persistence, recovery confirmation and the journal

Every raw observation goes through a stabilizer before it is reported:

| Direction | Rule | Default |
| --- | --- | --- |
| Gets worse, ordinary | reported once the degraded observation has held for `PERSIST_SECONDS` | 180 s (`wal`: `WAL_PERSIST_SECONDS` 600 s; `backup`: `SLOW_PERSIST_SECONDS` 360 s, i.e. two consecutive slow polls) |
| Gets worse, *prompt* | reported on the tick it is observed | SQL unreachable or in recovery; disk critical; WAL critical; connections critical; `archive_mode` off |
| Gets better | reported once the improvement has held for `RECOVERY_CONFIRM_SECONDS` | 180 s |

The hold timer starts at the first tick that observes the change and survives
level changes within the degraded range (a `backup` that goes unknown and
then critical is reported after 360 s in total, not 720). While a change is
pending the report keeps the previous status and shows the raw one:
`"status": "ok", "observed_status": "critical", "reason": "archive_command
failing; last failure 0m ago [unconfirmed 1m]"`. `--healthcheck`, the alert
pusher and the overall `status` all use the reported status; the top-level
`observed_status` is the worst raw one, for operators reading the file.

Every improvement needs its own full confirmation window: time spent warning
does not count as time spent ok, and a gap between observations longer than
`HEALTH_MAX_AGE_SECONDS` restarts confirmation. Setting every window to `0`
reports each observation immediately.

Detection latency with defaults (monitor alone; the pusher's own windows add
to these, see `../alerting/README.md`):

| Event | Reported after |
| --- | --- |
| PostgreSQL down or in recovery, disk critical, WAL ≥ 8 GiB | ≤ 60 s (next tick) |
| `archive_command` failing | 180 s (a single failed push that succeeds on retry is never reported) |
| WAL ≥ 2 GiB | 10 min sustained |
| `pgbackrest info` failing / unknown | two consecutive slow polls, ≈ 6 min (one timeout is never reported) |
| Any recovery | 180 s of confirmed ok |

`/state/monitor-state.json` keeps the per-check reported and observed status
and the pending-change timers across restarts. If it is older than
`HEALTH_MAX_AGE_SECONDS` on start, the pending timers are cleared and the
reported statuses kept. A malformed file logs one warning and starts fresh.

`/state/transitions.log` is the bounded incident history: one JSON line per
observed transition, reported transition, role change and start
(`{"at": …, "check": "archiver", "layer": "observed", "previous": "ok",
"status": "critical", "reason": "…"}`), rotated at `JOURNAL_MAX_BYTES` (1 MiB)
keeping `JOURNAL_BACKUPS` (2) older files. Read it with
`docker exec <monitor> cat /state/transitions.log`.

## health.json

```json
{"schema": 1, "node": "production-hetzner", "generated_at": "…Z", "role": "primary",
 "status": "ok", "observed_status": "ok",
 "checks": {"sql": {"status": "ok", "reason": "reachable", "observed_at": "…", "role": "primary",
                    "observed_status": "ok", "reported_since": "…"},
            "archiver": {"status": "ok", "reason": "archiving, last success 3m ago",
                         "archive_mode": "on", "failing_now": false, …},
            "backup": {"status": "ok", "reason": "newest backup 9h12m ago", "age_seconds": 33120, …},
            …}}
```

The file is written atomically (temp file, fsync, rename) into `/state`, the
only writable mount. `--healthcheck` exits non-zero when the file is missing,
unparseable, older than `HEALTH_MAX_AGE_SECONDS` (default 3 × 60 s), more than
a minute in the future, or its status is `critical`, `unknown` or invalid.
Warnings keep the container healthy.

## Logs

Transition-only. A line is written when a check changes *reported* status
(`Check archiver: ok -> critical (archive_command failing; last failure 0m ago)`),
when the role changes, at start and at stop. Raw flaps that never get reported
are in the journal, not the log. SQL text, exception messages, subprocess
output, pgBackRest paths and credentials are never logged. A tick that fails
unexpectedly logs only the exception class and the loop continues.

## Runbook

**Container unhealthy.** Read the report; it names the failing checks:

```
docker exec <monitor> cat /state/health.json
```

Then, by check:

- `sql` critical, unreachable: PostgreSQL is not answering on the shared
  socket. Check the PostgreSQL container and run `pg_isready` on its socket.
- `sql` critical, in recovery: the data directory is replaying WAL instead of
  serving as the primary. Look for a `standby.signal` or `recovery.signal`
  file in PGDATA and at the PostgreSQL log.
- `archiver` critical: `archive_command` is failing *now*. Look at
  `/var/log/pgbackrest` in the PostgreSQL container for `archive-push` errors
  (S3 reachability, credentials, stanza mismatch). Watch `wal`: it grows until
  archiving recovers, and PostgreSQL stops when the disk fills.
- `wal` warning or critical without an `archiver` failure: check
  `pg_replication_slots` for a leftover slot holding WAL.
- `disk` critical: free space first, then find the cause (`wal`, bloat, logs).
- `backup` critical with a working archive: the backup sidecar is not running
  or is failing; its logs and `pgbackrest info` tell which. `unknown` means
  `info` itself failed twice in a row, so the repository may be unreachable.

The monitor takes no action itself. Nothing in this directory should ever be
extended to restart, promote, expire or restore.

**Report stale but container running.** A tick is taking longer than
3 × 60 s; the only blocking calls are `pgbackrest info` (60 s timeout) and the
SQL session (5 s). Check the container log for `Tick failed` lines.

**Stopping.** `SIGTERM` sets a stop flag, terminates a running `pgbackrest
info` and returns from the loop within one tick.

## Deployment

The [operations guide](../OPERATIONS.md) gives the image build and health
commands. Alerts go through the [alert pusher](../alerting/README.md), which
keeps the monitor itself credential-free.

## Settings

All via `POINTFINDER_MONITOR_*`. Thresholds: `CONNECTIONS_WARN_RATIO` 0.8,
`CONNECTIONS_CRITICAL_RATIO` 0.95, `DISK_WARN_FREE_RATIO` 0.2,
`DISK_CRITICAL_FREE_RATIO` 0.1, `DISK_CRITICAL_FREE_BYTES` 2 GiB,
`WAL_WARN_BYTES` 2 GiB, `WAL_CRITICAL_BYTES` 8 GiB, `BACKUP_MAX_AGE_HOURS` 36.
Persistence: `PERSIST_SECONDS` 180, `WAL_PERSIST_SECONDS` 600,
`SLOW_PERSIST_SECONDS` 360, `RECOVERY_CONFIRM_SECONDS` 180. Journal:
`JOURNAL_MAX_BYTES` 1048576, `JOURNAL_BACKUPS` 2. Intervals and paths:
`FAST_SECONDS` 60, `SLOW_SECONDS` 300, `SQL_TIMEOUT_SECONDS` 5,
`INFO_TIMEOUT_SECONDS` 60, `HEALTH_MAX_AGE_SECONDS` 180, `STATE_DIR`,
`PGDATA`, `SOCKET_DIR`, `PG_USER`, `PG_DBNAME`, `PGBACKREST_BINARY`,
`PGBACKREST_CONFIG`, `STANZA`, `NODE_NAME`.

## Limitations

- SQL uses the local socket and does not verify application routing. Test a
  connection through `pointfinder-db-router` separately after changes.
- `wal` sums file sizes on every fast tick; with a few hundred segments this
  takes milliseconds. Raise `FAST_SECONDS` if `pg_wal` is ever allowed to grow
  to tens of thousands of files.
- The `Database` psycopg2 wrapper, `main()` and signal wiring are not
  unit-tested; the checks, report, healthcheck, logging, cadence, stop
  handling, stabilizer, state persistence and journal rotation are.

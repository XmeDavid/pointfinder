# PointFinder production operations

## Current arrangement: December 1, 2026

`davidsbatista` is the single Docker Swarm node. The backend, frontend and database router each run one replica. The backend connects to `pointfinder-db-router:5432`. The router reaches `pointfinder-postgres:5432` over the private `pointfinder-ha-clients` network. PostgreSQL is also bound to `100.113.30.54:15432`. There is no automatic failover.

Dokploy manages the database as `pointfinder-pg-hetzner-vv3yw0` and the router as `pointfinder-db-routing-ucqtbw`. The database, backup runner, monitor and alert pusher share one [image definition](postgres/Dockerfile). Build it with `docker build -f deploy/ha/postgres/Dockerfile -t pointfinder-postgres:16.15-pgbackrest2.59.1-r1 deploy/ha` from the repo root. The current image ID begins `6a37cd9bdd82`.

- [Database Compose](postgres-production.yml) mounts `/mnt/HC_Volume_105155434/pgdata`. PostgreSQL 16 starts only on an existing primary data directory with system identifier `7605372262247206949`. It never initializes an empty directory or opens a watchdog device.
- [Router stack](database-router.yml) uses the external Swarm config `pointfinder-db-haproxy-v3`, whose bytes must equal [database-haproxy.cfg](database-haproxy.cfg). Use a new config name when changing it.
- Dokploy redeploys from its saved Compose definitions. When updating either manifest, validate it with `docker compose config -q` or `docker stack config -c FILE`, then verify the saved definition and the host's `code/docker-compose.yml` both match the repository.
- Never start a second PostgreSQL process against this data directory. Never remove PGDATA or overwrite it during a recovery check. A host recovery requires the encrypted pgBackRest repository and its existing passphrase. Restore into a separate volume and verify the cluster identity, schema and target time before directing traffic there.

## Routine checks

Use `ssh pf-hetzner`. These examples run on the server; none prints credentials:

```sh
project=pointfinder-pg-hetzner-vv3yw0
docker exec "$project-postgres-1" psql -XAt -v ON_ERROR_STOP=1 -U scout -d pointfinder \
  -c 'SELECT system_identifier, pg_is_in_recovery() FROM pg_control_system()'
docker exec -u postgres "$project-backup-1" pgbackrest \
  --config=/run/pgbackrest/pgbackrest.conf --stanza=pointfinder-production check
docker exec "$project-monitor-1" python3 /opt/pointfinder/monitor.py --healthcheck
docker exec "$project-alert-pusher-1" python3 /opt/pointfinder/alert_pusher.py --healthcheck
```

The identity query must return `7605372262247206949|f`. Both sidecars should print `ok`. Probe both `pointfinder.ch` and `pointfinder.pt` and the API at `https://api.pointfinder.ch/actuator/health`. Public health returns aggregate status, not component details. Check the authenticated application route separately after database or router changes. Cloudflare monitors the public endpoints and the `hetzner` heartbeat. Application releases still use gated CI.

## Backup and cutover evidence

The backup runner takes scheduled full and differential backups; PostgreSQL archives WAL into the same stanza. See [backup operation](pgbackrest/README.md) and [retention policy](RETENTION.md). Keep credentials in the existing protected host mounts, never in Compose or command output.

On December 1 the data directory shut down cleanly before plain PostgreSQL started. The system identifier, 87 successful migrations and 54 public tables matched before and after. The backend's configured `scout` credentials inserted and deleted a temporary row through the live router. The public API probe first timed out at 23:33:21 UTC and its first recovered request began at 23:33:51 UTC. PostgreSQL itself was unavailable from 23:33:19 to 23:33:21 UTC.

The pre-cutover full backup was `20261201-231126F`. The post-cutover archive check passed, and differential `20261201-231126F_20261201-233354D` completed at 23:33:56 UTC. The dated deployment definitions are preserved under `/etc/dokploy/pointfinder/cutover-20261201T2327Z/`. They are historical definitions, not a second live database. Do not start them against active PGDATA.

For non-database procedures, see the [external monitor](external-monitor/README.md), [control-plane backup](control-plane-backup/README.md), [application acceptance](application-acceptance.md) and [deployment history](README.md).

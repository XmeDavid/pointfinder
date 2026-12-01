# Production deployment assets

PointFinder production runs on one Hetzner server, `davidsbatista`, as a
single-node Docker Swarm managed by Dokploy. Read [OPERATIONS.md](OPERATIONS.md)
first: it describes the current setup and the routine checks.

| Path | What it is |
| --- | --- |
| `postgres-production.yml`, `postgres/` | PostgreSQL 16 with the pgBackRest backup runner, monitor and alert pusher, all built from `postgres/Dockerfile`. |
| `database-router.yml`, `database-haproxy.cfg` | HAProxy router the backend connects to. |
| `pgbackrest/` | Backup runner, configuration example and restore tests. See its README. |
| `monitoring/`, `alerting/` | Database health monitor and the email alert pusher. |
| `control-plane-backup/`, `control-plane-production.yml` | Encrypted daily backup of Dokploy's own database and configuration. |
| `external-monitor/`, `external-heartbeats.yml` | Cloudflare Worker uptime monitor and the server's heartbeat client. |
| `cloudflare-tunnel.yml`, `cloudflare-*.json`, `ingress-haproxy.cfg` | Public ingress through Cloudflare Tunnel. |
| `RETENTION.md` | Backup retention policy. |
| `application-acceptance.md` | Checks to run after an application or database change. |

The remaining scripts are operator tools for releases, S3 and Dokploy
(`deploy-ha-release.py`, `dokploy_api.py`, `cloudflare_api.py`, `s3_storage.py`
and similar). They never print credentials.

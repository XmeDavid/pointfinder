"""Read-only PostgreSQL/pgBackRest monitoring sidecar.

Runs next to PostgreSQL as uid 999 (postgres) with the shared socket
directory, PGDATA mounted read-only and the postgres-readable pgBackRest
configuration mounted read-only. It never changes anything: no SQL writes, no
pgBackRest commands other than ``info``, no remediation.

Every ``FAST_SECONDS`` (60) it checks:

* SQL connectivity over the socket; the database must be a primary (not in
  recovery);
* client connections versus ``max_connections``;
* free space on the PGDATA filesystem;
* bytes held in ``pg_wal``;
* whether ``archive_command`` is *currently* failing
  (``pg_stat_archiver.last_failed_time`` newer than ``last_archived_time``;
  historical ``failed_count`` is ignored on purpose).

Every ``SLOW_SECONDS`` (300) it checks:

* backup freshness from ``pgbackrest info --output=json`` (newest successful
  backup must be younger than ``BACKUP_MAX_AGE_HOURS``, default 36).

Persistence and recovery confirmation
=====================================

Raw observations pass through a stabilizer before they are reported. A check
that gets worse is reported only after the degraded observation has held for a
persistence window (``PERSIST_SECONDS`` 180; ``WAL_PERSIST_SECONDS`` 600 for
``wal``; ``SLOW_PERSIST_SECONDS`` 360 for ``backup``), except for observations
the check itself marks *prompt*: SQL unreachable or in recovery, disk critical,
WAL critical, connections critical and ``archive_mode`` off. A check that gets
better is reported only after the improvement has held for
``RECOVERY_CONFIRM_SECONDS`` (180). While a
change is being confirmed the reported check keeps its previous status and
carries the raw observation as ``observed_status`` with the reason annotated
``[unconfirmed 1m]`` or ``[recovering 2m]``.

The stabilizer state lives in ``/state/monitor-state.json`` and survives
restarts, so a restarted monitor does not re-announce an old problem. Every observed and reported transition is appended to
``/state/transitions.log`` (JSON lines, rotated at ``JOURNAL_MAX_BYTES`` with
``JOURNAL_BACKUPS`` older files kept), which is the bounded incident history
that outlives container logs.

Each tick writes a secret-free ``health.json`` atomically into ``/state``.
``--healthcheck`` reads that file and exits non-zero when it is missing,
unparseable, older than ``HEALTH_MAX_AGE_SECONDS`` or reports ``critical`` or
``unknown``. Invalid status and excessively future timestamps also fail.

Logging is transition-only: a check is logged when its reported status
changes. Log lines carry status names, counts and ages only. Raw
subprocess output, SQL exception text, connection strings and pgBackRest
configuration never reach the log, the journal or the report.
"""
import datetime
import json
import logging
import os
import pathlib
import shutil
import signal
import socket
import subprocess
import sys
import threading

UTC = datetime.timezone.utc
LOG = logging.getLogger('pointfinder.monitor')

OK, WARNING, UNKNOWN, CRITICAL = 'ok', 'warning', 'unknown', 'critical'
SEVERITY = {OK: 0, WARNING: 1, UNKNOWN: 2, CRITICAL: 3}
GIB = 1024 ** 3


class Settings:
    """Runtime settings, all overridable through ``POINTFINDER_MONITOR_*``."""

    def __init__(self, env=None):
        env = os.environ if env is None else env

        def read(name, default, convert=str):
            return convert(env.get('POINTFINDER_MONITOR_' + name, default))

        self.node_name = read('NODE_NAME', socket.gethostname())
        self.socket_dir = read('SOCKET_DIR', '/var/run/postgresql')
        self.pg_user = read('PG_USER', 'scout')
        self.pg_dbname = read('PG_DBNAME', 'postgres')
        self.pgdata = pathlib.Path(read('PGDATA', '/var/lib/postgresql/data'))
        self.pgbackrest_binary = read('PGBACKREST_BINARY', '/usr/bin/pgbackrest')
        self.pgbackrest_config = pathlib.Path(read('PGBACKREST_CONFIG', '/run/pgbackrest/pgbackrest.conf'))
        self.stanza = read('STANZA', 'pointfinder-production')
        self.state_dir = pathlib.Path(read('STATE_DIR', '/state'))
        self.health_path = self.state_dir / 'health.json'
        self.state_path = self.state_dir / 'monitor-state.json'
        self.journal_path = self.state_dir / 'transitions.log'
        self.fast_seconds = read('FAST_SECONDS', '60', int)
        self.slow_seconds = read('SLOW_SECONDS', '300', int)
        self.sql_timeout = read('SQL_TIMEOUT_SECONDS', '5', int)
        self.info_timeout = read('INFO_TIMEOUT_SECONDS', '60', int)
        self.connections_warn_ratio = read('CONNECTIONS_WARN_RATIO', '0.8', float)
        self.connections_critical_ratio = read('CONNECTIONS_CRITICAL_RATIO', '0.95', float)
        self.disk_warn_free_ratio = read('DISK_WARN_FREE_RATIO', '0.2', float)
        self.disk_critical_free_ratio = read('DISK_CRITICAL_FREE_RATIO', '0.1', float)
        self.disk_critical_free_bytes = read('DISK_CRITICAL_FREE_BYTES', str(2 * GIB), int)
        self.wal_warn_bytes = read('WAL_WARN_BYTES', str(2 * GIB), int)
        self.wal_critical_bytes = read('WAL_CRITICAL_BYTES', str(8 * GIB), int)
        self.backup_max_age_hours = read('BACKUP_MAX_AGE_HOURS', '36', float)
        self.health_max_age = read('HEALTH_MAX_AGE_SECONDS', str(3 * self.fast_seconds), int)
        # Persistence (degradation must hold this long) and recovery confirmation.
        self.persist_seconds = read('PERSIST_SECONDS', '180', int)
        self.wal_persist_seconds = read('WAL_PERSIST_SECONDS', '600', int)
        self.slow_persist_seconds = read('SLOW_PERSIST_SECONDS', '360', int)
        self.recovery_confirm_seconds = read('RECOVERY_CONFIRM_SECONDS', '180', int)
        self.journal_max_bytes = read('JOURNAL_MAX_BYTES', str(1024 * 1024), int)
        self.journal_backups = read('JOURNAL_BACKUPS', '2', int)
        if self.fast_seconds <= 0 or self.slow_seconds <= 0 or self.health_max_age <= 0:
            raise ValueError('Invalid interval settings')
        if not 0 < self.connections_warn_ratio <= self.connections_critical_ratio <= 1:
            raise ValueError('Invalid connection thresholds')
        if not 0 <= self.disk_critical_free_ratio <= self.disk_warn_free_ratio < 1:
            raise ValueError('Invalid disk thresholds')
        if min(self.persist_seconds, self.wal_persist_seconds, self.slow_persist_seconds,
               self.recovery_confirm_seconds, self.journal_backups) < 0 or self.journal_max_bytes <= 0:
            raise ValueError('Invalid persistence settings')

    def persist_window(self, name):
        if name == 'wal':
            return self.wal_persist_seconds
        if name == 'backup':
            return self.slow_persist_seconds
        return self.persist_seconds

    def longest_window(self):
        return max(self.persist_seconds, self.wal_persist_seconds, self.slow_persist_seconds,
                   self.recovery_confirm_seconds)


# --------------------------------------------------------------------------- #
# Check results
# --------------------------------------------------------------------------- #


class Check:
    """One named observation. ``details`` holds only numbers, booleans and
    short strings the monitor itself produced. ``prompt`` marks a degraded
    observation that must be reported without waiting for persistence."""

    def __init__(self, name, status, reason, observed_at, prompt=False, **details):
        if status not in SEVERITY:
            raise ValueError('Unknown status')
        self.name = name
        self.status = status
        self.reason = reason
        self.observed_at = observed_at
        self.prompt = bool(prompt)
        self.details = details

    def to_json(self):
        return {'status': self.status, 'reason': self.reason,
                'observed_at': self.observed_at.isoformat(), **self.details}


def worst(statuses):
    return max(statuses, key=lambda status: SEVERITY[status], default=OK)


def _fmt_age(seconds):
    if seconds is None:
        return 'unknown age'
    seconds = int(seconds)
    if seconds < 3600:
        return '%dm' % (seconds // 60)
    return '%dh%02dm' % (seconds // 3600, (seconds % 3600) // 60)


def _iso(when):
    return when.isoformat()


def _parse(text):
    if not text:
        return None
    try:
        when = datetime.datetime.fromisoformat(text)
    except (ValueError, TypeError):
        return None
    return when if when.tzinfo else when.replace(tzinfo=UTC)


# --------------------------------------------------------------------------- #
# Fast checks (SQL + filesystem)
# --------------------------------------------------------------------------- #


class Database:
    """Thin psycopg2 wrapper; the tests inject a fake with the same interface."""

    def __init__(self, settings):
        self.settings = settings

    def __enter__(self):
        import psycopg2
        self.errors = psycopg2.Error
        self.connection = psycopg2.connect(host=self.settings.socket_dir, user=self.settings.pg_user,
                                           dbname=self.settings.pg_dbname,
                                           connect_timeout=self.settings.sql_timeout,
                                           options='-c statement_timeout=%d000 -c default_transaction_read_only=on'
                                                   % self.settings.sql_timeout)
        self.connection.set_session(readonly=True, autocommit=True)
        return self

    def __exit__(self, *exc):
        self.connection.close()
        return False

    def one(self, sql):
        with self.connection.cursor() as cursor:
            cursor.execute(sql)
            return cursor.fetchone()

    def all(self, sql):
        with self.connection.cursor() as cursor:
            cursor.execute(sql)
            return cursor.fetchall()


SQL_ROLE = 'SELECT pg_is_in_recovery()'
SQL_CONNECTIONS = ("SELECT (SELECT count(*) FROM pg_stat_activity WHERE backend_type = 'client backend'), "
                   "current_setting('max_connections')::int")
SQL_ARCHIVER = ("SELECT current_setting('archive_mode'), "
                "EXTRACT(EPOCH FROM now() - last_archived_time), "
                "EXTRACT(EPOCH FROM now() - last_failed_time), "
                "last_failed_time IS NOT NULL AND (last_archived_time IS NULL OR last_failed_time > last_archived_time) "
                "FROM pg_stat_archiver")


def check_database(settings, database_factory, now):
    """Return the SQL-derived checks and the role ('primary', 'standby', None).
    The database must be a primary; one in recovery is reported critical."""
    try:
        with database_factory(settings) as db:
            in_recovery = bool(db.one(SQL_ROLE)[0])
            role = 'standby' if in_recovery else 'primary'
            if in_recovery:
                checks = [Check('sql', CRITICAL, 'in recovery, expected a primary', now, prompt=True, role=role)]
            else:
                checks = [Check('sql', OK, 'reachable', now, role=role)]
            used, maximum = db.one(SQL_CONNECTIONS)
            checks.append(connections_check(settings, int(used), int(maximum), now))
            if not in_recovery:
                checks.append(archiver_check(settings, db.one(SQL_ARCHIVER), now))
            return checks, role
    except Exception as error:  # psycopg2.Error or an unexpected driver problem
        # Only the exception class is kept: messages can quote hosts and SQL.
        checks = [Check('sql', CRITICAL, 'unreachable: ' + type(error).__name__, now, prompt=True, role=None)]
        return checks, None


def connections_check(settings, used, maximum, now):
    ratio = used / maximum if maximum else 1.0
    status = OK
    if ratio >= settings.connections_critical_ratio:
        status = CRITICAL
    elif ratio >= settings.connections_warn_ratio:
        status = WARNING
    return Check('connections', status, '%d of %d client connections' % (used, maximum), now,
                 prompt=status == CRITICAL, used=used, max=maximum, ratio=round(ratio, 3))


def archiver_check(settings, row, now):
    archive_mode, archived_age, failed_age, failing_now = row
    archived_age = None if archived_age is None else float(archived_age)
    failed_age = None if failed_age is None else float(failed_age)
    details = dict(archive_mode=archive_mode, last_archived_age_seconds=archived_age,
                   last_failed_age_seconds=failed_age, failing_now=bool(failing_now))
    if archive_mode != 'on':
        return Check('archiver', CRITICAL, 'archive_mode is ' + str(archive_mode), now, prompt=True, **details)
    if failing_now:
        # Held for PERSIST_SECONDS by the stabilizer: one failed archive-push
        # that succeeds on retry a minute later is not an incident.
        return Check('archiver', CRITICAL, 'archive_command failing; last failure %s ago'
                     % _fmt_age(failed_age), now, **details)
    if archived_age is None:
        # archive_mode on, nothing archived and nothing failed yet: fresh primary or a quiet
        # instance right after restart. Not a failure; the WAL-bytes check covers growth.
        return Check('archiver', OK, 'archiving on, no segment archived yet', now, **details)
    return Check('archiver', OK, 'archiving, last success %s ago' % _fmt_age(archived_age), now, **details)


def check_disk(settings, now, disk_usage=shutil.disk_usage):
    try:
        usage = disk_usage(str(settings.pgdata))
    except OSError:
        return Check('disk', UNKNOWN, 'PGDATA filesystem not readable', now)
    free_ratio = usage.free / usage.total if usage.total else 0.0
    details = dict(total_bytes=usage.total, free_bytes=usage.free, free_ratio=round(free_ratio, 3))
    if free_ratio < settings.disk_critical_free_ratio or usage.free < settings.disk_critical_free_bytes:
        status = CRITICAL
    elif free_ratio < settings.disk_warn_free_ratio:
        status = WARNING
    else:
        status = OK
    return Check('disk', status, '%.1f%% free' % (free_ratio * 100), now, prompt=status == CRITICAL, **details)


def wal_bytes(pgdata):
    """Total size of regular files directly under ``pg_wal`` (segments and
    ``archive_status`` are what grow when archiving stalls)."""
    total = 0
    def unreadable(error):
        raise error
    for root, _dirs, files in os.walk(str(pathlib.Path(pgdata) / 'pg_wal'), onerror=unreadable):
        for name in files:
            try:
                total += os.lstat(os.path.join(root, name)).st_size
            except FileNotFoundError:
                continue
    return total


def check_wal(settings, now, size=wal_bytes):
    if not (pathlib.Path(settings.pgdata) / 'pg_wal').is_dir():
        return Check('wal', UNKNOWN, 'pg_wal missing', now)
    try:
        total = size(settings.pgdata)
    except OSError:
        return Check('wal', UNKNOWN, 'pg_wal not readable', now)
    if total >= settings.wal_critical_bytes:
        status = CRITICAL
    elif total >= settings.wal_warn_bytes:
        status = WARNING
    else:
        status = OK
    return Check('wal', status, '%.2f GiB in pg_wal' % (total / GIB), now, prompt=status == CRITICAL, bytes=total)


# --------------------------------------------------------------------------- #
# Slow checks (pgBackRest info)
# --------------------------------------------------------------------------- #


def newest_backup(text, stanza):
    """(stop time of the newest successful backup, stanza status code) from
    ``pgbackrest info --output=json``. Raises ValueError on malformed input."""
    newest = None
    code = None
    for entry in json.loads(text):
        if entry.get('name') != stanza:
            continue
        code = entry.get('status', {}).get('code')
        for backup in entry.get('backup', []):
            if backup.get('error'):
                continue
            stop = backup.get('timestamp', {}).get('stop')
            if stop is None:
                continue
            when = datetime.datetime.fromtimestamp(int(stop), UTC)
            if newest is None or when > newest:
                newest = when
    if code is None:
        raise ValueError('stanza not present')
    return newest, int(code)


def backup_check(settings, code, output, now):
    """Turn a ``pgbackrest info`` exit code and raw output into a check.
    ``output`` is parsed and dropped; it is never logged or stored."""
    if code != 0:
        return Check('backup', UNKNOWN, 'pgbackrest info exited %d' % code, now, info_exit=code)
    try:
        newest, status_code = newest_backup(output.decode('utf-8', 'replace'), settings.stanza)
    except (ValueError, KeyError, TypeError, AttributeError):
        return Check('backup', UNKNOWN, 'pgbackrest info unparseable', now, info_exit=code)
    if status_code != 0:
        return Check('backup', CRITICAL, 'stanza status code %d' % status_code, now,
                     stanza_status=status_code)
    if newest is None:
        return Check('backup', CRITICAL, 'no successful backup in repository', now, stanza_status=0)
    age = (now - newest).total_seconds()
    limit = settings.backup_max_age_hours * 3600
    status = CRITICAL if age > limit else OK
    return Check('backup', status, 'newest backup %s ago' % _fmt_age(age), now, stanza_status=0,
                 newest_backup_at=newest.isoformat(), age_seconds=int(age))


# --------------------------------------------------------------------------- #
# Persistence, recovery confirmation and the transition journal
# --------------------------------------------------------------------------- #


class Journal:
    """Append-only JSON-lines file, rotated by size. Entries are the monitor's
    own status names, check names, reasons and timestamps: never raw output."""

    def __init__(self, path, max_bytes, backups):
        self.path = pathlib.Path(path)
        self.max_bytes = max_bytes
        self.backups = backups
        self.failed = False

    def write(self, **record):
        line = json.dumps(record, sort_keys=True) + '\n'
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            try:
                size = self.path.stat().st_size
            except FileNotFoundError:
                size = 0
            if size and size + len(line) > self.max_bytes:
                self.rotate()
            with open(self.path, 'a') as handle:
                handle.write(line)
            self.failed = False
        except OSError:
            if not self.failed:
                LOG.warning('Transition journal not writable')
            self.failed = True

    def rotate(self):
        if self.backups <= 0:
            self.path.unlink()
            return
        for index in range(self.backups, 0, -1):
            older = self.path.with_name('%s.%d' % (self.path.name, index))
            newer = self.path if index == 1 else self.path.with_name('%s.%d' % (self.path.name, index - 1))
            if newer.exists():
                os.replace(newer, older)


class Stabilizer:
    """Turns raw checks into reported checks with persistence for degradations
    and confirmation for improvements. ``entries`` (persisted) maps check name
    to reported/observed status and the timers behind a pending change."""

    def __init__(self, settings, entries, journal):
        self.settings = settings
        self.entries = entries
        self.journal = journal

    def apply(self, checks, now):
        reported = [self.stabilize(check, now) for check in checks]
        present = {check.name for check in checks}
        for name in [name for name in self.entries if name not in present]:
            del self.entries[name]  # the check no longer exists for this role
        return reported

    def stabilize(self, raw, now):
        entry = self.entries.get(raw.name)
        if entry is None:
            immediate = raw.prompt or self.settings.persist_window(raw.name) == 0
            initial = raw.status if raw.status == OK or immediate else OK
            entry = {'reported': initial, 'reported_since': _iso(now), 'observed': raw.status,
                     'observed_since': _iso(now), 'worse_since': None, 'better_since': None}
            self.entries[raw.name] = entry
            self.journal.write(at=_iso(now), check=raw.name, layer='observed', previous=None, status=raw.status,
                               reason=raw.reason)
            self.journal.write(at=_iso(now), check=raw.name, layer='reported', previous=None, status=initial,
                               reason=raw.reason)
        elif entry['observed'] != raw.status:
            self.journal.write(at=_iso(now), check=raw.name, layer='observed', previous=entry['observed'],
                               status=raw.status, reason=raw.reason)
            entry['observed'] = raw.status
            entry['observed_since'] = _iso(now)
            # Warning time must not count as confirmed OK time after a
            # critical incident. Every improvement needs its own full window.
            entry['better_since'] = None
        last_seen = _parse(entry.get('last_seen'))
        if last_seen is not None and (now - last_seen).total_seconds() > self.settings.health_max_age:
            entry['better_since'] = None
        entry['last_seen'] = _iso(now)
        reported = entry['reported']
        if SEVERITY[raw.status] > SEVERITY[reported]:
            entry['better_since'] = None
            since = _parse(entry.get('worse_since')) or now
            entry['worse_since'] = _iso(since)
            held = (now - since).total_seconds()
            if raw.prompt or held >= self.settings.persist_window(raw.name):
                return self.promote(raw, entry, now)
            return self.hold(raw, entry, 'unconfirmed', held)
        if SEVERITY[raw.status] < SEVERITY[reported]:
            entry['worse_since'] = None
            since = _parse(entry.get('better_since')) or now
            entry['better_since'] = _iso(since)
            held = (now - since).total_seconds()
            if held >= self.settings.recovery_confirm_seconds:
                return self.promote(raw, entry, now)
            return self.hold(raw, entry, 'recovering', held)
        entry['worse_since'] = entry['better_since'] = None
        return Check(raw.name, reported, raw.reason, raw.observed_at, prompt=raw.prompt,
                     observed_status=raw.status, reported_since=entry['reported_since'], **raw.details)

    def promote(self, raw, entry, now):
        self.journal.write(at=_iso(now), check=raw.name, layer='reported', previous=entry['reported'],
                           status=raw.status, reason=raw.reason)
        entry['reported'] = raw.status
        entry['reported_since'] = _iso(now)
        entry['worse_since'] = entry['better_since'] = None
        return Check(raw.name, raw.status, raw.reason, raw.observed_at, prompt=raw.prompt,
                     observed_status=raw.status, reported_since=entry['reported_since'], **raw.details)

    def hold(self, raw, entry, word, held):
        return Check(raw.name, entry['reported'], '%s [%s %s]' % (raw.reason, word, _fmt_age(held)),
                     raw.observed_at, prompt=raw.prompt, observed_status=raw.status,
                     reported_since=entry['reported_since'], **raw.details)

    def reset_timers(self):
        """After a long gap the pending-change timers are meaningless: a
        change must be confirmed again. Reported statuses are kept."""
        for entry in self.entries.values():
            entry['worse_since'] = entry['better_since'] = None


def load_state(path, now, settings):
    """Persisted monitor state or a fresh one. Malformed files start fresh;
    a stale file keeps reported statuses but drops the pending-change timers."""
    fresh = {'schema': 1, 'checks': {}, 'saved_at': None}
    try:
        data = json.loads(pathlib.Path(path).read_text())
        if not isinstance(data, dict) or not isinstance(data.get('checks'), dict):
            raise ValueError('bad shape')
        for entry in data['checks'].values():
            if not isinstance(entry, dict) or entry.get('reported') not in SEVERITY \
                    or entry.get('observed') not in SEVERITY:
                raise ValueError('bad entry')
    except OSError:
        return fresh
    except (ValueError, TypeError):
        LOG.warning('Monitor state unreadable; starting from an empty state')
        return fresh
    saved_at = _parse(data.get('saved_at'))
    if saved_at is None or (now - saved_at).total_seconds() > settings.health_max_age:
        Stabilizer(settings, data['checks'], None).reset_timers()
    return {'schema': 1, 'checks': data['checks'], 'saved_at': data.get('saved_at')}


# --------------------------------------------------------------------------- #
# Report
# --------------------------------------------------------------------------- #


def write_report(path, report):
    """Atomic, fsynced replace so the healthcheck never reads a partial file."""
    path = pathlib.Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + '.tmp')
    with open(tmp, 'w') as handle:
        json.dump(report, handle, sort_keys=True)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(tmp, path)
    try:
        fd = os.open(str(path.parent), os.O_RDONLY)
        try:
            os.fsync(fd)
        finally:
            os.close(fd)
    except OSError:
        pass


def evaluate_report(text, now, max_age):
    """Return (healthy, reason) for a health.json body. Warnings pass; only a
    stale, missing, malformed or critical report fails the container check."""
    try:
        report = json.loads(text)
        generated = datetime.datetime.fromisoformat(report['generated_at'])
        status = report['status']
    except (ValueError, KeyError, TypeError):
        return False, 'health report unparseable'
    if generated.tzinfo is None:
        generated = generated.replace(tzinfo=UTC)
    age = (now - generated).total_seconds()
    if age < -60 or age > max_age:
        return False, 'health report stale (%ds)' % age
    if status not in SEVERITY or status in (CRITICAL, UNKNOWN):
        failing = sorted(name for name, check in report.get('checks', {}).items()
                         if check.get('status') in (CRITICAL, UNKNOWN))
        return False, 'unhealthy checks: ' + ', '.join(failing)
    return True, status


def healthcheck(settings, clock=None):
    now = (clock or (lambda: datetime.datetime.now(UTC)))()
    try:
        text = settings.health_path.read_text()
    except OSError:
        print('health report missing')
        return 1
    healthy, reason = evaluate_report(text, now, settings.health_max_age)
    print(reason)
    return 0 if healthy else 1


# --------------------------------------------------------------------------- #
# Monitor loop
# --------------------------------------------------------------------------- #


class Monitor:
    def __init__(self, settings, database_factory=Database, popen=subprocess.Popen, clock=None,
                 disk_usage=shutil.disk_usage, wal_size=wal_bytes, sleep=None):
        self.settings = settings
        self.database_factory = database_factory
        self.popen = popen
        self.clock = clock or (lambda: datetime.datetime.now(UTC))
        self.disk_usage = disk_usage
        self.wal_size = wal_size
        self.stop = threading.Event()
        self._sleep = sleep or self.stop.wait
        self.child = None
        self.slow_checks = {}
        self.slow_due_at = None
        self.last_status = {}
        self.role = None
        self.journal = Journal(settings.journal_path, settings.journal_max_bytes, settings.journal_backups)
        self.state = load_state(settings.state_path, self.clock(), settings)
        self.stabilizer = Stabilizer(settings, self.state['checks'], self.journal)
        self.journal.write(at=_iso(self.clock()), event='start', node=settings.node_name,
                           resumed=bool(self.state['checks']))

    # -- pgBackRest --------------------------------------------------------- #

    def info_command(self):
        s = self.settings
        return [s.pgbackrest_binary, '--config=' + str(s.pgbackrest_config), '--stanza=' + s.stanza,
                '--log-level-console=off', '--log-level-file=off', '--output=json', 'info']

    def run_info(self):
        """(exit code, stdout bytes). Output is returned for parsing only."""
        if self.stop.is_set():
            return 143, b''
        self.child = self.popen(self.info_command(), stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        if self.stop.is_set():
            self.request_stop()
        try:
            try:
                output, _ = self.child.communicate(timeout=self.settings.info_timeout)
            except subprocess.TimeoutExpired:
                self.child.kill()
                self.child.communicate()
                return 124, b''
            return self.child.returncode, output or b''
        finally:
            self.child = None

    # -- ticks --------------------------------------------------------------- #

    def fast_tick(self, now):
        checks, role = check_database(self.settings, self.database_factory, now)
        if role != self.role:
            LOG.info('Role: %s', role or 'unknown')
            self.journal.write(at=_iso(now), event='role', role=role)
            self.role = role
        checks.append(check_disk(self.settings, now, self.disk_usage))
        checks.append(check_wal(self.settings, now, self.wal_size))
        return checks

    def slow_tick(self, now):
        checks = []
        code, output = self.run_info()
        checks.append(backup_check(self.settings, code, output, now))
        del output  # parsed above; never logged or stored
        return checks

    def tick(self):
        now = self.clock()
        observed = self.fast_tick(now)
        if self.slow_due_at is None or now >= self.slow_due_at:
            self.slow_due_at = now + datetime.timedelta(seconds=self.settings.slow_seconds)
            for check in self.slow_tick(now):
                self.slow_checks[check.name] = check
        observed.extend(self.slow_checks.values())
        reported = self.stabilizer.apply(observed, now)
        self.log_transitions(reported)
        report = self.build_report(reported, observed, now)
        write_report(self.settings.health_path, report)
        self.save_state(now)
        return report

    def save_state(self, now):
        self.state['saved_at'] = _iso(now)
        write_report(self.settings.state_path, self.state)

    def log_transitions(self, checks):
        for check in checks:
            previous = self.last_status.get(check.name)
            if previous == check.status:
                continue
            self.last_status[check.name] = check.status
            level = {OK: logging.INFO, WARNING: logging.WARNING, UNKNOWN: logging.WARNING,
                     CRITICAL: logging.ERROR}[check.status]
            LOG.log(level, 'Check %s: %s -> %s (%s)', check.name, previous or 'new', check.status, check.reason)

    def build_report(self, checks, observed, now):
        return {'schema': 1, 'node': self.settings.node_name, 'generated_at': now.isoformat(),
                'role': self.role, 'status': worst(check.status for check in checks),
                'observed_status': worst(check.status for check in observed),
                'checks': {check.name: check.to_json() for check in checks}}

    # -- lifecycle ---------------------------------------------------------- #

    def request_stop(self, *_):
        self.stop.set()
        child = self.child
        if child is not None and child.poll() is None:
            child.terminate()

    def loop(self):
        LOG.info('Monitoring %s every %ss (backups every %ss)', self.settings.node_name,
                 self.settings.fast_seconds, self.settings.slow_seconds)
        while not self.stop.is_set():
            try:
                self.tick()
            except Exception as error:  # keep the sidecar alive; details are not secrets
                LOG.error('Tick failed: %s', type(error).__name__)
            self._sleep(float(self.settings.fast_seconds))
        LOG.info('Stopped')


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    logging.basicConfig(level=logging.INFO, stream=sys.stdout,
                        format='%(asctime)sZ %(levelname)s %(message)s')
    logging.Formatter.converter = __import__('time').gmtime
    settings = Settings()
    if argv == ['--healthcheck']:
        return healthcheck(settings)
    if argv:
        print('usage: pointfinder-monitor [--healthcheck]')
        return 2
    monitor = Monitor(settings)
    signal.signal(signal.SIGTERM, monitor.request_stop)
    signal.signal(signal.SIGINT, monitor.request_stop)
    monitor.loop()
    return 0


if __name__ == '__main__':
    sys.exit(main())

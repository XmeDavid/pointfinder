FROM postgres@sha256:f1c3376c26f2609ab9f29f71f824103fe2fcd8ee0346485cb6122a4f93df6f94
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && echo 'deb [signed-by=/usr/local/share/keyrings/postgres.gpg.asc] https://apt-archive.postgresql.org/pub/repos/apt trixie-pgdg-archive main' > /etc/apt/sources.list.d/pgdg-archive.list \
    && apt-get update -o APT::Update::Error-Mode=any && apt-get install -y --no-install-recommends pgbackrest=2.59.1-1.pgdg13+1 python3-psycopg2 \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o postgres -g postgres -m 0750 /var/log/pgbackrest /var/spool/pgbackrest /var/lib/pgbackrest-runner \
    && install -d -o postgres -g postgres -m 0700 /run/pgbackrest /state /monitor-state
COPY postgres/postgresql.conf postgres/pg_hba.conf /etc/pointfinder/
COPY postgres/start.sh /opt/pointfinder/start.sh
COPY pgbackrest/runner.py monitoring/monitor.py alerting/alert_pusher.py /opt/pointfinder/

#!/bin/sh
set -eu
export LC_ALL=C
data=/var/lib/postgresql/data
[ "$(cat "$data/PG_VERSION")" = 16 ]
[ ! -e "$data/standby.signal" ] && [ ! -e "$data/recovery.signal" ] || exit 1
control=$(pg_controldata "$data")
identifier=$(printf '%s\n' "$control" | awk -F ': *' '$1 == "Database system identifier" { print $2 }')
[ "$identifier" = 7605372262247206949 ] || { echo 'Unexpected production database identity' >&2; exit 1; }
exec postgres -D "$data" -c config_file=/etc/pointfinder/postgresql.conf

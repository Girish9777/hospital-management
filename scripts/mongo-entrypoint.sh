#!/bin/bash
set -euo pipefail

# Persist the replica-set authentication key independently of database records.
keyfile=/data/configdb/replica-set.key
if [ ! -s "$keyfile" ]; then
  umask 077
  head -c 756 /dev/urandom | base64 | tr -d '\n' > "$keyfile"
fi
chown mongodb:mongodb "$keyfile"
chmod 400 "$keyfile"
exec /usr/local/bin/docker-entrypoint.sh "$@"

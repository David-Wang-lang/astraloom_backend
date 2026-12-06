#!/bin/sh
# Dump the careers database. Run on the VPS, or anywhere DATABASE_URL points at the database you mean to back up.
set -eu
out_dir="${BACKUP_DIR:-./backups}"
mkdir -p "$out_dir"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$out_dir/astraloom-$stamp.dump"
pg_dump --format=custom --no-owner --file "$file" "$DATABASE_URL"
find "$out_dir" -name 'astraloom-*.dump' -mtime +14 -delete
echo "Wrote $file"

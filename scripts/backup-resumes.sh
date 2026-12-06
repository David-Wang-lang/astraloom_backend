#!/bin/sh
# Archive the private resume directory. Does not put resumes in the git repository.
set -eu
source_dir="${RESUME_STORAGE_PATH:-./storage/resumes}"
out_dir="${BACKUP_DIR:-./backups}"
mkdir -p "$out_dir"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$out_dir/resumes-$stamp.tar.gz"
tar -czf "$file" -C "$(dirname "$source_dir")" "$(basename "$source_dir")"
find "$out_dir" -name 'resumes-*.tar.gz' -mtime +14 -delete
echo "Wrote $file"

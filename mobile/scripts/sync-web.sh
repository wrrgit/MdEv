#!/bin/sh
# Sync mobile/web/dist to both native resource directories.
# POSIX sh. Paths are resolved relative to this script, so it can be run
# from any working directory.
# Usage: sh mobile/scripts/sync-web.sh

set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
MOBILE_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
SRC_DIR="$MOBILE_DIR/web/dist"

if [ ! -d "$SRC_DIR" ]; then
    echo "Error: $SRC_DIR not found." >&2
    echo "Run 'npm run build' in mobile/web first." >&2
    exit 1
fi

cleanup() {
    if [ -n "${backup:-}" ] && [ -f "$backup" ]; then
        rm -f "$backup"
    fi
}
trap cleanup 0 1 2 3 15

sync_to() {
    target=$1
    mkdir -p "$target"

    # Keep README.txt while removing all other old H5 files.
    backup=
    if [ -f "$target/README.txt" ]; then
        backup="$target/../.mdev_readme_backup_$$"
        cp -p "$target/README.txt" "$backup"
    fi

    find "$target" -mindepth 1 -maxdepth 1 ! -name README.txt -exec rm -rf -- {} +

    # Trailing /. copies directory contents (including hidden files).
    cp -R "$SRC_DIR"/. "$target"/

    if [ -n "$backup" ] && [ -f "$backup" ]; then
        cp -p "$backup" "$target/README.txt"
        rm -f "$backup"
        backup=
    fi

    echo "Synced: $target"
}

sync_to "$MOBILE_DIR/android/app/src/main/assets"
sync_to "$MOBILE_DIR/harmony/entry/src/main/resources/rawfile"

echo "Done."

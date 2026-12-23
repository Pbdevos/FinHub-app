#!/usr/bin/env bash
set -euo pipefail

if [ -n "${FINHUB_CONFIG:-}" ]; then
  . "$FINHUB_CONFIG"
fi

: "${FINHUB_REPO:?Stel FINHUB_REPO in}"
: "${FINHUB_APP_DIR:?Stel FINHUB_APP_DIR in}"
: "${FINHUB_CONTAINER:?Stel FINHUB_CONTAINER in}"
FINHUB_BRANCH="${FINHUB_BRANCH:-main}"
FINHUB_DATA_DIR="${FINHUB_DATA_DIR:-${FINHUB_APP_DIR%/}/data}"
FINHUB_BACKUP_DIR="${FINHUB_BACKUP_DIR:-${FINHUB_APP_DIR%/}-backups}"
GIT_BIN="${FINHUB_GIT_BIN:-git}"
DOCKER_BIN="${FINHUB_DOCKER_BIN:-/usr/bin/docker}"
DOCKER_IMAGE="${FINHUB_DOCKER_IMAGE:-node:22-alpine}"
FLOCK_BIN="${FINHUB_FLOCK_BIN:-flock}"

log() {
  printf '%s %s\n' "$(date -Is)" "$*"
}

for path_value in "$FINHUB_APP_DIR" "$FINHUB_DATA_DIR" "$FINHUB_BACKUP_DIR"; do
  case "$path_value" in
    /*) ;;
    *) log "Paden moeten absoluut zijn: $path_value"; exit 2 ;;
  esac
done

app_prefix="${FINHUB_APP_DIR%/}/"
case "${FINHUB_BACKUP_DIR%/}/" in
  "$app_prefix"*) log "FINHUB_BACKUP_DIR moet buiten FINHUB_APP_DIR staan"; exit 2 ;;
esac

for command_name in "$GIT_BIN" "$DOCKER_BIN" "$FLOCK_BIN"; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    log "Verplicht programma ontbreekt: $command_name"
    exit 2
  fi
done

mkdir -p "$FINHUB_APP_DIR" "$FINHUB_DATA_DIR" "$FINHUB_BACKUP_DIR"
exec 9>"$FINHUB_DATA_DIR/.update.lock"
if ! "$FLOCK_BIN" -n 9; then
  exit 0
fi

WORK_DIR=""
cleanup() {
  if [ -n "$WORK_DIR" ] && [ -d "$WORK_DIR" ]; then
    rm -rf -- "$WORK_DIR"
  fi
}
trap cleanup EXIT
WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/finhub-update.XXXXXX")"

backup_app() {
  local destination="${FINHUB_BACKUP_DIR%/}/$(date +%Y%m%d-%H%M%S)-$$"
  mkdir -p "$destination"
  cp -a "$FINHUB_APP_DIR" "$destination/app"
  if "$GIT_BIN" -C "$FINHUB_APP_DIR" rev-parse HEAD >/dev/null 2>&1; then
    "$GIT_BIN" -C "$FINHUB_APP_DIR" rev-parse HEAD >"$destination/commit.txt"
  fi
  log "Back-up gemaakt in $destination"
}

migrate_legacy() {
  local migrator="$1"
  if [ ! -f "$FINHUB_DATA_DIR/config.json" ] && [ -f "$FINHUB_APP_DIR/public/index.html" ] && grep -q 'const KIDS =' "$FINHUB_APP_DIR/public/index.html"; then
    "$DOCKER_BIN" run --rm --pull never --network none \
      --volume "${FINHUB_APP_DIR}:/legacy:ro" \
      --volume "${FINHUB_DATA_DIR}:/data" \
      --volume "${migrator}:/migrate-config.js:ro" \
      "$DOCKER_IMAGE" \
      node /migrate-config.js /legacy/public/index.html /data
  fi
}

restart_container() {
  local commit="$1"
  if ! "$DOCKER_BIN" restart "$FINHUB_CONTAINER"; then
    log "Docker-herstart mislukt; de nieuwe commit wordt later opnieuw geprobeerd"
    return 1
  fi
  printf '%s\n' "$commit" >"$FINHUB_DATA_DIR/.last-deployed-commit.tmp"
  mv "$FINHUB_DATA_DIR/.last-deployed-commit.tmp" "$FINHUB_DATA_DIR/.last-deployed-commit"
  log "Update en herstart geslaagd voor $commit"
}

if [ ! -d "$FINHUB_APP_DIR/.git" ]; then
  "$GIT_BIN" clone --quiet --branch "$FINHUB_BRANCH" --single-branch "$FINHUB_REPO" "$WORK_DIR/repo"
  new_commit="$("$GIT_BIN" -C "$WORK_DIR/repo" rev-parse HEAD)"
  backup_app
  migrate_legacy "$WORK_DIR/repo/scripts/migrate-config.js"
  cp -a "$WORK_DIR/repo/." "$FINHUB_APP_DIR/"
  restart_container "$new_commit"
  exit 0
fi

"$GIT_BIN" -C "$FINHUB_APP_DIR" fetch --quiet --no-tags "$FINHUB_REPO" "$FINHUB_BRANCH"
new_commit="$("$GIT_BIN" -C "$FINHUB_APP_DIR" rev-parse FETCH_HEAD)"
current_commit="$("$GIT_BIN" -C "$FINHUB_APP_DIR" rev-parse HEAD)"
last_deployed=""
if [ -f "$FINHUB_DATA_DIR/.last-deployed-commit" ]; then
  last_deployed="$(cat "$FINHUB_DATA_DIR/.last-deployed-commit")"
fi

if [ "$current_commit" = "$new_commit" ] && [ "$last_deployed" = "$new_commit" ]; then
  exit 0
fi

if [ "$current_commit" != "$new_commit" ]; then
  if [ "$last_deployed" = "$new_commit" ]; then
    log "Lokale HEAD wijkt af van de al gedeployde remote commit; update gestopt"
    exit 1
  fi
  backup_app
  if [ ! -f "$FINHUB_DATA_DIR/config.json" ] && [ -f "$FINHUB_APP_DIR/public/index.html" ] && grep -q 'const KIDS =' "$FINHUB_APP_DIR/public/index.html"; then
    "$GIT_BIN" -C "$FINHUB_APP_DIR" show FETCH_HEAD:scripts/migrate-config.js >"$WORK_DIR/migrate-config.js"
    migrate_legacy "$WORK_DIR/migrate-config.js"
  fi
  "$GIT_BIN" -C "$FINHUB_APP_DIR" merge --ff-only FETCH_HEAD
fi

restart_container "$new_commit"

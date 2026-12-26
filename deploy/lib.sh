# shellcheck shell=bash
# Fonctions communes aux scripts de ce dossier.
set -euo pipefail

DEPLOY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(dirname "$DEPLOY")"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/angle-mort}"
export DEPLOY REPO BACKUP_DIR

say() { printf '\n==> %s\n' "$*"; }
die() { printf '\nErreur : %s\n' "$*" >&2; exit 1; }
need_root() { [ "$(id -u)" -eq 0 ] || die "lancez cette commande avec sudo."; }
need_env() { [ -f "$DEPLOY/.env" ] || die "deploy/.env est absent. Lancez d'abord : sudo deploy/install.sh"; }
compose() { docker compose -f "$DEPLOY/compose.yml" "$@"; }

# Attend que le jeu réponde (3 minutes au plus). Abandonne plus tôt s'il s'arrête en boucle.
wait_healthy() {
  local health='' restarts='' _
  for _ in $(seq 1 90); do
    read -r health restarts < <(docker inspect --format '{{.State.Health.Status}} {{.RestartCount}}' "$(compose ps -aq app)" 2>/dev/null || echo 'absent 0') || true
    [ "$health" = healthy ] && return 0
    [ "${restarts:-0}" -ge 4 ] && return 1
    sleep 2
  done
  return 1
}

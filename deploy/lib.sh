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
# Attend un « oui » au clavier. Sans questions : CONFIRM=oui devant la commande.
confirm() {
  local answer=''
  [ "${CONFIRM:-}" = oui ] && return 0
  read -rp "Tapez oui pour continuer : " answer || true
  [ "$answer" = oui ] || die "abandon, rien n'a changé."
}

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

# ─── Versions du jeu ─────────────────────────────────────────────────────────────────────────────
# Ce qui fait une version : ses fichiers et ses réglages. Le numéro de révision, une simple étiquette, ne compte pas.
fingerprint() { docker image inspect --format '{{json .RootFS.Layers}} {{json .Config}}' "$1" | sed 's/"Labels":{[^}]*}//'; }

# Construit la nouvelle version pendant que l'ancienne tourne. À faire suivre de switch_version.
# Une construction prend l'étiquette « latest » à l'image en service, et Docker supprime une image sans étiquette même si un
# conteneur l'utilise : on lui en donne une autre d'abord, sinon aucun retour arrière n'est possible.
# IN_SERVICE décrit ensuite la version remplacée : none (première installation), lost (son image n'existe plus),
# same (rien de neuf), good, ou broken (elle ne marchait déjà pas).
build_version() {
  local container image='' status='' health='' restarts=''
  IN_SERVICE=none
  container="$(compose ps -aq app)"
  if [ -n "$container" ]; then
    read -r image status health restarts < <(docker inspect --format '{{.Image}} {{.State.Status}} {{with .State.Health}}{{.Status}}{{else}}none{{end}} {{.RestartCount}}' "$container")
    # « exited » : arrêté par quelqu'un. Un jeu qui plante est relancé sans fin (« restarting »).
    case "$status $health $restarts" in *' healthy '* | 'exited '* | 'running starting 0') IN_SERVICE=good ;; *) IN_SERVICE=broken ;; esac
    if ! docker tag "$image" angle-mort:en-service 2>/dev/null; then
      IN_SERVICE=lost
      printf '\nAttention : Docker a déjà supprimé l'\''image de la version en service. Le jeu tourne, mais si la nouvelle\nversion ne démarre pas, il sera impossible de remettre l'\''ancienne : le jeu restera arrêté.\n'
      confirm
    fi
  fi
  compose build --pull app
  if [[ "$IN_SERVICE" = good || "$IN_SERVICE" = broken ]] && [ "$(fingerprint angle-mort:en-service)" = "$(fingerprint angle-mort:latest)" ]; then
    # Même jeu, reconstruit : on garde l'image en service, pour que le conteneur et « latest » désignent toujours la même.
    docker tag angle-mort:en-service angle-mort:latest
    IN_SERVICE=same
  fi
}

# Démarre la version construite. Si elle ne répond pas, remet celle d'avant.
switch_version() {
  if compose up -d --remove-orphans && wait_healthy; then
    # Pour rollback.sh : la dernière version qui marchait, jamais une version en panne.
    [ "$IN_SERVICE" != good ] || docker tag angle-mort:en-service angle-mort:previous
    docker rmi angle-mort:en-service >/dev/null 2>&1 || true
    docker image prune -f --filter 'label=org.opencontainers.image.title=Angle Mort' >/dev/null
    return 0
  fi
  compose logs --tail 40 app
  case "$IN_SERVICE" in
    good) ;;
    broken) die "la nouvelle version ne démarre pas (journal ci-dessus), et celle d'avant ne marchait déjà pas. « sudo deploy/rollback.sh » remet la dernière qui marchait, s'il en reste une." ;;
    *) die "le jeu ne démarre pas. Les dernières lignes de son journal sont ci-dessus." ;;
  esac
  say "La nouvelle version ne démarre pas : retour à la précédente"
  docker tag angle-mort:en-service angle-mort:latest
  compose up -d --no-build
  wait_healthy || die "l'ancienne version ne démarre pas non plus. Voir docs/DEPLOIEMENT.md, « Retour arrière »."
  die "changement de version annulé, l'ancienne est de nouveau en ligne. Le journal de l'échec est plus haut."
}

# ─── nginx et tâches programmées ─────────────────────────────────────────────────────────────────
SITE=/etc/nginx/sites-available/angle-mort.conf
# nginx lit ces liens par ordre alphabétique, et le premier site répond aux noms que personne ne déclare.
# « zz- » place le jeu en dernier : un autre site du VPS garde ce rôle.
SITE_LINK=/etc/nginx/sites-enabled/zz-angle-mort.conf
UNITS=(angle-mort-backup.service angle-mort-backup.timer)

from_env() { sed -n "s/^$1=//p" "$DEPLOY/.env" | tail -n 1 | sed "s/^['\"]//; s/['\"]\$//"; }
# Domaine et port, d'après deploy/.env.
read_address() {
  DOMAIN="$(from_env PUBLIC_URL)"; DOMAIN="${DOMAIN#https://}"; DOMAIN="${DOMAIN%/}"
  APP_PORT="$(from_env APP_PORT)"; APP_PORT="${APP_PORT:-3000}"
  if [ -z "$DOMAIN" ] || [ "$DOMAIN" = jeu.example.com ]; then die "PUBLIC_URL n'est pas rempli dans deploy/.env."; fi
}
render_site() {
  local edits=(-e "s/__DOMAIN__/$DOMAIN/g" -e "s/__PORT__/$APP_PORT/g")
  [ -e /proc/net/if_inet6 ] || edits+=(-e '/listen \[::\]/d') # IPv6 désactivé sur cette machine
  sed "${edits[@]}" "$1"
}
render_unit() { sed "s|__DEPLOY__|$DEPLOY|g" "$DEPLOY/systemd/$1"; }
# Vrai si ce qui est installé sur la machine correspond à cette version du jeu et à deploy/.env.
system_is_current() {
  local unit
  read_address
  render_site "$DEPLOY/nginx/angle-mort.conf" | cmp -s - "$SITE" || return 1
  cmp -s "$DEPLOY/nginx/angle-mort-cache.conf" /etc/nginx/angle-mort-cache.conf || return 1
  [ -L "$SITE_LINK" ] || return 1
  for unit in "${UNITS[@]}"; do render_unit "$unit" | cmp -s - "/etc/systemd/system/$unit" || return 1; done
}

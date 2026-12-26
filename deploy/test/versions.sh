#!/usr/bin/env bash
# Essai des changements de version, des sauvegardes et de la restauration, avec le vrai Docker.
# À lancer sur une machine d'essai où le jeu est déjà démarré (docker compose up -d) : la base et les images y sont remplacées.
#   sudo ESSAI=oui deploy/test/versions.sh
BACKUP_DIR="$(mktemp -d)"
# shellcheck source=lib.sh
. "$(dirname "$0")/../lib.sh"
need_root; need_env
[ "${ESSAI:-}" = oui ] || die "ce script abîme l'installation en place. Sur une machine d'essai : sudo ESSAI=oui $0"

failures=0
check() { # check "ce qui doit être vrai" commande...
  local what="$1"; shift
  if "$@" >/dev/null 2>&1; then echo "OK     $what"; else echo "ÉCHEC  $what"; failures=$((failures + 1)); fi
}
not() { ! "$@"; }
container() { compose ps -aq app; }
running() { docker inspect --format '{{.Image}}' "$(container)"; }
id_of() { docker image inspect --format '{{.Id}}' "$1"; }
# runs X [previous] : le jeu tourne sur la version X, « latest » la désigne, et l'image précédente est bien celle donnée.
is_running() { [ "$(docker exec "$(container)" printenv ESSAI)" = "$1" ] && docker image inspect "$(running)" && [ "$(running)" = "$(id_of angle-mort:latest)" ] && wait_healthy; }
previous_is() { [ "$(docker run --rm --entrypoint printenv angle-mort:previous ESSAI)" = "$1" ]; }
# change "lignes de Dockerfile" : ce que font install.sh et update.sh, avec une variante du jeu au lieu d'une vraie construction.
change() {
  VARIANT="$1" bash -c '. "$1"
    compose() {
      if [ "$1" != build ]; then docker compose -f "$DEPLOY/compose.yml" "$@"; return; fi
      printf "FROM angle-mort:essai\n%s\n" "$VARIANT" | docker build -q -t angle-mort:latest - >/dev/null
    }
    build_version
    switch_version' _ "$DEPLOY/lib.sh" > "$BACKUP_DIR/journal" 2>&1 < /dev/null
}

wait_healthy || die "le jeu doit déjà tourner."
docker tag "$(running)" angle-mort:essai
docker rmi angle-mort:previous >/dev/null 2>&1 || true

echo '--- Versions'
check "nouvelle version : en ligne" change 'ENV ESSAI=1'
check "elle tourne" is_running 1
before="$(container)"
check "reconstruction sans changement (install.sh relancé)" change $'ENV ESSAI=1\nLABEL org.opencontainers.image.revision=autre'
check "le jeu n'a pas redémarré" [ "$(container)" = "$before" ]
check "son image existe toujours" is_running 1
check "version suivante : en ligne" change 'ENV ESSAI=2'
check "elle tourne, la précédente est gardée" eval 'is_running 2 && previous_is 1'
check "version en panne : refusée" not change $'ENV ESSAI=3\nCMD ["false"]'
check "retour automatique à celle d'avant" eval 'is_running 2 && previous_is 1'
check "retour arrière demandé" "$DEPLOY/rollback.sh"
check "la précédente tourne" eval 'is_running 1 && previous_is 2'
check "retour arrière annulé" "$DEPLOY/rollback.sh"
check "la suivante tourne de nouveau" eval 'is_running 2 && previous_is 1'

# Une version en panne est en service (installée malgré tout) : la réparer ne doit pas en faire la version « précédente ».
printf 'FROM angle-mort:essai\nENV ESSAI=4\nCMD ["false"]\n' | docker build -q -t angle-mort:latest - >/dev/null
compose up -d >/dev/null 2>&1; sleep 3
check "réparation d'une version en panne" change 'ENV ESSAI=5'
check "la version en panne n'est pas gardée comme précédente" eval 'is_running 5 && previous_is 1'

# Image en service supprimée par une construction faite à la main (Docker 29 neuf ; les anciens stockages la gardent).
printf 'FROM angle-mort:essai\nENV ESSAI=6\n' | docker build -q -t angle-mort:latest - >/dev/null
if ! docker image inspect "$(running)" >/dev/null 2>&1; then
  before="$(container)"
  check "image en service perdue : rien ne change sans accord" not change 'ENV ESSAI=7'
  check "le jeu tourne toujours" [ "$(container)" = "$before" ]
  check "avec accord : nouvelle version en ligne" env CONFIRM=oui bash -c "$(declare -f change); DEPLOY='$DEPLOY' BACKUP_DIR='$BACKUP_DIR'; change 'ENV ESSAI=7'"
  check "elle tourne" is_running 7
fi

echo '--- Base'
sql() { compose exec -T db psql -v ON_ERROR_STOP=1 -qAt -U angle_mort -d angle_mort -c "$1"; }
holds() { [ "$(sql 'SELECT n FROM essai')" = "$1" ] && wait_healthy; }
sql 'DROP TABLE IF EXISTS essai; CREATE TABLE essai AS SELECT 1 AS n'
# shellcheck disable=SC2016 # développé par le bash lancé ici, pas par ce script
check "deux sauvegardes à la fois" bash -c '"$1/backup.sh" un & a=$!; "$1/backup.sh" deux && wait "$a"' _ "$DEPLOY"
file="$(find "$BACKUP_DIR" -name '*-un.dump')"
sql 'UPDATE essai SET n = 2'
sql 'SELECT pg_sleep(120)' >/dev/null 2>&1 &
sleep 1
check "restauration, malgré une session oubliée sur la base" env CONFIRM=oui "$DEPLOY/restore.sh" "$file"
check "les données sont celles de la sauvegarde" holds 1
sql 'UPDATE essai SET n = 3'
# Un échange impossible : la place de l'ancienne base est prise par une base que PostgreSQL refuse de supprimer.
sql 'CREATE DATABASE angle_mort_old IS_TEMPLATE true'
check "échange impossible : la restauration s'arrête" not env CONFIRM=oui "$DEPLOY/restore.sh" "$file"
check "le jeu est relancé, sur la base d'avant" holds 3
sql 'ALTER DATABASE angle_mort_old IS_TEMPLATE false'
check "la même restauration passe ensuite" env CONFIRM=oui "$DEPLOY/restore.sh" "$file"
sql 'DROP TABLE essai'

[ "$failures" -eq 0 ] || die "$failures vérification(s) en échec. Dernier changement de version : $BACKUP_DIR/journal"
rm -rf "$BACKUP_DIR"

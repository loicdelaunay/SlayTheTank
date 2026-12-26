#!/usr/bin/env bash
# Remplace la base par une sauvegarde. La sauvegarde est d'abord chargée à part : si elle est abîmée, rien ne change.
# Usage : sudo deploy/restore.sh /var/backups/angle-mort/<fichier>.dump
. "$(dirname "$0")/lib.sh"
need_root; need_env

file="${1:-}"
if [ ! -f "$file" ]; then
  echo "Sauvegardes disponibles, de la plus récente à la plus ancienne :"
  find "$BACKUP_DIR" -maxdepth 1 -name '*.dump' 2>/dev/null | sort -r
  die "indiquez le fichier à restaurer : sudo deploy/restore.sh <fichier>"
fi
echo "La base actuelle va être remplacée par $file."
echo "Tout ce qui a été joué depuis cette sauvegarde sera perdu."
confirm

sql() { compose exec -T -e PGOPTIONS='-c client_min_messages=warning' db psql -v ON_ERROR_STOP=1 -q -U angle_mort -d postgres -c "$1"; }
compose up -d --wait db

say "Chargement de la sauvegarde dans une base à part"
sql 'DROP DATABASE IF EXISTS angle_mort_new WITH (FORCE)'
sql 'CREATE DATABASE angle_mort_new'
if ! compose exec -T db pg_restore -U angle_mort -d angle_mort_new --no-owner --exit-on-error --single-transaction < "$file"; then
  sql 'DROP DATABASE IF EXISTS angle_mort_new WITH (FORCE)'
  die "cette sauvegarde est illisible. La base actuelle n'a pas été touchée."
fi

say "Sauvegarde de la base actuelle, par sécurité"
"$DEPLOY/backup.sh" avant-restauration

say "Échange des bases"
# Le jeu est arrêté pendant l'échange. S'il échoue ou si on l'interrompt, on relance le jeu sur la base d'avant.
resume() {
  trap - EXIT
  printf "\nL'échange n'a pas abouti (message ci-dessus). Votre base n'a pas changé ; le jeu redémarre avec elle.\n" >&2
  if compose up -d && wait_healthy; then die "restauration annulée, le jeu est de nouveau en ligne. Vous pouvez relancer cette commande."; fi
  die "restauration annulée, et le jeu ne redémarre pas. Relancez-le : sudo docker compose -f $DEPLOY/compose.yml up -d"
}
trap resume EXIT
compose stop app
sql 'DROP DATABASE IF EXISTS angle_mort_old WITH (FORCE)'
# PostgreSQL refuse de renommer une base où quelqu'un est connecté (psql oublié dans un terminal) : on ferme ces connexions.
# Une seule transaction : les deux noms changent ensemble, ou aucun.
sql "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname IN ('angle_mort', 'angle_mort_new') AND pid <> pg_backend_pid();
  ALTER DATABASE angle_mort RENAME TO angle_mort_old;
  ALTER DATABASE angle_mort_new RENAME TO angle_mort;" > /dev/null
trap - EXIT
compose up -d
wait_healthy || { compose logs --tail 40 app; die "le jeu ne redémarre pas (journal ci-dessus). L'ancienne base est gardée sous le nom angle_mort_old."; }
sql 'DROP DATABASE IF EXISTS angle_mort_old WITH (FORCE)'
say "Restauration terminée."

#!/usr/bin/env bash
# Sauvegarde la base dans /var/backups/angle-mort, puis fait le ménage :
# les 14 dernières sauvegardes sont gardées, plus une par semaine pendant 8 semaines.
# Usage : sudo deploy/backup.sh [étiquette]
. "$(dirname "$0")/lib.sh"
need_root; need_env

label="${1:-}"
[[ "$label" =~ ^[a-z0-9-]*$ ]] || die "étiquette invalide (minuscules, chiffres et tirets)."
umask 077
mkdir -p "$BACKUP_DIR"
# Une seule sauvegarde à la fois (celle de la nuit et une autre à la main) : la suivante attend son tour.
exec 9> "$BACKUP_DIR/.verrou"
flock 9
stamp="$(date +%Y%m%d-%H%M%S)${label:+-$label}"
file="$BACKUP_DIR/angle-mort-$stamp.dump"
partial="$BACKUP_DIR/en-cours.part"

compose exec -T db pg_dump -U angle_mort -d angle_mort --format=custom > "$partial"
# Une sauvegarde illisible ne vaut rien : on la relit avant de la garder.
[[ "$(compose exec -T db pg_restore --list < "$partial")" == *"TABLE DATA"* ]] || die "la sauvegarde produite est vide ou illisible ($partial)."
mv "$partial" "$file"

# Des plus récentes aux plus anciennes : le nom commence par la date, l'ordre alphabétique suffit.
mapfile -t stamps < <(find "$BACKUP_DIR" -maxdepth 1 -type f -name 'angle-mort-*.dump' -printf '%f\n' | sed 's/^angle-mort-//; s/\.dump$//' | sort -r)
weeks=' '; kept_weeks=0
for old in "${stamps[@]:14}"; do
  week="$(date -d "${old:0:8}" +%G-%V)"
  if [[ "$weeks" != *" $week "* ]] && [ "$kept_weeks" -lt 8 ]; then
    weeks+="$week "; kept_weeks=$((kept_weeks + 1))
  else
    rm -f -- "${BACKUP_DIR:?}/angle-mort-${old:?}.dump"
  fi
done
echo "Sauvegarde faite : $file ($(du -h "$file" | cut -f1))"

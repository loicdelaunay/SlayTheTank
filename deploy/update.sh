#!/usr/bin/env bash
# Met le jeu à jour. La nouvelle version est construite pendant que l'ancienne tourne ; la coupure dure quelques secondes
# et les parties en cours reprennent où elles en étaient. En cas d'échec, l'ancienne version revient toute seule.
. "$(dirname "$0")/lib.sh"
need_root; need_env

say "Récupération de la dernière version"
owner="$(stat -c %U "$REPO/.git")"
runuser -u "$owner" -- git -C "$REPO" pull --ff-only || die "git n'a pas pu avancer. Des fichiers ont-ils été modifiés à la main ? (git -C $REPO status)"
REVISION="$(git -C "$REPO" -c safe.directory="$REPO" rev-parse --short HEAD)"
export REVISION

say "Construction de la version $REVISION (l'ancienne continue de tourner)"
build_version
compose pull --quiet db

say "Sauvegarde de la base"
"$DEPLOY/backup.sh" avant-maj

say "Bascule"
switch_version
install -m 644 "$DEPLOY/nginx/maintenance.html" /var/www/angle-mort/maintenance.html
say "Version $REVISION en ligne."
# Laissé à l'administrateur : il a pu retoucher ces fichiers.
system_is_current || printf '\nLes réglages de nginx ou des sauvegardes installés sur ce serveur ne sont pas ceux de cette version.\nPour les mettre à jour, sans reposer les questions : sudo deploy/install.sh\n(si vous les avez retouchés à la main, vos retouches seront remplacées)\n'

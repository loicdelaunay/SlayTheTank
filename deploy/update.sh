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
# L'image du conteneur en service est étiquetée avant la construction : sans étiquette, Docker peut la supprimer.
had_image=no
running="$(docker inspect --format '{{.Image}}' "$(compose ps -aq app)" 2>/dev/null || true)"
if [ -n "$running" ] && docker tag "$running" angle-mort:en-service; then had_image=yes; fi
layers() { docker image inspect --format '{{json .RootFS.Layers}}{{json .Config.Cmd}}' "$1"; }
compose build --pull app
compose pull --quiet db

say "Sauvegarde de la base"
"$DEPLOY/backup.sh" avant-maj

say "Bascule"
if ! { compose up -d --remove-orphans && wait_healthy; }; then
  compose logs --tail 40 app
  [ "$had_image" = yes ] || die "la nouvelle version ne démarre pas (journal ci-dessus)."
  say "La nouvelle version ne démarre pas : retour à la précédente"
  docker tag angle-mort:en-service angle-mort:latest
  compose up -d --no-build
  wait_healthy || die "l'ancienne version ne démarre pas non plus. Voir docs/DEPLOIEMENT.md, « Retour arrière »."
  die "mise à jour annulée, l'ancienne version est de nouveau en ligne. Le journal de l'échec est plus haut."
fi

# Garde l'ancienne version pour rollback.sh, sauf si rien n'a changé.
if [ "$had_image" = yes ]; then
  [ "$(layers angle-mort:en-service)" = "$(layers angle-mort:latest)" ] || docker tag angle-mort:en-service angle-mort:previous
  docker rmi angle-mort:en-service >/dev/null
fi
install -m 644 "$DEPLOY/nginx/maintenance.html" /var/www/angle-mort/maintenance.html
docker image prune -f --filter 'label=org.opencontainers.image.title=Angle Mort' >/dev/null
say "Version $REVISION en ligne."

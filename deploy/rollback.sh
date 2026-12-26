#!/usr/bin/env bash
# Remet la version d'avant la dernière mise à jour. La base n'est pas touchée (pour elle : restore.sh).
. "$(dirname "$0")/lib.sh"
need_root; need_env

docker image inspect angle-mort:previous >/dev/null 2>&1 || die "aucune version précédente gardée sur ce serveur."
say "Retour à la version précédente"
# On échange les deux étiquettes : relancer ce script annule le retour arrière.
docker tag angle-mort:latest angle-mort:swap
docker tag angle-mort:previous angle-mort:latest
docker tag angle-mort:swap angle-mort:previous
docker rmi angle-mort:swap >/dev/null
compose up -d --no-build
wait_healthy || { compose logs --tail 40 app; die "cette version ne démarre pas (journal ci-dessus). Relancez ce script pour reprendre celle que vous venez de quitter."; }
say "Version précédente en ligne."

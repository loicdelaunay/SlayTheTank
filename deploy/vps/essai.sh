#!/bin/bash
# shellcheck disable=SC1112,SC2174,SC2016 # apostrophes françaises ; dossier parent toujours présent ; textes développés plus loin
# Essaie l'installation complète dans un Debian 13 neuf, avec systemd, nginx et PostgreSQL. Usage : deploy/vps/essai.sh <dossier du paquet>
# Demande Docker. Lancé par la CI avant chaque publication.
set -Eeuo pipefail
here=$(cd "$(dirname "$0")" && pwd); pkg=$(cd "${1:?dossier du paquet}" && pwd)
box=angle-mort-essai-$$
# ESSAI_IMAGE : image déjà prête, pour une machine sans accès direct aux dépôts Debian.
image=${ESSAI_IMAGE:-angle-mort-essai}
[[ -n ${ESSAI_IMAGE:-} ]] || docker build -q -t "$image" - > /dev/null << 'END'
FROM debian:trixie
RUN apt-get update -qq && apt-get install -y -qq --no-install-recommends systemd systemd-sysv dbus nginx curl ca-certificates iproute2 openssl procps > /dev/null && apt-get clean
CMD ["/sbin/init"]
END
trap 'docker rm -f "$box" > /dev/null 2>&1 || true' EXIT
# shellcheck disable=SC2086 # plusieurs options possibles
docker run -d --name "$box" --privileged --tmpfs /run --tmpfs /run/lock -v "$here:/essai/vps:ro" -v "$pkg:/essai/paquet:ro" ${ESSAI_DOCKER_ARGS:-} "$image" > /dev/null
for _ in {1..60}; do [[ $(docker exec "$box" systemctl is-system-running 2> /dev/null) =~ running|degraded ]] && break; sleep 0.5; done
docker exec -i "$box" bash -s < "$here/essai-dedans.sh"

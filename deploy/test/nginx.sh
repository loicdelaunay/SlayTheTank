#!/usr/bin/env bash
# Essai de install.sh avec le vrai nginx d'un Debian 13 neuf, à côté d'un autre site déjà en place.
# Seuls docker, certbot et systemctl sont imités. À lancer dans un conteneur jetable, depuis la racine du dépôt :
#   docker run --rm -v "$PWD:/repo:ro" debian:trixie /repo/deploy/test/nginx.sh
set -euo pipefail
[ -f /.dockerenv ] || { echo "Ce script remplace la configuration de nginx : lancez-le dans un conteneur jetable." >&2; exit 1; }

if ! command -v nginx >/dev/null; then apt-get update -qq; apt-get install -y -qq --no-install-recommends nginx openssl curl >/dev/null; fi
mkdir /opt/angle-mort
cp -R /repo/deploy /opt/angle-mort/deploy
rm -f /opt/angle-mort/deploy/.env
cd /opt/angle-mort

# ─── Imitations ──────────────────────────────────────────────────────────────────────────────────
fake() { cat > "/usr/local/bin/$1"; chmod +x "/usr/local/bin/$1"; }
fake docker <<'SH'
#!/bin/sh
case "$*" in
  *'{{.State.Health.Status}} {{.RestartCount}}'*) echo healthy 0 ;;
  *pg_restore*) cat >/dev/null; echo 'TABLE DATA' ;;
  *pg_dump*) echo sauvegarde ;;
esac
SH
fake systemctl <<'SH'
#!/bin/sh
[ "$*" = 'reload nginx' ] || exit 0
if [ -s /run/nginx.pid ]; then nginx -s reload; else nginx; fi
sleep 1
SH
# Vérifie la preuve par le port 80, comme Let's Encrypt, puis signe lui-même.
fake certbot <<'SH'
#!/bin/sh
root=/var/www/angle-mort/.well-known/acme-challenge
mkdir -p "$root"; echo preuve > "$root/essai"
[ "$(curl -s http://jeu.essai.test/.well-known/acme-challenge/essai)" = preuve ] || exit 1
selfsign jeu.essai.test DNS:jeu.essai.test
SH
fake selfsign <<'SH'
#!/bin/sh
mkdir -p "/etc/letsencrypt/live/$1"
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=$1" -addext "subjectAltName=$2" \
  -keyout "/etc/letsencrypt/live/$1/privkey.pem" -out "/etc/letsencrypt/live/$1/fullchain.pem" 2>/dev/null
SH
echo '127.0.0.1 jeu.essai.test monsite.test www.monsite.test' >> /etc/hosts
export CURL_CA_BUNDLE=/etc/letsencrypt/live/jeu.essai.test/fullchain.pem

# Le jeu : un second nginx, avec les en-têtes que pose le vrai serveur.
cat > /tmp/app.conf <<'CONF'
pid /tmp/app.pid;
events {}
http {
  access_log off;
  server {
    listen 127.0.0.1:3000;
    add_header Cache-Control "public, max-age=86400";
    add_header Referrer-Policy same-origin;
    location / { default_type text/html; return 200 "le jeu"; }
  }
}
CONF
app_start() { nginx -c /tmp/app.conf; sleep 0.5; }
app_stop() { nginx -c /tmp/app.conf -s stop; sleep 0.5; }
app_start

# Un autre site du même serveur, qui répond aussi sous un nom qu'il ne déclare pas (cas courant : « www »).
selfsign monsite.test DNS:monsite.test,DNS:www.monsite.test
cat > /etc/nginx/sites-available/monsite.conf <<'CONF'
server {
  listen 80;
  listen 443 ssl;
  server_name monsite.test;
  ssl_certificate /etc/letsencrypt/live/monsite.test/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/monsite.test/privkey.pem;
  location / { return 200 "monsite"; }
}
CONF
ln -s /etc/nginx/sites-available/monsite.conf /etc/nginx/sites-enabled/monsite.conf
unlink /etc/nginx/sites-enabled/default

# ─── Vérifications ───────────────────────────────────────────────────────────────────────────────
failures=0
check() { # check "ce qui doit être vrai" commande...
  local what="$1"; shift
  if "$@" >/dev/null 2>&1; then echo "OK     $what"; else echo "ÉCHEC  $what"; failures=$((failures + 1)); fi
}
not() { ! "$@"; }
says() { [ "$(curl -s --max-time 5 "$1")" = "$2" ]; }
has_header() { grep -qix "$2"$'\r' <<< "$(curl -s --max-time 5 -o /dev/null -D - "$1")"; }
others_untouched() { says http://www.monsite.test/ monsite && [ "$(curl -s --cacert /etc/letsencrypt/live/monsite.test/fullchain.pem https://www.monsite.test/)" = monsite ]; }
install_game() { DOMAIN=jeu.essai.test CONTACT_EMAIL=a@essai.test SMTP_HOST=smtp.essai.test SMTP_PORT=587 SMTP_USER=moi SMTP_PASS='pa$$ w#o"r' MAIL_FROM='Jeu <x@essai.test>' deploy/install.sh > /tmp/install.log 2>&1; }

install_game || { cat /tmp/install.log; echo "ÉCHEC  première installation"; exit 1; }
echo "OK     première installation sur un Debian 13 neuf"
J=https://jeu.essai.test
check "le jeu répond en HTTPS" says $J/ 'le jeu'
check "l'autre site garde les noms que personne ne déclare" others_untouched

# Installation faite avec les premières versions du script : le lien portait un autre nom.
ln -s /etc/nginx/sites-available/angle-mort.conf /etc/nginx/sites-enabled/angle-mort.conf
unlink /etc/nginx/sites-enabled/zz-angle-mort.conf
check "relancer install.sh marche" install_game
check "l'ancien lien est remplacé" not test -e /etc/nginx/sites-enabled/angle-mort.conf
check "l'autre site n'est toujours pas touché" others_untouched
rm -rf /var/cache/nginx /var/lib/nginx/angle-mort
check "nginx se passe de son cache" nginx -t
nginx -s reload; sleep 1

check "image à empreinte : gardée un an" has_header $J/assets/card/x.0a1b2c3d.webp 'cache-control: public, max-age=31536000, immutable'
check "liste des images : toujours revérifiée" has_header $J/assets/manifest.json 'cache-control: no-cache'
for path in verify reset login register; do
  check "/$path : l'adresse complète ne part pas dans les requêtes suivantes" has_header "$J/$path?token=x" 'referrer-policy: strict-origin'
done
check "les autres pages gardent la règle du serveur" has_header $J/ 'referrer-policy: same-origin'

app_stop
for path in 'reset?token=SECRET' 'verify?token=SECRET' 'verify/?token=SECRET' '%72eset?token=SECRET' 'login?next=%2Fverify%3Ftoken%3DSECRET'; do curl -s -o /dev/null "$J/$path"; done
check "jeu arrêté : page d'attente, sans l'adresse d'origine" has_header "$J/verify?token=SECRET" 'referrer-policy: no-referrer'
curl -s -o /dev/null "$J/page-ordinaire"
app_start
curl -s -o /dev/null "$J/reset?token=SECRET"
check "aucun jeton dans les journaux de nginx" not grep -rq SECRET /var/log/nginx
check "les pannes des autres pages restent dans le journal" grep -q page-ordinaire /var/log/nginx/angle-mort.error.log

# update.sh s'appuie sur cette fonction pour dire s'il faut relancer install.sh.
current() { bash -c '. deploy/lib.sh; system_is_current'; }
check "installation à jour : reconnue" current
sed -i 's/^APP_PORT=.*/APP_PORT=3100/' deploy/.env
check "réglage changé : signalé" not current
sed -i 's/^APP_PORT=.*/APP_PORT=3000/' deploy/.env
echo '# nouveauté' >> deploy/nginx/angle-mort.conf
check "configuration changée par une mise à jour : signalée" not current

echo 'pas une directive' >> deploy/nginx/angle-mort.conf
check "configuration refusée par nginx : install.sh s'arrête" not install_game
check "et l'ancienne est remise" nginx -t
check "le jeu répond toujours" says $J/ 'le jeu'

[ "$failures" -eq 0 ] || { echo "$failures vérification(s) en échec"; tail -n 20 /tmp/install.log; exit 1; }

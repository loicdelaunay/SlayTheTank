#!/usr/bin/env bash
# Première installation sur Debian 13 : réglages, construction, base, nginx, HTTPS, sauvegardes.
# Peut être relancé sans risque : ce qui est déjà fait est gardé. Mode d'emploi : docs/DEPLOIEMENT.md
# Sans questions : DOMAIN=... CONTACT_EMAIL=... SMTP_HOST=... SMTP_PORT=... SMTP_USER=... SMTP_PASS=... MAIL_FROM=... deploy/install.sh
. "$(dirname "$0")/lib.sh"
need_root

for cmd in docker nginx certbot openssl curl; do
  command -v "$cmd" >/dev/null || die "« $cmd » n'est pas installé. Voir docs/DEPLOIEMENT.md, étape 2."
done
docker compose version >/dev/null 2>&1 || die "Docker Compose est absent (paquet docker-compose-plugin). Voir docs/DEPLOIEMENT.md, étape 2."
docker info >/dev/null 2>&1 || die "Docker ne répond pas. Essayez : systemctl start docker"

# ask NOM "Question" "valeur par défaut" : garde la variable d'environnement si elle existe déjà.
ask() {
  local name="$1" answer=''
  [ -n "${!name:-}" ] && return 0
  read -rp "$2${3:+ [$3]} : " answer || true
  answer="${answer:-$3}"
  [ -n "$answer" ] || die "réponse obligatoire."
  printf -v "$name" '%s' "$answer"
}
# Entre apostrophes, comme le demande Docker Compose : ni $, ni #, ni guillemet n'est interprété.
quote() { printf "'%s'" "${1//\'/\\\'}"; }
from_env() { sed -n "s/^$1=//p" "$DEPLOY/.env" | tail -n 1 | sed "s/^['\"]//; s/['\"]\$//"; }

if [ ! -f "$DEPLOY/.env" ]; then
  say "Réglages du jeu (enregistrés dans deploy/.env, lisible par root seulement)"
  ask DOMAIN "Nom de domaine du jeu, sans https://, par exemple jeu.mondomaine.fr" ""
  [[ "$DOMAIN" =~ ^[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$ ]] || die "« $DOMAIN » n'est pas un nom de domaine (minuscules, sans https:// ni barre)."
  ask SMTP_HOST "Serveur SMTP, par exemple smtp.monfournisseur.fr" ""
  ask SMTP_PORT "Port SMTP : 587 (cas courant) ou 465" "587"
  ask SMTP_USER "Identifiant SMTP" ""
  if [ -z "${SMTP_PASS:-}" ]; then read -rsp "Mot de passe SMTP (rien ne s'affiche, c'est normal) : " SMTP_PASS; echo; fi
  ask MAIL_FROM "Expéditeur des e-mails" "Angle Mort <ne-pas-repondre@$DOMAIN>"
  APP_PORT="${APP_PORT:-3000}"
  secure=false; [ "$SMTP_PORT" = 465 ] && secure=true

  tmp="$(mktemp "$DEPLOY/.env.XXXXXX")" # lisible par root seulement dès sa création
  while IFS= read -r line; do
    case "$line" in
      PUBLIC_URL=*) echo "PUBLIC_URL=https://$DOMAIN" ;;
      APP_PORT=*) echo "APP_PORT=$APP_PORT" ;;
      POSTGRES_PASSWORD=*) echo "POSTGRES_PASSWORD=$(openssl rand -hex 24)" ;;
      SMTP_HOST=*) echo "SMTP_HOST=$(quote "$SMTP_HOST")" ;;
      SMTP_PORT=*) echo "SMTP_PORT=$SMTP_PORT" ;;
      SMTP_SECURE=*) echo "SMTP_SECURE=$secure" ;;
      SMTP_USER=*) echo "SMTP_USER=$(quote "$SMTP_USER")" ;;
      SMTP_PASS=*) echo "SMTP_PASS=$(quote "$SMTP_PASS")" ;;
      MAIL_FROM=*) echo "MAIL_FROM=$(quote "$MAIL_FROM")" ;;
      *) printf '%s\n' "$line" ;;
    esac
  done < "$DEPLOY/.env.example" > "$tmp"
  mv "$tmp" "$DEPLOY/.env"
else
  say "deploy/.env existe déjà : réglages gardés"
fi
chmod 600 "$DEPLOY/.env"
DOMAIN="$(from_env PUBLIC_URL)"; DOMAIN="${DOMAIN#https://}"; DOMAIN="${DOMAIN%/}"
APP_PORT="$(from_env APP_PORT)"; APP_PORT="${APP_PORT:-3000}"
if [ -z "$DOMAIN" ] || [ "$DOMAIN" = jeu.example.com ]; then die "PUBLIC_URL n'est pas rempli dans deploy/.env."; fi

say "Construction du jeu (quelques minutes la première fois)"
REVISION="$(git -C "$REPO" -c safe.directory="$REPO" rev-parse --short HEAD 2>/dev/null || echo inconnue)"
export REVISION
compose build --pull app
say "Démarrage du jeu et de sa base"
compose up -d
wait_healthy || { compose logs --tail 40 app; die "le jeu ne répond pas. Les dernières lignes de son journal sont ci-dessus."; }

say "nginx et certificat HTTPS pour $DOMAIN"
SITE=/etc/nginx/sites-available/angle-mort.conf
install -d -m 755 /var/www/angle-mort
install -m 644 "$DEPLOY/nginx/maintenance.html" /var/www/angle-mort/maintenance.html
install -m 644 "$DEPLOY/nginx/angle-mort-cache.conf" /etc/nginx/angle-mort-cache.conf
# Pose une configuration, la vérifie, et remet l'ancienne si nginx la refuse : les autres sites restent en ligne.
set_site() {
  local had=no edits=(-e "s/__DOMAIN__/$DOMAIN/g" -e "s/__PORT__/$APP_PORT/g")
  [ -e /proc/net/if_inet6 ] || edits+=(-e '/listen \[::\]/d') # IPv6 désactivé sur cette machine
  if [ -f "$SITE" ]; then cp "$SITE" "$SITE.avant"; had=yes; fi
  sed "${edits[@]}" "$1" > "$SITE"
  ln -sfn "$SITE" /etc/nginx/sites-enabled/angle-mort.conf
  if ! nginx -t; then
    if [ "$had" = yes ]; then mv "$SITE.avant" "$SITE"; else unlink /etc/nginx/sites-enabled/angle-mort.conf; fi
    die "nginx refuse la configuration (message ci-dessus). Elle a été retirée, vos autres sites ne sont pas touchés."
  fi
  systemctl reload nginx
}
if [ ! -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
  ask CONTACT_EMAIL "Votre e-mail, pour votre compte Let's Encrypt" ""
  set_site "$DEPLOY/nginx/angle-mort-http.conf"
  certbot certonly --webroot -w /var/www/angle-mort -d "$DOMAIN" --email "$CONTACT_EMAIL" --agree-tos --no-eff-email --non-interactive \
    --deploy-hook "systemctl reload nginx" \
    || die "Let's Encrypt n'a pas pu vérifier $DOMAIN. Le domaine pointe-t-il vers ce serveur, et le port 80 est-il ouvert ? (docs/DEPLOIEMENT.md, étapes 1 et 3)"
fi
set_site "$DEPLOY/nginx/angle-mort.conf"

say "Sauvegarde quotidienne"
install -d -m 700 "$BACKUP_DIR"
for unit in angle-mort-backup.service angle-mort-backup.timer; do
  sed "s|__DEPLOY__|$DEPLOY|g" "$DEPLOY/systemd/$unit" > "/etc/systemd/system/$unit"
done
systemctl daemon-reload
systemctl enable --now angle-mort-backup.timer
"$DEPLOY/backup.sh"

say "Vérification par l'adresse publique"
if curl -fsS --max-time 15 "https://$DOMAIN/api/health"; then
  printf '\n\nLe jeu est en ligne : https://%s\nTestez maintenant les e-mails : sudo deploy/test-mail.sh votre@adresse\n' "$DOMAIN"
else
  die "https://$DOMAIN ne répond pas encore. Voir docs/DEPLOIEMENT.md, « Si quelque chose ne va pas »."
fi

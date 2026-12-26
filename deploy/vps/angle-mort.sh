#!/bin/bash
# shellcheck disable=SC1112,SC2174,SC2016 # apostrophes françaises ; dossier parent toujours présent ; textes développés plus loin
# Installe Angle Mort sur un serveur Debian (systemd, x86_64) qui a déjà nginx. En root. Voir README.md.
#
#   angle-mort.sh install --url https://site.fr/dossier [--port 8792] [--maj-auto]   première installation, ou changement de réglages
#   angle-mort.sh update [--now]     installe la dernière version publiée ; attend que personne ne joue, sauf --now
#   angle-mort.sh smtp               règle l'envoi des e-mails (questions, essai, puis enregistrement)
#   angle-mort.sh backup             copie la base maintenant ; restore <fichier> : la remet
#   angle-mort.sh status             ce qui tourne
#   angle-mort.sh uninstall          retire tout, sauf la base, ses copies et PostgreSQL
#   ANGLE_MORT_FROM=/dossier         prend le paquet (angle-mort.tar.gz, version.txt) dans un dossier au lieu de GitHub
#
# Il ne touche pas à nginx : voir nginx.conf à côté.
set -Eeuo pipefail
umask 022
export LC_ALL=C.UTF-8 PATH=/usr/sbin:/usr/bin:/sbin:/bin
SELF=$(readlink -f -- "$0"); readonly SELF
cd /

readonly NAME=angle-mort DB=angle_mort
readonly BASE=/opt/angle-mort BACKUPS=/var/lib/angle-mort-sauvegardes ENV=/etc/angle-mort.env
readonly TOOL=/usr/local/sbin/angle-mort UNITS=/etc/systemd/system
readonly GITHUB=https://github.com/loicdelaunay/SlayTheTank/releases/latest/download
readonly MARK='# Écrit par deploy/vps/angle-mort.sh, qui réécrira ce fichier.'
# Au-delà, une page laissée ouverte n'empêche plus la mise à jour. Les parties sont enregistrées et reprennent seules.
readonly PATIENCE_MIN=360

tmp=''
trap '[[ -z $tmp ]] || rm -rf -- "${tmp:?}"' EXIT
say() { printf '%s\n' "$*"; }
fail() { printf '✗ %s\n' "$*" >&2; exit 1; }
setting() { sed -n "s/^$1=//p" "$ENV" 2> /dev/null | tail -n 1; }
health() { curl -fsS --noproxy '*' --max-time 3 "http://127.0.0.1:$(setting PORT)/api/health" 2> /dev/null; }
field() { sed -n "s/.*\"$1\":\"\{0,1\}\([^,\"}]*\).*/\1/p"; }
current() { [[ -L $BASE/actuel ]] && basename "$(readlink "$BASE/actuel")" || true; }
healthy() { local _; for _ in {1..60}; do [[ $(health | field version) == "$1" ]] && return 0; sleep 0.5; done; return 1; }
newer() { [[ $1 != "$2" && $(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -n 1) == "$1" ]]; }
point() { ln -sfn "versions/$1" "$BASE/actuel.neuf" && mv -fT -- "$BASE/actuel.neuf" "$BASE/actuel"; }
postgres() { runuser -u postgres -- "$@"; }
no_wait() { find /opt/angle-mort -maxdepth 1 -type f -name '.attente-*' -delete; }
fetch() {
  if [[ -n ${ANGLE_MORT_FROM:-} ]]; then cp -- "$ANGLE_MORT_FROM/$1" "$2"
  else curl -fsSL --proto '=https' --proto-redir '=https' --connect-timeout 20 --max-time 900 --retry 2 --max-filesize 600000000 -o "$2" "$GITHUB/$1"; fi
}

# PostgreSQL de la distribution. Le jeu s'y connecte par une prise locale, reconnu par son utilisateur système : aucun mot de passe.
database() {
  if ! command -v pg_lsclusters > /dev/null; then
    say 'J’installe PostgreSQL depuis les dépôts de votre système...'
    apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends postgresql > /dev/null
  fi
  systemctl start postgresql
  local _; for _ in {1..30}; do postgres psql -qAtc 'SELECT 1' > /dev/null 2>&1 && break; sleep 1; done
  [[ $(postgres psql -qAtc "SELECT 1 FROM pg_roles WHERE rolname = '$NAME'") == 1 ]] || postgres createuser --no-superuser --no-createdb --no-createrole "$NAME"
  [[ $(postgres psql -qAtc "SELECT 1 FROM pg_database WHERE datname = '$DB'") == 1 ]] || postgres createdb -T template0 -E UTF8 --locale=C.UTF-8 -O "$NAME" "$DB"
}

write_units() {
  cat > "$UNITS/$NAME.service" << END
$MARK
[Unit]
Description=Angle Mort (jeu, salons et comptes)
After=network-online.target postgresql.service
Wants=network-online.target postgresql.service

[Service]
User=$NAME
Group=$NAME
WorkingDirectory=$BASE/actuel
EnvironmentFile=$ENV
ExecStart=$BASE/actuel/node apps/server/dist/main.js
Restart=always
RestartSec=2
TimeoutStopSec=15
UMask=0077
MemoryMax=768M
TasksMax=128
CPUWeight=50
LimitNOFILE=8192
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectProc=invisible
ProtectClock=yes
ProtectHostname=yes
ProtectKernelLogs=yes
ProtectKernelModules=yes
ProtectKernelTunables=yes
ProtectControlGroups=yes
NoNewPrivileges=yes
CapabilityBoundingSet=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictSUIDSGID=yes
LockPersonality=yes
SystemCallArchitectures=native

[Install]
WantedBy=multi-user.target
END
  cat > "$UNITS/$NAME-maj.service" << END
$MARK
[Unit]
Description=Mise à jour d'Angle Mort
After=network-online.target

[Service]
Type=oneshot
ExecStart=$TOOL update
Nice=10
END
  cat > "$UNITS/$NAME-maj.timer" << END
$MARK
[Unit]
Description=Cherche une nouvelle version d'Angle Mort

[Timer]
OnBootSec=3min
OnUnitActiveSec=2min
AccuracySec=20s

[Install]
WantedBy=timers.target
END
  cat > "$UNITS/$NAME-sauvegarde.service" << END
$MARK
[Unit]
Description=Sauvegarde de la base d'Angle Mort

[Service]
Type=oneshot
ExecStart=$TOOL backup
Nice=10
END
  cat > "$UNITS/$NAME-sauvegarde.timer" << END
$MARK
[Unit]
Description=Sauvegarde quotidienne de la base d'Angle Mort

[Timer]
OnCalendar=*-*-* 04:37
Persistent=true

[Install]
WantedBy=timers.target
END
  systemctl daemon-reload
}

# Sept jours de copies, lisibles de root seulement.
backup() {
  [[ $(postgres psql -qAtc "SELECT 1 FROM pg_database WHERE datname = '$DB'" 2> /dev/null) == 1 ]] || return 0
  mkdir -p -m 700 "$BACKUPS"
  local f; f=$BACKUPS/base-$(date +%F-%H%M%S).dump
  (umask 077; postgres pg_dump -Fc "$DB" > "$f.part") || return 1
  mv -- "$f.part" "$f"
  find /var/lib/angle-mort-sauvegardes -maxdepth 1 -type f -name 'base-*.dump*' -mtime +6 -delete
  say "✓ Copie : $f"
}
# La base remise prend la place de l'actuelle d'un seul coup ; l'ancienne reste sous un autre nom.
restore() {
  local f=${1:-} old; old=${DB}_avant_$(date +%Y%m%d%H%M%S)
  [[ -f $f ]] || fail "Fichier introuvable : ${f:-(aucun)}. Les copies sont dans $BACKUPS"
  postgres dropdb --if-exists "${DB}_neuve"
  postgres createdb -T template0 -E UTF8 --locale=C.UTF-8 -O "$NAME" "${DB}_neuve"
  postgres pg_restore --exit-on-error --single-transaction -d "${DB}_neuve" < "$f" || { postgres dropdb "${DB}_neuve"; fail 'Copie illisible : rien n’a changé.'; }
  systemctl stop "$NAME"
  postgres psql -qAt -v ON_ERROR_STOP=1 -c "SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity WHERE datname = '$DB'" > /dev/null
  if ! postgres psql -q -v ON_ERROR_STOP=1 -c "BEGIN; ALTER DATABASE $DB RENAME TO $old; ALTER DATABASE ${DB}_neuve RENAME TO $DB; COMMIT;"; then systemctl start "$NAME"; fail 'L’échange a échoué : la base d’avant est toujours en service.'; fi
  systemctl start "$NAME"
  healthy "$(current)" || fail "Le jeu ne repart pas : journalctl -u $NAME"
  say "✓ Base remise. L'ancienne s'appelle $old ; pour l'effacer : runuser -u postgres -- dropdb $old"
}

update() {
  local now=${1:-} v sum arch old players d
  tmp=$(mktemp -d /opt/angle-mort/.maj.XXXXXX)
  fetch version.txt "$tmp/version.txt" 2> /dev/null || { say 'Aucune version publiée joignable pour le moment.'; return 0; }
  read -r v sum arch < "$tmp/version.txt" || true
  [[ $v =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && $sum =~ ^[0-9a-f]{64}$ ]] || fail 'version.txt est illisible.'
  [[ $arch == "$(uname -m)" ]] || fail "Paquet prévu pour $arch, cette machine est en $(uname -m)."
  old=$(current)
  # Jamais de retour en arrière tout seul, même si une publication est retirée.
  if [[ -n $old ]] && ! newer "$v" "$old"; then no_wait; return 0; fi
  # Une version qui n'a pas démarré n'est réessayée qu'un jour plus tard, ou si son paquet a changé.
  if [[ $now != --now && -n $(find "$BASE/refus" -name "$sum" -mmin -1440 2> /dev/null) ]]; then return 0; fi
  players=$(health | field players || true)
  if [[ $now != --now ]] && ((${players:-0} > 0)); then
    [[ -e $BASE/.attente-$v ]] || { no_wait; touch "$BASE/.attente-$v"; say "Version $v prête ; $players joueur(s) relié(s), j'attends."; }
    [[ -n $(find "$BASE/.attente-$v" -mmin "+$PATIENCE_MIN") ]] || return 0
  fi
  fetch angle-mort.tar.gz "$tmp/p.tar.gz" || fail 'Le paquet ne se télécharge pas.'
  [[ $(sha256sum < "$tmp/p.tar.gz") == "$sum  -" ]] || fail 'Paquet abîmé ou en cours de publication : empreinte différente.'
  tar -C "$tmp" --no-same-owner -xzf "$tmp/p.tar.gz"
  [[ -x $tmp/angle-mort/node && -f $tmp/angle-mort/apps/web/dist/index.html && -f $tmp/angle-mort/apps/server/dist/main.js ]] || fail 'Paquet incomplet.'
  [[ -z $old ]] || backup || fail 'La sauvegarde de la base a échoué : je ne change rien.'
  mkdir -p "$BASE/versions"
  rm -rf -- "/opt/angle-mort/versions/${v:?}"
  chmod -R u=rwX,go=rX "$tmp/angle-mort"
  mv -- "$tmp/angle-mort" "$BASE/versions/$v"
  point "$v"
  if ! { systemctl restart "$NAME" && healthy "$v"; }; then
    journalctl -u "$NAME" -n 15 -o cat --no-pager >&2 || true
    mkdir -p "$BASE/refus"; touch "$BASE/refus/$sum"
    if [[ -n $old ]]; then
      point "$old"; systemctl restart "$NAME" || true
      healthy "$old" && fail "La version $v ne démarre pas : la $old est de retour."
      fail "La version $v ne démarre pas, et la $old ne repart pas non plus : journalctl -u $NAME"
    fi
    systemctl stop "$NAME" || true; unlink /opt/angle-mort/actuel
    fail "La version $v ne démarre pas : journalctl -u $NAME"
  fi
  no_wait
  # On garde la précédente, au cas où.
  for d in /opt/angle-mort/versions/*; do
    d=$(basename "$d")
    [[ $d == "$v" || $d == "$old" ]] || rm -rf -- "/opt/angle-mort/versions/${d:?}"
  done
  say "✓ Angle Mort $v est en ligne${old:+ (avant : $old)}."
}

install_all() {
  local url='' port='' auto='' p
  while (($#)); do case $1 in --url) url=${2:?}; shift 2 ;; --port) port=${2:?}; shift 2 ;; --maj-auto) auto=oui; shift ;; *) fail "Option inconnue : $1" ;; esac; done
  [[ -d /run/systemd/system ]] || fail 'Il me faut systemd.'
  [[ $(uname -m) == x86_64 ]] || fail 'Le paquet est prévu pour x86_64.'
  [[ -z $url || $url =~ ^https?://[^/[:space:]]+(/[A-Za-z0-9._~-]+)*$ ]] || fail 'Adresse attendue sans barre finale : --url https://site.fr/dossier'
  [[ -z $port || $port =~ ^[0-9]{2,5}$ ]] || fail 'Port illisible.'
  for p in "$UNITS/$NAME.service" "$TOOL"; do [[ ! -e $p ]] || grep -qF -e "$MARK" -e 'deploy/vps/angle-mort.sh' "$p" || fail "$p existe déjà et ne vient pas de moi : je n'y touche pas."; done
  if [[ ! -f $ENV ]]; then
    [[ -n $url ]] || fail "Précisez l'adresse du jeu : --url https://site.fr/dossier"
    [[ ! -e $BASE ]] || fail "$BASE existe déjà et ne vient pas de moi : je n'y touche pas."
    port=${port:-8792}
    [[ -z $(ss -ltnH "sport = :$port") ]] || fail "Le port $port est déjà pris : choisissez-en un autre avec --port."
    (umask 077; cat > "$ENV" << END
# Réglages d'Angle Mort. Après un changement : systemctl restart angle-mort. Liste complète : apps/server/.env.example
NODE_ENV=production
HOST=127.0.0.1
PORT=$port
PUBLIC_URL=$url
TRUST_PROXY=127.0.0.1
WEB_DIST=apps/web/dist
DATABASE_URL=postgres://$NAME@localhost/$DB?host=/var/run/postgresql
# Sans e-mails : on joue sans confirmer son adresse, et un mot de passe oublié ne se récupère pas. « angle-mort smtp » les active.
REQUIRE_EMAIL_VERIFICATION=false
END
    )
  else
    [[ -z $url ]] || sed -i "s|^PUBLIC_URL=.*|PUBLIC_URL=$url|" "$ENV"
    [[ -z $port ]] || sed -i "s|^PORT=.*|PORT=$port|" "$ENV"
  fi
  id "$NAME" > /dev/null 2>&1 || useradd --system --user-group --home-dir "$BASE" --no-create-home --shell /usr/sbin/nologin "$NAME"
  database
  mkdir -p "$BASE"
  # Copie fixe : une nouvelle version du jeu ne change jamais l'outil qui tourne en root.
  [[ $SELF == "$TOOL" ]] || install -m 755 -- "$SELF" "$TOOL"
  write_units
  if [[ -n $(current) ]]; then systemctl restart "$NAME"; healthy "$(current)" || fail "Le jeu ne répond pas : journalctl -u $NAME"
  else update --now; [[ -n $(current) ]] || fail 'Rien à installer : aucune version publiée.'; fi
  systemctl enable --quiet "$NAME"
  systemctl enable --quiet --now "$NAME-sauvegarde.timer"
  [[ -z $auto ]] || systemctl enable --quiet --now "$NAME-maj.timer"
  status
}

# Valeur sûre pour un fichier lu par systemd.
quoted() { if [[ $1 != *\'* ]]; then printf "'%s'" "$1"; else local s=${1//\\/\\\\}; printf '"%s"' "${s//\"/\\\"}"; fi; }
smtp() {
  [[ -n $(current) ]] || fail 'Installez d’abord le jeu.'
  [[ -t 0 ]] || fail 'À lancer dans un terminal : je pose des questions.'
  local host port user pass from to was
  say 'Réglages d’envoi des e-mails. Vous les trouvez chez votre fournisseur (« SMTP », « serveur sortant »).'
  read -rp 'Serveur SMTP : ' host; read -rp 'Port [587] : ' port; port=${port:-587}
  read -rp 'Identifiant (vide si aucun) : ' user; read -rsp 'Mot de passe (rien ne s’affiche) : ' pass; echo
  read -rp 'Adresse d’expédition : ' from; read -rp 'Adresse où recevoir l’essai : ' to
  [[ -n $host && $port =~ ^[0-9]+$ && $from == *@*.* && $to == *@*.* ]] || fail 'Il manque une réponse. Rien n’a changé.'
  say 'J’envoie un e-mail d’essai...'
  # Par l'environnement et l'entrée standard : le mot de passe n'apparaît jamais dans la liste des processus.
  (export SMTP_HOST=$host SMTP_PORT=$port SMTP_USER=$user SMTP_PASS=$pass MAIL_FROM="Angle Mort <$from>" TEST_TO=$to
    cd "$BASE/actuel" && runuser -u "$NAME" -- ./node --input-type=module -) << 'JS' || fail 'L’essai a échoué. Rien n’a changé : vérifiez les réponses et recommencez.'
import { createTransport } from 'nodemailer';
const e = process.env, port = Number(e.SMTP_PORT), secure = port === 465;
const mail = createTransport({
  host: e.SMTP_HOST, port, secure, requireTLS: !secure && !!e.SMTP_USER,
  ...(e.SMTP_USER && { auth: { user: e.SMTP_USER, pass: e.SMTP_PASS } }),
  connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
});
try { await mail.sendMail({ from: e.MAIL_FROM, to: e.TEST_TO, subject: 'Angle Mort : e-mail d’essai', text: 'Si vous lisez ceci, l’envoi d’e-mails fonctionne.\n' }); }
catch (err) { console.error(err.message); process.exit(1); }
JS
  was=$(setting REQUIRE_EMAIL_VERIFICATION)
  (umask 077; grep -vE '^(SMTP_[A-Z_]+|MAIL_FROM|REQUIRE_EMAIL_VERIFICATION|# Sans e-mails)' "$ENV" > "$ENV.neuf"
    { printf 'SMTP_HOST=%s\nSMTP_PORT=%s\n' "$(quoted "$host")" "$port"
      [[ -z $user ]] || printf 'SMTP_USER=%s\nSMTP_PASS=%s\n' "$(quoted "$user")" "$(quoted "$pass")"
      printf 'MAIL_FROM=%s\nREQUIRE_EMAIL_VERIFICATION=true\n' "$(quoted "Angle Mort <$from>")"; } >> "$ENV.neuf")
  # Les comptes créés avant les e-mails n'ont jamais pu confirmer : sans cela, ils seraient bloqués puis effacés.
  [[ $was != false ]] || postgres psql -q -v ON_ERROR_STOP=1 -d "$DB" -c 'UPDATE users SET email_verified_at = now() WHERE email_verified_at IS NULL'
  mv -f -- "$ENV.neuf" "$ENV"
  systemctl restart "$NAME"; healthy "$(current)" || fail "Le jeu ne repart pas : journalctl -u $NAME"
  say '✓ E-mails activés. Vérifiez la réception de l’essai, y compris dans les indésirables.'
}

status() {
  say "Version : $(current)   Service : $(systemctl is-active "$NAME" || true)   Mise à jour auto : $(systemctl is-active "$NAME-maj.timer" || true)   E-mails : $([[ -n $(setting SMTP_HOST) ]] && echo oui || echo non)"
  say "État : $(health || echo 'pas de réponse')"
}
uninstall() {
  systemctl disable --quiet --now angle-mort-maj.timer angle-mort-sauvegarde.timer angle-mort.service 2> /dev/null || true
  rm -f -- /etc/systemd/system/angle-mort.service /etc/systemd/system/angle-mort-maj.service /etc/systemd/system/angle-mort-maj.timer
  rm -f -- /etc/systemd/system/angle-mort-sauvegarde.service /etc/systemd/system/angle-mort-sauvegarde.timer /etc/angle-mort.env /usr/local/sbin/angle-mort
  rm -rf -- /opt/angle-mort
  systemctl daemon-reload
  say "✓ Désinstallé. Restent la base « $DB », ses copies dans $BACKUPS, l'utilisateur $NAME et PostgreSQL."
}

main() {
  local action=${1:-}; shift || true
  case $action in install | update | smtp | backup | restore | status | uninstall) ;; *) sed -n '5,12s/^# *//p' "$SELF"; exit 2 ;; esac
  ((EUID == 0)) || fail "À lancer en root : sudo $0 $action"
  [[ $action != status ]] || { status; return; }
  exec 9> /run/lock/angle-mort
  flock -w 5 9 || fail 'Une autre opération est en cours.'
  case $action in install) install_all "$@" ;; *) "$action" "$@" ;; esac
}
main "$@"

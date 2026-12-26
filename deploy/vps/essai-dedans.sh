#!/bin/bash
# shellcheck disable=SC1112,SC2174,SC2016 # apostrophes françaises ; dossier parent toujours présent ; textes développés plus loin
# Partie de essai.sh qui tourne dans le serveur d'essai.
set -uo pipefail
bad=0; n=0
check() { n=$((n + 1)); local what=$1; shift; if "$@" > /tmp/sortie 2>&1; then echo "✓ $what"; else bad=$((bad + 1)); echo "✗ $what"; tail -n 12 /tmp/sortie; fi; }
not() { ! "$@"; }
tool=/usr/local/sbin/angle-mort; site=https://exemple.test/slaythetank
web() { curl -sk --noproxy '*' --resolve exemple.test:443:127.0.0.1 "$@"; }
code() { [[ $(web -o /dev/null -w '%{http_code}' "${@:2}") == "$1" ]]; }
version() { [[ $(web "$site/api/health") == *"\"version\":\"$1\""* ]]; }
ws() { code "$1" --http1.1 -m 3 -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' -H "Origin: $2" "$site/ws"; }
api() { web -b /tmp/bocal -c /tmp/bocal -H 'x-am: 1' -H 'content-type: application/json' -H 'origin: https://exemple.test' "$@"; }
count() { runuser -u postgres -- psql -qAtc "SELECT count(*) FROM users" angle_mort; }
# Un paquet de même contenu sous un autre numéro ; « panne » le rend incapable de démarrer.
v=$(cut -d' ' -f1 /essai/paquet/version.txt)
other() {
  local d=/tmp/p-$1; mkdir -p "$d/x"; tar -C "$d/x" --exclude="*.mp3" --exclude="*.webp" -xzf /essai/paquet/angle-mort.tar.gz # allégé : seul le numéro compte
  if [[ ${2:-} == panne ]]; then echo 'process.exit(1)' > "$d/x/angle-mort/apps/server/dist/main.js"; else sed -i "s/\"$v\"/\"$1\"/" "$d/x/angle-mort/apps/server/dist/main.js"; fi
  tar -C "$d/x" -cf - angle-mort | gzip -1 > "$d/angle-mort.tar.gz"
  echo "$1 $(sha256sum < "$d/angle-mort.tar.gz" | cut -d' ' -f1) x86_64" > "$d/version.txt"
}

echo '--- Un site existant'
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=exemple.test -keyout /etc/ssl/essai.key -out /etc/ssl/essai.crt 2> /dev/null
mkdir -p /etc/nginx/snippets; cp /essai/vps/nginx.conf /etc/nginx/snippets/angle-mort.conf
cat > /etc/nginx/sites-enabled/default << 'END'
server {
    listen 443 ssl;
    server_name exemple.test;
    ssl_certificate /etc/ssl/essai.crt;
    ssl_certificate_key /etc/ssl/essai.key;
    location / { return 200 'le site'; }
    include /etc/nginx/snippets/angle-mort.conf;
}
END
check 'recette nginx valide' nginx -t
systemctl reload-or-restart nginx
# Le rechargement rend la main avant que la nouvelle configuration serve : on attend le site lui-même, puis on contrôle.
for _ in {1..40}; do [[ $(web https://exemple.test/) == 'le site' ]] && break; sleep 0.25; done
check 'page d’attente quand le jeu est absent' code 503 "$site/"

echo '--- Installation'
export ANGLE_MORT_FROM=/essai/paquet
check 'refuse une adresse avec barre finale' not bash /essai/vps/angle-mort.sh install --url "$site/"
check 'installe' bash -c 'cd /essai/vps && bash angle-mort.sh install --url "$1" --maj-auto' _ "$site"
grep -h 'État' /tmp/sortie
check 'le reste du site n’a pas bougé' bash -c '[[ $(curl -sk --noproxy "*" --resolve exemple.test:443:127.0.0.1 https://exemple.test/) == "le site" ]]'
check 'sans barre : redirige' code 308 "$site"
check 'page' code 200 "$site/"
check 'page d’un salon' code 200 "$site/j/ABC234"
js=$(web "$site/" | grep -o '/slaythetank/build/index-[^"]*\.js' | head -n 1)
check "code du jeu : $js" code 200 "https://exemple.test$js"
music=$(web "$site/assets/manifest.json" | grep -o '/assets/music/menu[^"]*' | head -n 1)
check 'musique, morceau par morceau' code 206 -H 'Range: bytes=0-99' "$site$music"
check 'version servie' version "$v"
check 'WebSocket du site' ws 101 https://exemple.test
check 'WebSocket d’un autre site refusé' ws 403 https://ailleurs.test
heard() { ss -ltnH "sport = :$1" | awk '{print $4}' | sort -u | tr '\n' ' '; }
check "jeu joignable de la machine seulement : $(heard 8792)" test "$(heard 8792)" = '127.0.0.1:8792 '
check "base joignable de la machine seulement : $(heard 5432)" bash -c '[[ -n $1 && ! $1 =~ (0\.0\.0\.0|\[::\]|\*): ]]' _ "$(heard 5432)"
check 'réglages lisibles de root seulement' bash -c '[[ $(stat -c "%a %U" /etc/angle-mort.env) == "600 root" ]]'
check 'le jeu ne tourne pas en root' bash -c '[[ $(ps -o user= -p "$(systemctl show -p MainPID --value angle-mort)" | cut -c1-9) == angle-mor* ]]'

echo '--- Compte et partie'
check 'inscription' api -f "$site/api/auth/register" -d '{"email":"a@exemple.test","password":"un long mot de passe 42","name":"Essai","lang":"fr","acceptTerms":true}'
check 'le cookie reste dans le dossier du jeu' grep -q $'\t/slaythetank\t' /tmp/bocal
check 'crée une partie sans e-mail confirmé' api -f "$site/api/lobbies" -d '{"visibility":"private","difficulty":0,"maxPlayers":1,"tank":"casemate"}'

echo '--- Sauvegarde et mises à jour'
check 'copie de la base' "$tool" backup
dump=$(find /var/lib/angle-mort-sauvegardes -name 'base-*.dump' | sort | head -n 1)
check 'copies lisibles de root seulement' bash -c '[[ $(stat -c %a /var/lib/angle-mort-sauvegardes) == 700 ]]'
check 'même version : ne fait rien' "$tool" update
other 99.0.0; other 99.1.0 panne; other 0.0.1
export ANGLE_MORT_FROM=/tmp/p-99.0.0; check 'nouvelle version' "$tool" update; check 'nouvelle version servie' version 99.0.0
check 'le compte est toujours là' bash -c "[[ $(count) == 1 ]]"
export ANGLE_MORT_FROM=/tmp/p-99.1.0; check 'version en panne refusée' not "$tool" update; check 'l’ancienne est de retour' version 99.0.0
check 'version en panne non réessayée aussitôt' "$tool" update
export ANGLE_MORT_FROM=/tmp/p-0.0.1; check 'jamais de retour en arrière' "$tool" update; check 'version inchangée' version 99.0.0
echo "99.2.0 $(printf '0%.0s' {1..64}) x86_64" > /tmp/p-0.0.1/version.txt; check 'empreinte fausse refusée' not "$tool" update
runuser -u postgres -- psql -q -c 'DELETE FROM users' angle_mort
check 'restauration' "$tool" restore "$dump"
check 'le compte est revenu' bash -c "[[ $(count) == 1 ]]"
echo pas une copie > /tmp/faux; check 'copie illisible refusée' not "$tool" restore /tmp/faux; check 'jeu toujours en service' version 99.0.0
check 'minuteries en place' systemctl is-active angle-mort-maj.timer angle-mort-sauvegarde.timer

echo '--- E-mails'
cat > /tmp/smtp.mjs << 'END'
import { createServer } from 'node:net'; import { appendFileSync } from 'node:fs';
createServer((s) => { let data = false; s.write('220 essai\r\n'); s.on('data', (b) => { for (const l of b.toString().split('\r\n')) {
  if (data) { appendFileSync('/tmp/recu', l + '\n'); if (l === '.') { data = false; s.write('250 ok\r\n'); } continue; }
  if (/^DATA/i.test(l)) { data = true; s.write('354 vas-y\r\n'); } else if (/^QUIT/i.test(l)) s.end('221 fin\r\n'); else if (l) s.write('250 ok\r\n'); } }); s.on('error', () => {}); }).listen(2525, '127.0.0.1');
END
/opt/angle-mort/actuel/node /tmp/smtp.mjs & mta=$!
answer() { { for l in "$@"; do sleep 0.4; printf '%s\n' "$l"; done; sleep 20; } | timeout 25 script -qec "$tool smtp" /dev/null; }
check 'essai raté : rien ne change' bash -c "$(declare -f answer); tool=$tool; ! answer 127.0.0.1 2599 '' '' jeu@exemple.test moi@exemple.test && ! grep -q SMTP_HOST /etc/angle-mort.env"
runuser -u postgres -- psql -q -c "UPDATE users SET email_verified_at = NULL, created_at = now() - interval '30 days'" angle_mort
check 'e-mails activés' bash -c "$(declare -f answer); tool=$tool; answer 127.0.0.1 2525 '' '' jeu@exemple.test moi@exemple.test | grep -q 'E-mails activés'"
check 'essai reçu' grep -q 'Angle Mort' /tmp/recu
check 'jeu en service, e-mails compris' bash -c "$tool status | grep -q 'E-mails : oui' && $tool status | grep -q '\"ok\":true'"
sleep 1; check 'les anciens comptes ne sont pas effacés' bash -c "[[ $(count) == 1 ]]"
check 'mot de passe oublié : accepté' api -f "$site/api/auth/forgot" -d '{"email":"a@exemple.test"}'
sleep 1; check 'lien dans le bon dossier' grep -q 'exemple.test/slaythetank/reset#token=3D\|exemple.test/slaythetank/reset#token=' /tmp/recu
kill "$mta"
eval "$(grep '^quoted()' /essai/vps/angle-mort.sh)"; odd=$'a\'b"c\\d$e #f'
printf 'X=%s\nY=%s\n' "$(quoted "$odd")" "$(quoted 'sans$rien #ici')" > /tmp/q.env
check 'mot de passe aux signes bizarres bien relu' test "$(systemd-run --pipe --wait -q -p EnvironmentFile=/tmp/q.env printenv X Y)" = "$odd"$'\nsans$rien #ici'

echo '--- Retrait'
check 'désinstalle' "$tool" uninstall
check 'plus aucun fichier' bash -c '[[ ! -e /opt/angle-mort && ! -e /etc/angle-mort.env && ! -e /usr/local/sbin/angle-mort ]] && ! systemctl list-unit-files | grep -q angle-mort'
check 'la base est gardée' bash -c "[[ $(count) == 1 ]]"
export ANGLE_MORT_FROM=/essai/paquet; check 'réinstalle sur la base existante' bash /essai/vps/angle-mort.sh install --url "$site"
check 'le compte est encore là' bash -c "[[ $(count) == 1 ]]"
echo "$((n - bad)) vérifications sur $n"; ((bad == 0))

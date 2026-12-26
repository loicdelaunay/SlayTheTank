#!/bin/bash
# shellcheck disable=SC1112,SC2174,SC2016 # apostrophes françaises ; dossier parent toujours présent ; textes développés plus loin
# Fabrique le paquet publié : le jeu construit, ses dépendances et son propre Node. Usage : deploy/vps/paquet.sh <dossier de sortie>
# Après « npm ci » et « npm run build ». Lancé par .github/workflows/publier.yml.
set -Eeuo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd); out=$(mkdir -p "${1:?dossier de sortie}" && cd "$1" && pwd)
version=$(node -p 'require(process.argv[1]).version' "$root/apps/server/package.json")
work=$(mktemp -d); trap 'rm -rf -- "${work:?}"' EXIT
app=$work/angle-mort; mkdir -p "$app/apps/server" "$app/apps/web"
[[ -f $root/apps/web/dist/index.html && -f $root/apps/server/dist/main.js ]] || { echo 'Lancez d’abord « npm run build ».' >&2; exit 1; }

# Dépendances du serveur seul, dans les versions exactes du verrou.
mkdir -p "$work/deps/packages/engine" "$work/deps/apps/server" "$work/deps/apps/web" "$work/deps/tools/assets"
for f in package.json package-lock.json packages/engine/package.json apps/server/package.json apps/web/package.json tools/assets/package.json; do cp "$root/$f" "$work/deps/$f"; done
(cd "$work/deps" && npm ci --ignore-scripts --no-audit --no-fund --omit=dev --workspace=@angle-mort/server --silent)

# PGlite ne sert qu'aux essais, et les liens vers le code source n'ont pas de sens hors du dépôt.
tar -C "$work/deps" --exclude=node_modules/@angle-mort --exclude=node_modules/@electric-sql --exclude=node_modules/.bin --exclude=node_modules/.package-lock.json -cf - node_modules | tar -C "$app" -xf -
cp "$root/apps/server/package.json" "$app/apps/server/"; cp -R "$root/apps/server/dist" "$app/apps/server/dist"
cp -R "$root/apps/web/dist" "$app/apps/web/dist"
install -m 755 "$(node -p process.execPath)" "$app/node"
cp "$root/LICENSE" "$app/"
[[ -z $(find "$app" -type l) ]] || { echo 'Le paquet contient des liens : refusé.' >&2; exit 1; }

tar -C "$work" --sort=name --owner=0 --group=0 --numeric-owner --mtime='2026-01-01' -czf "$out/angle-mort.tar.gz" angle-mort
printf '%s %s %s\n' "$version" "$(sha256sum < "$out/angle-mort.tar.gz" | cut -d' ' -f1)" "$(uname -m)" > "$out/version.txt"
cat "$out/version.txt"; du -h "$out/angle-mort.tar.gz"

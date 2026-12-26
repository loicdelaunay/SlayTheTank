# Angle Mort dans un dossier d'un site existant

Pour un serveur Debian x86_64 avec systemd et nginx, qui héberge déjà un site en https. Le paquet contient son propre Node ; PostgreSQL vient des dépôts de Debian.
Pour un domaine réservé au jeu, avec Docker, voir plutôt [`docs/DEPLOIEMENT.md`](../../docs/DEPLOIEMENT.md).

## Installer

```bash
curl -fsSLO https://raw.githubusercontent.com/loicdelaunay/SlayTheTank/<commit>/deploy/vps/angle-mort.sh
sudo bash angle-mort.sh install --url https://exemple.fr/slaythetank --maj-auto
```

Le jeu écoute sur `127.0.0.1:8792`. Copiez ensuite [`nginx.conf`](nginx.conf) dans `/etc/nginx/snippets/angle-mort.conf`, ajoutez
`include /etc/nginx/snippets/angle-mort.conf;` dans le bloc `server` en https du site, puis `nginx -t && systemctl reload nginx`.
Pour un autre dossier que `/slaythetank`, remplacez-le aussi dans la recette.

## Activer les e-mails

```bash
sudo angle-mort smtp
```

La commande demande les réglages, envoie un essai et n'enregistre que s'il part. Le mot de passe ne s'affiche pas et reste sur le serveur, dans un fichier lisible de `root` seulement.
Avant cela, on joue sans confirmer son adresse, mais un mot de passe oublié ne se récupère pas.

## Ce qui est créé

| Élément | Rôle |
|---|---|
| `/opt/angle-mort` | le jeu, deux dernières versions |
| `/etc/angle-mort.env` | réglages, lisibles de `root` seulement |
| `/usr/local/sbin/angle-mort` | cet outil ; il ne se met pas à jour tout seul |
| utilisateur `angle-mort` | fait tourner le jeu, sans aucun droit |
| `angle-mort.service` | le jeu, 768 Mo de mémoire au plus |
| `angle-mort-sauvegarde.timer` | copie de la base chaque nuit à 4 h 37, gardée 7 jours dans `/var/lib/angle-mort-sauvegardes` |
| `angle-mort-maj.timer` | avec `--maj-auto` : cherche une nouvelle version toutes les 2 minutes |
| PostgreSQL | paquet Debian, base `angle_mort`, joignable de la machine seulement, sans mot de passe |

**Données des joueurs** : e-mail, pseudo, mot de passe haché, progression, historique et parties en cours. Ajoutez `/var/lib/angle-mort-sauvegardes` à la sauvegarde du
serveur : une copie sur la même machine ne protège pas d'une panne de disque.

## Mises à jour

1. Changer `version` dans `apps/server/package.json`, puis envoyer sur GitHub.
2. GitHub lance tous les essais, installe le paquet sur un Debian 13 neuf et publie la version (`.github/workflows/publier.yml`). Un essai qui échoue ne publie rien.
3. Le serveur vérifie l'empreinte, copie la base et installe la nouveauté quand personne n'est relié, au plus tard 6 heures après. Si elle ne démarre pas, l'ancienne revient.
   Il ne revient jamais tout seul à un numéro plus ancien.

Qui peut écrire dans ce dépôt peut donc changer le site : protégez le compte GitHub par une double authentification.

## Au quotidien

| Commande | Effet |
|---|---|
| `angle-mort status` | version et état |
| `angle-mort update --now` | met à jour sans attendre |
| `angle-mort backup` | copie la base maintenant |
| `angle-mort restore <fichier>` | remet une copie ; la base d'avant est gardée sous un autre nom |
| `journalctl -u angle-mort -f` | journal du jeu (`angle-mort-maj` : celui des mises à jour) |

## Tout retirer

D'abord la ligne `include` du site et `/etc/nginx/snippets/angle-mort.conf`, puis `nginx -t && systemctl reload nginx`. Ensuite `angle-mort uninstall`.
La base, ses copies, l'utilisateur et PostgreSQL restent. Pour les effacer aussi, définitivement : `runuser -u postgres -- dropdb angle_mort`, puis supprimez
`/var/lib/angle-mort-sauvegardes`, et `apt purge 'postgresql*'` si rien d'autre ne s'en sert.

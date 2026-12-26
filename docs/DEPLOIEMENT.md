# Mettre Angle Mort en ligne sur un VPS

> Le jeu doit vivre dans un dossier d'un site existant (`monsite.fr/jeu`), sans Docker ? Voir [`deploy/vps/README.md`](../deploy/vps/README.md).

Pour un VPS sous **Debian 13** avec nginx, un nom de domaine et un compte SMTP. Aucune connaissance d'administration n'est supposée : copiez les blocs dans
l'ordre, une étape à la fois. Comptez une petite heure, dont l'essentiel d'attente.

**Ce qui sera installé.** nginx reste sur la machine et s'occupe du HTTPS. Le jeu et sa base de données tournent dans deux conteneurs Docker, sans rien
exposer sur Internet. Vos autres sites nginx ne sont pas touchés.

```
joueur ──HTTPS──▶ nginx (ports 80 et 443) ──▶ jeu (127.0.0.1:3000) ──▶ PostgreSQL (réseau interne)
```

**Machine conseillée** : 2 Go de mémoire (ou 1 Go avec de l'espace d'échange, voir la fin), 1 ou 2 processeurs, 10 Go libres.

Toutes les commandes se tapent sur le VPS, après `ssh vous@adresse-du-vps`. `sudo` demande votre mot de passe ; rien ne s'affiche pendant la frappe, c'est normal.

---

## 1. Faire pointer le domaine

Chez le vendeur de votre domaine, dans la zone DNS, créez un enregistrement (exemple pour `jeu.mondomaine.fr`) :

| Type | Nom | Valeur |
|---|---|---|
| A | `jeu` | l'adresse IPv4 du VPS |
| AAAA | `jeu` | l'adresse IPv6 du VPS, seulement si elle fonctionne |

Vérifiez au bout de quelques minutes, parfois une heure : la commande doit afficher l'adresse du VPS.

```bash
getent ahosts jeu.mondomaine.fr
```

## 2. Installer les programmes nécessaires

```bash
sudo apt update
sudo apt install -y ca-certificates curl git openssl nginx certbot
```

Puis Docker, depuis son dépôt officiel :

```bash
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/debian/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
sudo tee /etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/debian
Suites: trixie
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
```

Vérifiez : la dernière ligne doit contenir « Hello from Docker! » au milieu d'un court texte.

```bash
sudo docker run --rm hello-world
```

## 3. Ouvrir le pare-feu

Le jeu a besoin de trois ports : 22 (SSH), 80 et 443. **Une fois activé, `ufw` ferme tous les autres.** Si ce serveur fait déjà autre chose (e-mails, serveur de
jeu, console d'administration...), regardez d'abord ce qui écoute :

```bash
sudo ss -tulnp        # colonne « Local Address:Port »
```

Les lignes en `127.0.0.1` ou `[::1]` ne sont pas concernées. Pour chaque autre service à garder joignable, autorisez son port avant d'activer le pare-feu, par exemple
`sudo ufw allow 25/tcp`. Puis :

```bash
sudo apt install -y ufw
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
sudo ufw status
```

- **Si votre SSH n'utilise pas le port 22**, remplacez `OpenSSH` par votre port (`sudo ufw allow 2222/tcp`) **avant** `ufw enable`, sinon vous perdrez l'accès.
- Beaucoup d'hébergeurs ont en plus un pare-feu dans leur console web : ouvrez-y aussi 80 et 443.
- N'ouvrez ni 3000 ni 5432 : le jeu et la base n'ont pas à être joignables de l'extérieur.

## 4. Récupérer le jeu

```bash
sudo git clone https://github.com/VOTRE-COMPTE/SlayTheTank.git /opt/angle-mort
cd /opt/angle-mort
```

## 5. Installer

Préparez les réglages de votre fournisseur d'e-mails : serveur SMTP, port (587 le plus souvent), identifiant, mot de passe. Puis :

```bash
sudo deploy/install.sh
```

Le script pose quelques questions, puis :

1. écrit les réglages dans `deploy/.env` (lisible par root seulement) et crée le mot de passe de la base ;
2. construit le jeu et le démarre avec sa base ;
3. obtient le certificat HTTPS auprès de Let's Encrypt et installe le site nginx ;
4. programme une sauvegarde chaque nuit et fait la première.

Il finit par « Le jeu est en ligne ». S'il s'arrête sur une erreur, corrigez puis relancez-le : ce qui est déjà fait est gardé.

## 6. Vérifier

```bash
sudo deploy/test-mail.sh votre@adresse      # un e-mail d'essai doit arriver
sudo docker compose -f deploy/compose.yml ps   # app et db : « healthy »
```

Puis, dans un navigateur : ouvrez votre adresse, créez un compte, confirmez l'e-mail, lancez une partie. Essayez aussi depuis un téléphone en 4G, et une partie à deux.

## 7. Que les e-mails n'arrivent pas en indésirables

Trois enregistrements DNS prouvent que vos e-mails viennent bien de vous. Les valeurs exactes sont dans l'espace client de votre fournisseur SMTP, souvent sous
« Authentification du domaine ». Ils se créent sur le domaine de l'adresse d'expédition (`MAIL_FROM`).

| Rôle | Type | Nom | Exemple de valeur |
|---|---|---|---|
| **SPF** : qui a le droit d'envoyer | TXT | `@` (ou le sous-domaine) | `v=spf1 include:spf.fournisseur.fr ~all` |
| **DKIM** : signature des messages | TXT ou CNAME | `selecteur._domainkey` | fournie telle quelle par le fournisseur |
| **DMARC** : que faire des faux | TXT | `_dmarc` | `v=DMARC1; p=none; rua=mailto:vous@mondomaine.fr` |

- Un domaine n'a qu'**un seul** enregistrement SPF. S'il en existe déjà un, ajoutez-y le `include:` au lieu d'en créer un deuxième.
- Gardez `p=none` quelques semaines, puis passez à `p=quarantine` si tout arrive bien.
- Pour contrôler : envoyez l'e-mail d'essai à l'adresse donnée par https://www.mail-tester.com et lisez la note.

---

## Mettre à jour

```bash
cd /opt/angle-mort
sudo deploy/update.sh
```

La nouvelle version est construite pendant que l'ancienne tourne, la base est sauvegardée, puis le jeu redémarre. La coupure dure une dizaine de secondes : les joueurs voient une page
d'attente ou « reconnexion », et **les parties en cours reprennent où elles en étaient**. Si la nouvelle version ne démarre pas, l'ancienne revient toute seule. Relancer `install.sh` offre la même protection.

Si la mise à jour change aussi les réglages de nginx ou des sauvegardes, le script le dit à la fin : lancez alors `sudo deploy/install.sh`, qui ne repose pas les questions.

Mettez aussi le système à jour de temps en temps : `sudo apt update && sudo apt upgrade`. Pour les correctifs de sécurité automatiques : `sudo apt install unattended-upgrades`.

## Retour arrière

La version précédente est gardée sur le serveur :

```bash
sudo deploy/rollback.sh
```

La base n'est pas modifiée. Si la nouvelle version avait changé son organisation et que l'ancienne la refuse, remettez aussi la sauvegarde faite juste avant la mise à jour
(son nom finit par `avant-maj`), comme ci-dessous. Ce qui a été joué entre-temps est alors perdu.

## Sauvegardes

Chaque nuit vers 4 h 17, dans `/var/backups/angle-mort`. Les 14 dernières sont gardées, plus une par semaine pendant 8 semaines.

```bash
sudo ls -lh /var/backups/angle-mort                      # les voir
sudo deploy/backup.sh                                    # en faire une maintenant
sudo deploy/restore.sh /var/backups/angle-mort/<fichier>.dump   # en remettre une
systemctl list-timers angle-mort-backup.timer            # prochaine sauvegarde
```

`restore.sh` charge d'abord la sauvegarde à part : si elle est abîmée, rien ne change. Il sauvegarde aussi la base actuelle avant de la remplacer. Si l'échange échoue, le jeu
redémarre sur la base d'avant.

**Ces sauvegardes sont sur le VPS : s'il disparaît, elles aussi.** Copiez-en une chez vous de temps en temps, avec `deploy/.env`. Elles contiennent les adresses e-mail de vos joueurs :
rangez-les en lieu sûr. Depuis votre ordinateur :

```bash
ssh -t vous@adresse-du-vps 'sudo install -m 600 -o $USER "$(sudo find /var/backups/angle-mort -name "*.dump" | sort | tail -1)" ~/angle-mort.dump'
scp vous@adresse-du-vps:angle-mort.dump .
```

**Changer de serveur** : refaites les étapes 1 à 5 sur le nouveau, copiez-y la sauvegarde, puis `sudo deploy/restore.sh <fichier>`.

## Changer un réglage

```bash
sudo nano /opt/angle-mort/deploy/.env          # Ctrl+O pour enregistrer, Ctrl+X pour quitter
sudo docker compose -f /opt/angle-mort/deploy/compose.yml up -d
```

**Pour `PUBLIC_URL` (changement de domaine) ou `APP_PORT`**, remplacez la deuxième commande par `sudo /opt/angle-mort/deploy/install.sh` : nginx et le certificat HTTPS
dépendent aussi de ces deux réglages, et le site ne répondrait plus. Un nouveau domaine doit d'abord pointer vers le VPS (étape 1).

Entourez d'apostrophes simples toute valeur contenant un espace, un `$` ou un `#`. Chaque réglage est expliqué dans `apps/server/.env.example`. Ne changez pas `POSTGRES_PASSWORD` ici :
la base garde le mot de passe de son premier démarrage.

---

## Si quelque chose ne va pas

Les deux journaux à lire en premier :

```bash
sudo docker compose -f /opt/angle-mort/deploy/compose.yml logs --tail 50 app
sudo tail -n 30 /var/log/nginx/angle-mort.error.log
```

| Ce que vous voyez | Cause probable et remède |
|---|---|
| « Let's Encrypt n'a pas pu vérifier » | Le domaine ne pointe pas encore vers le VPS (étape 1), le port 80 est fermé (étape 3), ou un enregistrement AAAA mène ailleurs. Après 5 échecs, attendez une heure |
| « nginx refuse la configuration » | Lisez la ligne `[emerg]`. `unknown directive "http2"` : nginx est trop ancien, il faut la version 1.25.1 ou plus (Debian 13 fournit la 1.26) |
| nginx : `mkdir() ... failed` | Un dossier de travail de nginx manque : `sudo mkdir -p /var/lib/nginx`, puis relancez `install.sh` |
| Un autre site s'affiche à la place du jeu | Le même nom est déjà déclaré ailleurs : `grep -rn server_name /etc/nginx/sites-enabled` |
| `port is already allocated` ou `address already in use` | Le port 3000 est pris. Mettez `APP_PORT=3100` dans `deploy/.env`, puis relancez `install.sh` |
| « Docker a déjà supprimé l'image de la version en service » | Le jeu a été reconstruit à la main (`docker compose build`). Répondre oui installe la nouvelle version, mais sans retour automatique si elle ne démarre pas. Utilisez toujours `update.sh` ou `install.sh`, qui gardent l'ancienne |
| Page « La colle sèche » qui dure | Le jeu ne tourne pas. Regardez son journal ; `Configuration incomplète` indique le réglage manquant |
| Le jeu s'ouvre mais la partie reste sur « connexion » | `PUBLIC_URL` doit être exactement l'adresse du navigateur (avec `https://`, sans barre finale). Un relais comme Cloudflare doit autoriser les WebSockets |
| `test-mail.sh` : `Invalid login` | Identifiant ou mot de passe SMTP. Certains fournisseurs exigent un mot de passe d'application |
| `test-mail.sh` : `ETIMEDOUT` | Le VPS bloque ce port. Essayez 465 (`SMTP_SECURE=true`) ou 587 (`false`) ; le port 25 est presque toujours bloqué |
| La construction s'arrête sur `Killed` | Mémoire insuffisante : ajoutez de l'espace d'échange (ci-dessous) |
| `password authentication failed` | `POSTGRES_PASSWORD` a été changé après le premier démarrage : remettez l'ancien |
| Disque plein | `sudo docker system df`, puis `sudo docker builder prune` |

**Ajouter 2 Go d'espace d'échange** (petits VPS) :

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

**Arrêter le jeu** : `sudo docker compose -f /opt/angle-mort/deploy/compose.yml stop` (et `up -d` pour le relancer). N'ajoutez jamais `-v` à `down` : cela efface la base.

## Données personnelles

Le jeu garde l'e-mail, le nom, le mot de passe sous forme chiffrée à sens unique et l'historique des parties. Le journal nginx du jeu contient des adresses IP ; Debian le supprime au bout de 14 jours.
Les jetons des liens reçus par e-mail n'y sont pas écrits : pour les pages qui les reçoivent (`/verify`, `/reset`, `/login`, `/register`), nginx ne tient pas de journal d'erreurs. Un joueur peut exporter ou supprimer son compte depuis le jeu ; il reste ensuite dans les sauvegardes jusqu'à leur effacement (environ 10 semaines).

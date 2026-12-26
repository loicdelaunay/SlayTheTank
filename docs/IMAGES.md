# Images et musiques : mode d'emploi

Le jeu fonctionne sans aucune image générée : des dessins provisoires prennent leur place. Cet outil les remplace, une par une, par des
images de maquettes au 1/35 (Nano Banana 3, `gemini-nano-banana-3`) et ajoute la musique (Lyria 3 Pro, `lyria-3-pro-preview`), sur Vertex AI.

Toutes les commandes se lancent à la racine du dépôt :

```bash
npm run assets -w @angle-mort/assets -- <commande>
```

Aucune commande ne dépense sans `--yes` : sans cette option, elle affiche seulement le devis.

## 1. L'accès à Google Cloud

À faire une fois, dans un terminal où `gcloud` est connecté à votre compte (ou dans Cloud Shell, déjà prêt : https://shell.cloud.google.com).
Remplacez `mon-projet` par l'identifiant de votre projet (`gcloud projects list`).

```bash
PROJET=mon-projet
COMPTE=angle-mort-images@$PROJET.iam.gserviceaccount.com

# Active Vertex AI et le stockage
gcloud services enable aiplatform.googleapis.com storage.googleapis.com --project=$PROJET

# Un compte de service réservé à cet outil, avec le seul droit d'appeler les modèles
gcloud iam service-accounts create angle-mort-images --display-name="Images Angle Mort" --project=$PROJET
gcloud projects add-iam-policy-binding $PROJET --member="serviceAccount:$COMPTE" --role=roles/aiplatform.user --condition=None

# Un seau privé pour les échanges, et le droit d'y écrire
gcloud storage buckets create gs://$PROJET-angle-mort --project=$PROJET --location=EU \
  --uniform-bucket-level-access --public-access-prevention --soft-delete-duration=0
gcloud storage buckets add-iam-policy-binding gs://$PROJET-angle-mort --member="serviceAccount:$COMPTE" --role=roles/storage.objectAdmin

# La clé
gcloud iam service-accounts keys create ~/angle-mort-key.json --iam-account=$COMPTE
```

### Lire la clé

La clé est le fichier `~/angle-mort-key.json`. C'est du texte : il contient l'identifiant du projet, l'adresse du compte de service et la clé
privée. **Google ne donne ce fichier qu'une fois, à sa création.** Une clé perdue ne peut pas être relue, ni dans la console ni avec `gcloud` :
il faut en créer une autre (dernière commande ci-dessus), puis supprimer l'ancienne.

Pour voir à quoi correspond un fichier de clé sans afficher sa partie secrète :

```bash
node -p "const k = JSON.parse(fs.readFileSync(process.argv[1], 'utf8')); ({ projet: k.project_id, compte: k.client_email, cle: k.private_key_id })" ~/angle-mort-key.json
```

Pour voir les clés encore valables d'un compte (leurs numéros et leurs dates, jamais leur contenu) :

```bash
gcloud iam service-accounts keys list --iam-account=$COMPTE --managed-by=user
```

### La donner à l'outil

L'outil lit la variable `GCP_SA_KEY_B64` : le contenu du fichier, encodé en base64 sur une seule ligne.

| Système | Poser la variable pour le terminal ouvert |
|---|---|
| Linux, Cloud Shell | `export GCP_SA_KEY_B64="$(base64 -w0 ~/angle-mort-key.json)"` |
| macOS | `export GCP_SA_KEY_B64="$(base64 -i ~/angle-mort-key.json)"` |
| Windows (PowerShell) | `$env:GCP_SA_KEY_B64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\angle-mort-key.json"))` |

Pour obtenir le texte à coller ailleurs (réglage d'environnement d'une session distante, par exemple) : `base64 -w0 ~/angle-mort-key.json; echo`.
Copiez toute la ligne. Le base64 n'est pas un chiffrement : cette ligne vaut la clé elle-même.

- Ne la mettez jamais dans le dépôt (il est public), un e-mail ou une conversation.
- Si elle a fuité, ou une fois les images finies : `gcloud iam service-accounts keys delete <numéro> --iam-account=$COMPTE`.

### Vérifier

```bash
npm run assets -w @angle-mort/assets -- check
```

Gratuit. Chaque point en échec indique quoi faire. Lyria n'a pas de test gratuit : son accès se vérifie au premier morceau (0,08 $).

Réglages facultatifs : `ASSETS_BUCKET` (autre nom de seau) et `ASSETS_BUDGET_USD` (plafond plus bas que 100 $).

## 2. La marche à suivre

```bash
a() { npm run -s assets -w @angle-mort/assets -- "$@"; }   # raccourci, pour ce terminal

a sample --yes          # 1. planche test : 12 images variées (environ 0,25 $)
a fetch --wait          # 2. attend la fin et range les images
a sheet --png           # 3. planche-contact : tools/assets/work/planche.html et planche-1.png
```

**Arrêtez-vous là et regardez.** Si le style ne va pas, corrigez `tools/assets/src/style.ts` et relancez `sample --yes` : les consignes ayant changé,
de nouvelles images sont demandées. Deux des sujets, le Moustique et la Forteresse, sont ceux de la maquette de référence (`docs/da/`).

Une fois le style validé :

```bash
a pick --auto                       # 4. choisit la planche test, puis en fait des références de style (conseillé)
a ref enemy enemy/forteresse        #    lumière et matières de cette image pour tous les ennemis
a submit --variants 2 --yes         # 5. tout le reste, 2 prises par sujet (environ 16 $)
a fetch --wait && a sheet          # 6. ouvrir planche.html, cliquer sur les meilleures prises, « Copier »
a pick enemy/moustique=b002-14 ...  # 7. coller les choix ici (ou pick --from choix.txt, cherché dans le dossier courant)
a upscale-bg --yes                  # 8. décors choisis en 2K (environ 0,05 $ pièce)
a music --only menu --yes           # 9. un morceau pour essayer l'accès à Lyria (0,08 $)
a music --yes                       #    les 15 autres (1,20 $)
a pick --auto --only 'music/*'      #    après écoute dans planche.html
a publish                           # 10. écrit apps/web/public/assets
```

Une image publiée remplace aussitôt son dessin provisoire. Le nom du fichier porte une empreinte de son contenu (`moustique.1a2b3c4d.webp`) : une image refaite change de nom, et aucun
navigateur ne garde l'ancienne. On peut publier au fur et à mesure et recommencer autant que l'on veut.

**À enregistrer dans git après chaque étape payante** : `tools/assets/ledger.json` (dépenses et lots en cours), `tools/assets/picks.json` (choix) et
`apps/web/public/assets`. Les images brutes restent dans `tools/assets/work`, hors de git, et dans le seau.

## 3. Bon à savoir

| Situation | Que faire |
|---|---|
| Un lot reste « en file d'attente » | Normal : souvent moins de 24 h, jusqu'à 72 h d'attente en période chargée. On peut éteindre la machine et relancer `fetch` plus tard |
| Besoin d'une image tout de suite | `submit --only enemy/moustique --online --yes` : immédiat, au plein tarif (environ 0,04 $) |
| Une image est « refusée par le filtre » | Relancez la même commande `submit` : seules les manquantes sont redemandées, avec une variante de consigne. Si le refus persiste, changez le champ `art` du sujet |
| Un tank regarde du mauvais côté | Bouton « Miroir » de la planche, ou `pick enemy/x=b002-3:flip` |
| Aucune prise ne convient | `submit --only card/x --variants 2 --more --yes` |
| « fond opaque » | Le modèle a peint un fond : la prise n'est pas publiable, prenez-en une autre |
| Nouvelle machine, dossier `work` vide | `fetch --again` retélécharge du seau ce qui a déjà été payé, sans nouvelle dépense |
| Coupure pendant un envoi | Relancez `status` : l'outil retrouve le lot chez Google ou annule la réservation. Il n'envoie jamais deux fois sans le dire |
| « impossible à rattacher » | Google a renvoyé des images sans qu'on reconnaisse leur demande. Elles sont payées et rangées dans `tools/assets/work/a-rattacher/<lot>`, avec le texte reçu ; `attendues.txt` donne les noms des prises en attente. Pour en adopter une, déplacez-la dans `tools/assets/work/raw` sous ce nom (par exemple `enemy/moustique/b002-14.png`). `submit` ne les redemande pas, sauf avec `--more` |
| « Le registre ne connaît pas N envois déjà payés » | `ledger.json` est en retard sur le seau : récupérez sa dernière version (`git pull`, ou l'autre machine). Rien n'est envoyé tant que le compte est faux |
| « Registre de dépenses absent » | Le fichier est versionné : `git checkout -- tools/assets/ledger.json` |
| « deux appels de suite sans résultat » | Le plus souvent, la connexion coupe pendant les réponses : l'outil s'arrête au lieu de payer à l'aveugle. Ces deux appels sont comptés comme payés |
| Un lot lancé par erreur | `cancel b003`. Les images déjà faites restent facturées |
| `403` au lancement d'un lot alors que `check` passe | L'agent de service de Vertex doit lire le seau : `gcloud beta services identity create --service=aiplatform.googleapis.com --project=$PROJET`, puis donnez `roles/storage.objectAdmin` sur le seau à l'adresse affichée |
| Musique qui boucle mal | Écoutez, notez les instants, puis `pick music/menu=m004-1:loop=3.2-98.5`. Une boucle qui dépasse la fin du morceau est refusée |
| Un seul morceau à refaire | `music --only boss-2 --more --yes` (0,08 $) |

**Motifs** : `--only card` (une famille), `--only 'card/casemate-*'`, `--only enemy/juge,relic/billard-craie`. Familles : `tank`, `enemy`, `card`, `relic`, `potion`, `event`, `bg`.

**Sujets** : ils viennent du champ `art` du contenu (`packages/engine/src/content/`). Modifier un `art` ou le style ne touche pas aux images déjà publiées ; `submit` redemandera
seulement les sujets concernés. `prompts` écrit toutes les consignes dans `tools/assets/work/consignes.md` pour les relire avant de payer.

## 4. Ce que ça coûte

Tarifs Vertex AI relevés le 26 décembre 2026.

| Élément | Prix |
|---|---|
| Image en lot, 1K | 0,0168 $ + environ 0,004 $ de réflexion du modèle |
| Image en ligne, 1K | 0,0336 $ + environ 0,008 $ |
| Décor agrandi en 2K, en ligne | environ 0,052 $ |
| Morceau Lyria 3 Pro, en ligne (pas de lot possible) | 0,08 $ |
| Tout le jeu (383 images, 16 morceaux) | environ 9 $ à 1 prise par sujet, 17 $ à 2, 26 $ à 3 |

Le **plafond de 100 $** est écrit dans le code. Avant chaque envoi, l'outil réserve dans `ledger.json` plus que l'estimation (environ 0,033 $ par image en lot, de quoi couvrir près de quatre fois la
réflexion habituelle du modèle, que rien ne borne chez Google) et refuse si le total dépasserait le plafond. À l'arrivée, la réservation est remplacée par le coût calculé d'après les jetons annoncés par Google.
Un appel dont la réponse s'est perdue, même coupée au milieu, est compté comme payé. Avant de payer, l'outil compare aussi le registre avec le seau : s'il y manque un envoi, il refuse.
Ce calcul ne remplace pas la facture : créez aussi une alerte de budget dans Google Cloud (Facturation, Budgets et alertes). Le stockage du seau coûte quelques centimes par mois ;
videz-le quand tout est publié et versionné.

## 5. Avant de vendre le jeu

- Toutes ces images et musiques portent un filigrane invisible qui indique leur origine. Il ne se voit ni ne s'entend.
- Steam demande de déclarer les contenus générés par IA dans la fiche du jeu.
- Lyria 3 Pro est en version « Preview » : Google autorise l'usage commercial, selon ses conditions « Pre-GA ». Relisez-les avant la vente.
- Regardez chaque image avant de la publier : aucun texte, insigne, drapeau ou char réel ne doit s'y trouver. L'outil ne sait pas le vérifier à votre place.

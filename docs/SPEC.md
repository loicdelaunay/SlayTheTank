# Angle Mort : règles et cahier des charges

Roguelike deckbuilder de tanks dans un univers de maquettes au 1/35. Navigateur, solo et coop de 1 à 4.
Ce document fait foi. Types : `packages/engine/src/types.ts`.

## 1. Décisions du client

| Sujet | Décision |
|---|---|
| Direction artistique | Maquette 1/35 (référence : `docs/da/maquette-reference.png` et `.html`). Tanks, insignes et factions 100 % fictifs |
| Structure | Fidèle au genre : carte à embranchements, 3 énergies, 5 cartes par tour, intentions visibles, marchand, repos, élites, boss, artefacts. Contenu 100 % original |
| Perforation | Chance de percer = 50 % ± 10 points par point d'écart PEN − blindage, bornée à 0–100 |
| Usure | −1 blindage par ricochet, des deux côtés, jusqu'à la fin du combat |
| Ricochet | L'obus part vers le voisin annoncé, à 50 % de dégâts, une fois, avec un nouveau jet, sur le Flanc |
| Défense | Blindage (chance de percer) + Renfort (points qui absorbent, perdus au tour suivant) |
| Facettes | Avant (par défaut) et Flanc = moitié du blindage avant, arrondie en dessous |
| Tanks v1 | Casemate, Billard, Rempart, Démonteur. Classes complètes |
| Contenu v1 | 3 actes, 200 cartes, 80 artefacts, 42 ennemis, 24 événements, 20 consommables, 10 niveaux de difficulté |
| Coop | Tour simultané, 1 à 4 joueurs, par lien ou salon public. Signaux prédéfinis, pas de chat |
| Fin de tour | Quand tous sont « Prêt ». Reconnexion à tout moment ; après 60 s d'absence, vote pour finir le tour de l'absent |
| Tir croisé | Ton premier obus du tour sur un ennemi déjà touché ce tour par un allié frappe le Flanc |
| Tank détruit | Hors combat, puis retour à 1 PV si l'équipe gagne. Butin individuel, route votée à la majorité (égalité : tirage) |
| Progression | Niveau 1 à 10 par tank : l'expérience débloque peu à peu cartes et artefacts (§ 4.1). Paliers de difficulté 0 à 10 par tank, ouverts un par un en gagnant. Historique, collection. Aucun bonus de puissance permanent |
| Appareils | Ordinateur et téléphone à égalité. Français et anglais |
| Comptes | E-mail + mot de passe, SMTP du client |
| Hébergement | VPS Debian 13, derrière le nginx existant, nom de domaine et HTTPS |
| Dépôt | Public, tous droits réservés |
| Vente | Navigateur gratuit d'abord, Steam plus tard : aucun paiement en v1 |

## 2. Vocabulaire affiché

| Notion | FR | EN | Notes |
|---|---|---|---|
| shot / maneuver / system / malus | Tir / Manœuvre / Système / Panne | Shot / Maneuver / System / Fault | types de carte |
| energy | Énergie | Energy | pots de peinture |
| plating | Renfort | Plating | |
| armor | Blindage | Armor | icône bouclier |
| pen | PEN | PEN | icône obus |
| front / flank | Avant / Flanc | Front / Flank | |
| scrap (monnaie) | Ferraille | Scrap | |
| parts (Démonteur) | Pièces | Parts | |
| exhaust | Épuise | Exhaust | |
| ethereal | Volatile | Ethereal | |
| retain | Conservée | Retain | |
| innate | Innée | Innate | |
| carte améliorée | peinte (pièce grise → pièce peinte) | painted | |
| relic / potion | Artefact / Ravitaillement | Relic / Supply | |

Altérations : `puissance` Puissance / Power ; `calibrage` Calibrage / Calibration ; `visee` Visée / Aim ; `reactif` Blindage réactif /
Reactive Armor ; `fumigene` Fumigène / Smoke ; `reparation` Réparation / Repair Crew ; `vernis` Vernis / Varnish ; `soudure` Soudure /
Welding ; `blocage` Arc-boutement / Bracing ; `fissure` Fissuré / Cracked ; `enraye` Enrayé / Jammed ; `dessoude` Dessoudé / Unsoldered ;
`incendie` Incendie / Fire ; `dechenille` Déchenillé / Detracked ; `aveugle` Aveuglé / Blinded ; `cadence` Cadence / Fire Rate ; `elan` Élan /
Momentum ; `breche` Brèche / Breach ; `mine` Mine / Mine.

## 3. Le combat

### 3.1 Résolution d'un obus
Blindage et PEN sont en **millimètres**. Constantes : `SHOT`, `AMMO`, `MINE`, `TURRET`, `TANK_RULE` dans `balance.ts`.

Pour chaque obus tiré par A sur B :
1. **Facette** : Flanc si le mod `flank`, si B est `dechenille`, si c'est un rebond, un renvoi, ou un **tir croisé** ; sinon Avant.
2. **Blindage opposé** : `armor` de B sur l'Avant, `floor(armor / 2)` sur le Flanc. Jamais négatif.
3. **PEN** = pen de la carte + `calibrage` + `visee` (consommée par le 1er obus de la carte) + mods `pen` (+ `flankPen` au Flanc) − 40 si A est
   `aveugle` − 40 si B a `fumigene`.
4. **Chance** : 100 % si PEN ≥ blindage, sinon −2 points par mm manquant, jamais sous 0. `force` prime sur tout.
5. **Jet** sur le flux aléatoire `shot`.
   - **Perce** : dégâts = `(dmg + puissance + élan + mods dmg)` × 0,75 si A `enraye` × 1,5 si B `fissure` × (1 + 0,10 par **Brèche** de B)
     × (1 + 0,25 par palier de **surperforation**), arrondi en dessous une seule fois. Le Renfort absorbe d'abord (sauf `ignorePlating` et
     Charge creuse), le reste touche les PV. Si B a `reactif` X, A perd X PV (direct, pas de jet).
   - **Ricoche** : aucun dégât (sauf Explosif). B subit l'**usure** : −20 mm (+ `wear`, + `tearOnRicochet`) jusqu'à la fin du combat.
     L'obus **rebondit** s'il lui reste un rebond (1 par défaut + `bounces`).
6. **Surperforation** (Perforant des joueurs) : un palier par tranche entière de 50 mm de PEN au-dessus du blindage.
7. **Brèche** : chaque percée d'un joueur en laisse 1 sur l'ennemi (Charge creuse 2, petit calibre 0), jusqu'à la fin du combat, sans maximum.
   Les ennemis n'en laissent pas et ne surperforent pas.
8. **Rebond** : vers le voisin annoncé de B = premier ennemi en vie à droite, sinon premier en vie à gauche. Dégâts × `bounceDmgPct` (50 % par
   défaut, arrondi en dessous) + `bounceDmg`, PEN + `bouncePen`, sur le Flanc, nouveau jet. Un obus peut revenir sur une cible déjà touchée.
   Sans voisin, l'obus est perdu (exception : Billard). `pierceBounces` : nombre de rebonds permis même après avoir percé.
9. **Usure et arrachage** : ce qu'un joueur arrache à un ennemi (ricochet, `tear`, `armor` négatif) déclenche `tear`, `x` = mm arrachés. L'usure
   compte donc comme un arrachage, et les textes le disent. Le blindage ne descend pas sous 0.
10. Un obus d'un joueur ne vise ni ne blesse jamais un joueur. Un obus ennemi qui ricoche sur un joueur est perdu (exception : Rempart).
11. Obus multiples (`hits`) : résolus l'un après l'autre. Si la cible meurt, les obus restants visent le voisin annoncé.

| Type (`ammo`) | Ce qu'il a de propre |
|---|---|
| Perforant `ap` (défaut) | profite de la surperforation |
| Sous-calibré `apcr` | très forte PEN, dégâts modestes |
| Charge creuse `heat` | ignore le Renfort, 2 Brèches, ne rebondit jamais |
| Explosif `he` | 50 % des dégâts même sans percer, arrache 20 mm à chaque impact, ne rebondit pas |
| Incendiaire `fire` | 2 Incendie à chaque impact, +1 par Brèche déjà ouverte s'il perce |
| Petit calibre `mg` | rafale : +1 obus par `cadence`, pas de Brèche, n'use que 5 mm |

Exemple de référence (en test) : obus PEN 140, 9 dégâts, sur un blindage 180 (voisin de gauche, blindage 60) : 20 %. S'il ricoche, la cible passe
à 160 et l'obus frappe le Flanc 30 du voisin à 100 % pour 4 dégâts. L'obus suivant a 60 %.

### 3.2 Tour
- **Début du tour des joueurs** : `fumigene` −1, Renfort remis à 0 (sauf `platingKept`, ou `blocage`, qui perd alors 1), blindage temporaire expiré, `incendie` (perte X, puis −1),
  énergie = 3 + mods, pioche 5 + mods (la main garde les cartes Conservées, maximum 10), déclencheurs `turnStart`.
- **Actions** : les joueurs jouent en même temps ; le serveur applique les actions une par une dans l'ordre d'arrivée.
- **Prêt** : quand tous les joueurs en vie sont prêts et sans choix en attente, fin du tour : `turnEnd`, `soudure`, `reparation`, pannes en main, Volatile,
  défausse de la main, puis −1 aux altérations à durée des joueurs. Un joueur prêt peut annuler tant que le tour n'est pas fini.
- **Tour des ennemis** : pour tout leur camp à la fois, `fumigene` −1, Renfort à 0 (sauf `blocage`) et blindage temporaire retiré ; puis, de gauche à droite : début (`incendie`), exécution
  de l'intention, fin (−1 aux altérations à durée). Puis chacun annonce son intention suivante et ses cibles.
- **Durées**. À la fin du tour de leur porteur : `fissure`, `enraye`, `dessoude`, `dechenille`, `aveugle`. Une altération posée par un ennemi
  pendant son tour n'est pas décomptée avant la fin du prochain tour du joueur.
  Au DÉBUT du tour de leur camp, après avoir servi : `fumigene` et `blocage`. 1 Fumigène protège donc un tour adverse complet, 1 Arc-boutement
  garde le Renfort une fois ; le nombre affiché est celui des tours encore couverts.
- `incendie` : ce qu'il détruit revient à la dernière unité qui l'a posé (statistiques, « quand tu détruis un ennemi »).
- **Surrégime** : à partir du tour 12, au début de chaque tour des joueurs, tous les ennemis gagnent 2 `puissance` et 40 mm de `calibrage`,
  puis 1, 2, 3… fois ce gain les tours suivants (`overdriveStep`) : il doit dépasser des défenses qui montent à chaque tour
  (événement `overdrive`, mot-clé dans l'aide, annoncé à l'écran deux tours avant). Aucun combat ne peut durer indéfiniment.
- `vernis` X : annule les X prochaines altérations négatives reçues.
- Limite de sécurité : 100 cartes jouées par joueur et par tour ; 50 déclenchements imbriqués. Une carte gratuite ne doit pas pouvoir y mener seule :
  elle s'épuise si elle se remplace, ou son effet répétable est limité par tour.

### 3.3 Coop
- PV ennemis × [1 ; 2,4 ; 3,9 ; 5,6] selon le nombre de joueurs (arrondi). Blindage inchangé.
- Joueurs visés par attaque : [1 ; 2 ; 2 ; 3] joueurs différents en vie, tirés en privilégiant ceux que les autres ennemis ne visent pas.
  Dégâts ennemis × [1 ; 1,1 ; 1,5 ; 1,45]. Une altération « target » touche les mêmes joueurs ; `foes` les touche tous.
  Constantes regroupées dans `balance.ts`, réglées par simulation (`docs/EQUILIBRAGE.md`).
- Si une cible annoncée est hors combat, l'ennemi vise un autre joueur en vie.
- Si un joueur quitte le combat, les PV (actuels et max) des ennemis en vie sont multipliés par le rapport des deux coefficients, arrondis, minimum 1.
- Tour d'un absent passé après vote, hors combat : butin sans choix ramassé ; dans un événement, la première option ouverte sans contrepartie
  (ni PV, ni ferraille, ni Panne, ni choix dans le paquet, ni tirage qui peut en coûter), sinon aucune.

### 3.4 Les quatre tanks
| Tank | PV | Blindage | Règle propre |
|---|---|---|---|
| **Casemate** (chasseur de chars) | 74 | 100 | **Traversée** : un obus qui perce avec au moins 100 mm de marge continue et frappe l'Avant de l'ennemi suivant (à droite, sinon rien), à pleins dégâts, avec son propre jet. **Affût** : chaque énergie non dépensée en fin de tour donne 40 mm de `visee` |
| **Billard** (char léger) | 76 | 90 | **Carambolage** : ses obus gardent 100 % de leurs dégâts en rebondissant, gagnent +4 dégâts et +20 mm par rebond et rebondissent jusqu'à 3 fois. Sans voisin, l'obus revient sur le Flanc de la même cible |
| **Rempart** (char lourd) | 80 | 120 (160 de face) | **Renvoi** : un obus ennemi qui ricoche sur lui repart vers son tireur avec 50 % de ses dégâts, sur le Flanc, avec un jet (PEN de l'obus). **Postures** : une fois par tour gratuitement, `face` (+40 mm à l'Avant, Flanc à 0) ou `mobile` (+1 carte piochée au début du tour). Commence `mobile`. Lourd : pioche 4 cartes par tour au lieu de 5 |
| **Démonteur** (char du génie) | 78 | 100 | **Récupération** : chaque tranche de 20 mm arrachée d'un coup à un ennemi, par lui ou un allié, lui donne 1 Pièce. Les Pièces se gardent pendant le combat et se dépensent avec ses cartes |

Ces règles sont codées dans le moteur (`tanks.ts` + `combat.ts`) ; `TankDef.mods`/`hooks` portent ce qui peut l'être en données.

### 3.5 Mines, tourelles, Élan
- **Mine** (altération d'ennemi) : toutes explosent juste avant que l'ennemi agisse, 10 dégâts directs chacune (+ `mineDmg`), Renfort compris, blindage
  ignoré. `detonate` les fait sauter tout de suite. Elles déclenchent `mine` chez celui qui les a posées (`x` = nombre).
- **Tourelles** (`CombatPlayer.turrets`, 4 places) : tirent à la fin du tour, dans l'ordre de pose, puis montent en niveau. Gatling (X obus de 2, +1),
  mortier (Explosif de X, +3), chalumeau (X Incendie, +1), atelier (X Renfort, +1). Au-delà de 4, la nouvelle s'ajoute à la plus faible du même genre.
  Elles profitent de la Puissance, du Calibrage et de la Cadence ; elles ne consomment pas la Visée.
- **Élan** : +X dégâts par obus, perdu à la fin du tour. **Cadence** : +X obus par rafale de petit calibre, gardée pendant le combat.
- `keepFire` : l'Incendie des ennemis ne diminue plus.

### 3.6 Styles de deck
Trois par tank (`content/styles.ts`), présentés au choix du tank et affichés sous les cartes du butin. Dès que deux cartes d'un même style sont dans
le deck, les cartes de ce style sortent deux fois plus souvent.

| Tank | Styles |
|---|---|
| Casemate | Tir unique (Visée doublée) · Brochette (traverser) · Champ de mines |
| Billard | Carambolage (rebonds) · Mitraille (Cadence) · Enchaînement (petites cartes et Élan) |
| Rempart | Forteresse (blindage → dégâts) · Miroir (renvoi) · Bélier (Renfort gardé puis lâché) |
| Démonteur | Casse (mise à nu) · Brasier (feu doublé) · Atelier de tourelles |

`npm run sim:styles -- --tank billard` mesure chacun contre l'acte III, avec les dégâts tour par tour.

## 4. La partie
- 3 actes. Chaque acte : 15 salles puis le boss (salle 16). Salle 1 : combat. Salle 9 : trésor. Salle 15 : repos. Pas d'élite ni de repos avant la salle 6,
  pas de repos en 14, pas deux élites, marchands ou repos à la suite sur un chemin. 7 colonnes, 6 chemins, au moins 2 départs, pas de croisement.
  Répartition visée des autres salles : combat 45 %, événement 22 %, élite 12 %, repos 14 %, marchand 7 %.
- Début d'acte 2 et 3 : soin de 75 % des PV manquants.
- **Butin** : combat 10–20 ferraille, 3 cartes au choix, 40 % de ravitaillement (±10 % selon la dernière salle). Élite 25–35, un artefact. Boss 95–105, 3 cartes rares au choix, 3 artefacts
  de boss au choix, puis un **canon** parmi 3 (artefacts de rareté `gun` : 40 à 100 mm de PEN et un bonus propre). Trésor : un artefact + 20–40 ferraille. Raretés des cartes : combat 60/37/3 avec compensation progressive des rares, élite 50/40/10, marchand 54/37/9.
- **Marchand** : 5 cartes du tank, 2 neutres, 3 artefacts (dont 1 de rareté boutique), 3 ravitaillements, retrait de carte 75 (+25 à chaque fois). Prix : cartes 50/75/150, artefacts 150/250/300 (boutique 150),
  ravitaillements 50/75/100, ±5 %, une carte en promo à −50 %.
- **Repos** : `repair` soigne 30 % des PV max ; `paint` peint une carte ; `scavenge` rapporte 40 ferraille. Une seule action.
- 3 emplacements de ravitaillement. Un ravitaillement gagné hors butin sans emplacement libre attend dans la salle (`rewards`) : il se prend une fois
  de la place faite ; laissé là, il est perdu (événement `potionLost`). Ferraille de départ : 99. Chaque joueur a sa ferraille, ses choix et ses artefacts, tirés pour lui.
- La carte revient quand tous les joueurs ont cliqué « Continuer ». Le nœud suivant est voté ; le vote se dépouille quand tous ont voté.
- **Difficulté** (cumulative) : 1 élites plus nombreuses (×1,6) ; 2 ennemis normaux +15 % dégâts et +10 % PV ; 3 élites, de même ; 4 boss, de même ; 5 soin entre actes 50 % ; 6 départ à 90 % des PV ;
  7 ennemis normaux et élites, encore +10 % PV et +20 mm ; 8 boss, de même ; 9 une Panne « Rouille » dans le deck de départ ; 10 tous les ennemis +20 mm de PEN.
  Le niveau N+1 d'un tank s'ouvre en gagnant au niveau N avec ce tank (en coop : le niveau de l'hôte, chacun progresse).

### 4.1 Progression d'un compte
- **Expérience** : chaque partie terminée ou abandonnée en rapporte au tank joué : 10 par salle atteinte, 25 par élite, 75 par boss, 150 pour la victoire, le tout +10 % par palier de difficulté. Un abandon sans aucune salle terminée ne rapporte rien.
- **Niveaux** 1 à 10 par tank, aux totaux 0, 100, 300, 600, 1000, 1500, 2100, 2800, 3600 et 4500. Chaque niveau débloque 2 ou 3 éléments (`progression.ts`) : au total 15 cartes et 7 artefacts par tank.
- Un élément verrouillé n'est jamais proposé (butin, marchand, trésor, événement, transformation, carte tirée en combat). Les cartes et artefacts neutres débloqués avec un tank servent ensuite à tous.
- En coop, chacun reçoit des propositions selon son propre compte. Un compte neuf a déjà de quoi gagner : 25 cartes de butin par tank, dont 3 rares. Les déblocages apportent de la variété, pas de la puissance.
- **Paliers de difficulté** : gagner au palier N avec un tank ouvre le palier N+1 pour ce tank.

## 5. Contenu à produire (`packages/engine/src/content/`)
| Fichier | Contenu |
|---|---|
| `cards-casemate.ts`, `cards-billard.ts`, `cards-rempart.ts`, `cards-demonteur.ts` | 40 cartes chacun : 4 de départ (2 génériques Tir et Renfort propres au tank + 2 spéciales), 16 communes, 12 peu communes, 8 rares |
| `cards-neutral.ts` | 28 neutres (12 communes, 10 peu communes, 6 rares, dont 6 `coopOnly`), 12 pannes et cartes d'état |
| `relics.ts` | 91 : 11 canons (butin de boss), 4 de départ, 22 communes, 18 peu communes, 14 rares, 10 de boss, 7 de boutique, 5 d'événement. Dont 2 réservés par tank (hors départ) et 5 `coopOnly` |
| `potions.ts` | 20 : 9 communes, 7 peu communes, 4 rares |
| `enemies.ts` + `encounters.ts` | 42 : par acte 9 normaux, 3 élites, 2 boss (= 14). Unités invoquées comprises dans les normaux |
| `events.ts` | 24, dont 6 communs aux 3 actes |
| `tanks.ts` | 4 tanks |

Règles d'écriture : FR d'abord, EN soigné (pas de traduction littérale) ; ton sec, malicieux, modélisme (colle, peinture, décalcomanies, pinces, notice). Aucun nom, marque, char ou conflit réel ; aucun nom
ou effet recopié d'un jeu existant. Une carte de départ : 9 dégâts PEN 100 coût 1, ou 5 Renfort coût 1. Ordres de grandeur d'une carte à 1 énergie : commune 10–14 dégâts PEN 100–120, ou 7–9 Renfort ; peu commune +20 % ou un effet ; rare change
la façon de jouer. Les raretés n'achètent pas que des chiffres : chaque tank a 3 styles de deck (§ 3.6), avec des cartes qui lancent, qui multiplient et qui concluent. Pas de « maximum » sur ce qu'un combo fait grimper.
Ennemis : dégâts et PEN tels qu'un tank passif à blindage 100 subit en moyenne, avant Renfort et sur 6 tours : 8–18 par tour dans les 3 premiers combats de l'acte I,
10–25 ensuite, 16–40 à l'acte II, 28–55 à l'acte III ; un boss frappe moins fort par tour (6–15 / 11–25 / 15–30) mais bien plus longtemps. PEN 60–140 acte I, 130–170 acte II, 180–260 acte III. PV normaux
16–51 / 80–215 / 175–460 ; élites 90–125 / 250–330 / 440–550 ; boss 210–255 / 510–555 / 820–960. Blindage 30–160 / 80–220 / 120–270.
Durées visées au palier 0 : 2 à 3 tours pour les premiers combats, puis de plus en plus long au fil des actes et des paliers.
Peu d'actions tirent plus de 2 obus : chaque ricochet use le blindage du joueur pour tout le combat. Cibles et mesures : `docs/EQUILIBRAGE.md`.

## 6. Architecture
```
packages/engine   moteur pur et déterministe (aucune E/S, horloge ou Math.random) + contenu + textes + simulateur
apps/server       Node 22 : Fastify, WebSocket, PostgreSQL ; comptes, salons, parties. Seul à détenir l'état complet
apps/web          React + Vite. Reçoit des vues et des événements, envoie des actions
tools/assets      génération des images et musiques (Vertex AI), budget plafonné, manifeste
deploy            Docker Compose, nginx, sauvegardes
```
Le client n'a jamais la graine, l'ordre de la pioche ni les tirages à venir. Le solo passe aussi par le serveur : même code, pas de triche, reprise sur un autre appareil.

### API du moteur (`packages/engine/src/index.ts`)
```ts
createRun(o: { seed: string; difficulty: number; players: { id: string; name: string; tank: TankId }[] }): ApplyResult
applyAction(state: RunState, playerId: string, action: Action): ApplyResult   // ne modifie pas `state` ; lève EngineError(code)
forceReady(state, playerId): ApplyResult        // après vote : résout au hasard un choix en attente, puis « prêt » ; hors combat : passe la salle sans rien coûter
removePlayer(state, playerId): ApplyResult       // abandon : son tank quitte la partie
viewFor(state, playerId): RunView               // sa pioche triée ; mains ET pioches des alliés réduites à leur taille (id 'hidden', uid 'h0', 'h1'…), pending des autres retiré
legalActions(state, playerId): Action[]         // pour les bots et les tests
previewShot(view: RunView | RunState, playerId, cardUid | {potion: slot}, targetId): ShotPreview | null   // trajet du 1er obus, nombre d'obus, dégâts moyens
previewIntent(view, enemyUnitId): IntentPreview // tirs, dégâts directs, Renfort ; effets CERTAINS des ennemis placés à gauche compris (leurs tirs, non)
cardNumbers(view | null, playerId, card: CardInst): valeurs courantes (dégâts, PEN, Renfort) pour colorer le texte
traitNumbers(view, enemyUnitId): mêmes valeurs pour les réactions d'un ennemi (describeEnemyTraits)
// La Visée ne sert qu'au premier obus : PEN et chance annoncées sont celles de toute la salve, et `first` / `next` disent ce qui change.
describeCard(card: {id, up}, lang, ctx?): string   // balises : **mot-clé**, {pen:7}, {dmg:9}, {plating:5}, {armor:4}, {energy:1}, {part:2}
describeRelic, describePotion, describeEventOption, describeStatus, describeMove, describeMods, KEYWORDS
content : CARDS, RELICS, POTIONS, ENEMIES, ENCOUNTERS, EVENTS, TANKS, STATUSES (dictionnaires par id)
```

### Protocole client ↔ serveur
Défini dans `apps/server/src/protocol.ts` (types partagés avec le web, sans dépendance d'exécution). HTTP JSON pour comptes et salons, WebSocket `/ws` pour la partie.

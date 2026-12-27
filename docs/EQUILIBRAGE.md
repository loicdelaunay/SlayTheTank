# Équilibrage de la v1

Les chiffres d'Angle Mort sont réglés par simulation : un bot joue des milliers de parties complètes avec le vrai moteur, on mesure, on corrige.
Ce document dit comment, donne les mesures finales, les commandes pour les refaire et ce qu'elles ne prouvent pas.

## 0. Depuis la 0.7.0 : blindage en millimètres et styles de deck

La 0.7.0 change les règles de tir (SPEC § 3.1), les 160 cartes des tanks et les ennemis. Les sections 1 à 3 et leurs tableaux décrivent la version
d'avant ; la méthode, elle, n'a pas changé.

**Intention.** Le palier 0 est accueillant : premiers combats en 2 à 3 tours, même un seul pour un Casemate bien servi. La durée et la difficulté montent
avec les actes, puis avec les paliers (PV, blindage, dégâts, PEN).

Mesures, solo, tacticien réduit (2 copies, faisceau 3), 20 à 40 parties par case, donc à ± 15 points près :

| Tank | Palier 0 | Palier 5 | Palier 10 | Tours par combat, actes I / II / III | Boss I / II / III |
|---|---|---|---|---|---|
| Casemate | 68 % | 30 % | 5 % | 1,6 / 2,4 / 3,2 | 5,1 / 7,1 / 8,4 |
| Billard | 68 % | 40 % | 10 % | 3,0 / 2,7 / 2,2 | 4,7 / 4,4 / 2,6 |
| Rempart | 75 % | 60 % | 0 % | 3,0 / 4,6 / 5,5 | 8,1 / 8,4 / 10,6 |
| Démonteur | 63 % | 40 % | 30 % | 2,8 / 4,0 / 5,0 | 4,7 / 7,6 / 9,2 |

Coop, palier 0 : 65 à 100 % à deux selon les tanks, 80 à 100 % à quatre (10 parties par équipe) : encore plus facile que le solo, à durcir. Les PV
ennemis y sont multipliés par 2,4 (3,9 à trois, 5,6 à quatre) : les Brèches profitent à toute l'équipe.

**Styles.** `npm run sim:styles -- --tank billard` donne à chaque style un paquet type et le lance contre cinq combats de l'acte III, boss compris.
Combats gagnés : Carambolage et Enchaînement 100 %, Champ de mines 87 %, Tourelles 83 %, Forteresse et Miroir 80 %, Tir unique et Casse 70 %,
Mitraille 53 %, Brasier 50 %, Brochette 38 %, Bélier 35 %. Les deux derniers sont faits pour plusieurs ennemis (Brochette) ou pour durer (Bélier) : ce
sont les premiers à surveiller. Les dégâts par tour grimpent bien, par exemple 20 → 32 → 92 → 148 → 262 pour les Tourelles.

**Ce que ça ne dit pas.** Le bot juge mal la valeur d'un combo encore incomplet : au butin, il boude des cartes qu'un joueur prendrait. Les taux de victoire
des paliers élevés sont donc sans doute sous-estimés pour quelqu'un qui construit son deck.

## 1. Où on en est

| Cible | Mesure | Verdict |
| --- | --- | --- |
| Solo, difficulté 0 : 25 à 40 % de victoires par tank | 31 à 35 % | atteint |
| Au plus 10 points d’écart entre tanks | 4 points | atteint |
| Boss I battu dans 65 à 85 % des parties | 75,3 à 90,7 % | atteint, sauf Casemate |
| Coop à 2, 3 et 4 : 25 à 45 % | 32,7 % / 31 % / 31 % | atteint |
| Difficulté 5 : autour de 10 à 20 % | 14 à 17,3 %, moyenne 15,7 % | atteint |
| Difficulté 10 : 2 à 8 % | 1,3 à 2,7 %, moyenne 1,9 % | un peu en dessous pour deux tanks |
| Aucune rencontre au-dessus de 20 % des morts de son acte | au plus 19,5 % (Hérisson) | atteint |
| Combats de 3 à 8 tours, boss de 6 à 14 | combats 3,3 à 6, élites 5,7 à 9,7, boss 7,8 à 13,5 | atteint, sauf les élites du Rempart (9,7) |
| Partie gagnée en 45 à 70 minutes (25 s par tour) | Casemate 40, Billard 33, Rempart 64, Démonteur 44 | Rempart seulement |

## 2. Méthode

### Le juge : le « tacticien »
Le premier bot du projet, glouton, jouait la carte au meilleur rapport valeur / énergie. Il perdait des combats gagnables : il ne pouvait pas dire si un tank
était trop faible ou mal joué. Il reste disponible (`--bot glouton`) comme point de comparaison. Le nouveau juge (`packages/engine/sim/`) :

| Fichier | Rôle |
|---|---|
| `tactician.ts` | Le tour de jeu. Essaie des suites de cartes, de ravitaillements et de postures sur des copies de l'état jouées par le vrai moteur, et garde la meilleure |
| `fluid.ts` | Le reste du combat. Modèle à moyennes : débit de dégâts et de Renfort du paquet, menace de chaque ennemi, usure des blindages. Donne les PV que le combat coûtera encore |
| `strategist.ts` | Hors combat. Une carte, un artefact, une peinture ou un retrait valent ce qu'ils changent au coût des combats à venir ; la route pèse gains et PV perdus |
| `game.ts`, `pool.ts`, `report.ts` | Partie complète, parallélisme, statistiques |
| `lab.ts` | Un seul combat, rejoué ou raconté coup par coup : c'est là qu'on voit les fautes du bot |

Il ne triche pas : ses copies ont une pioche rebattue et leurs propres jets, jamais la graine, l'ordre de la pioche ni les tirages à venir
(`test/bot.test.ts` le vérifie). L'espérance d'un tir est approchée en étalant les jets sur 3 copies. Il joue environ 150 parties solo par minute sur 4 cœurs.

### Le réglage
1. Parties complètes, 40 à 300 par case. On lit surtout les PV perdus par rencontre et par tank : ils bougent bien avant le taux de victoire.
2. Un changement à la fois quand il s'agit de comprendre (« que vaut le Renvoi ? »), par groupes quand il s'agit de caler un niveau.
3. Cartes : on ajoute trois exemplaires d'une carte à de vrais paquets de milieu de partie, on rejoue les mêmes combats, on compare les PV perdus. Le taux de
   victoire des parties qui contiennent une carte ne suffit pas : qui arrive tard a déjà survécu.
4. Mesures finales sur des graines jamais utilisées pendant le réglage (`mesure-0` à `mesure-299`). Intervalles de confiance à 95 % (Wilson).
   Une exception : la première mesure du « compte neuf » a révélé une carte trop forte de la Casemate ; elle a été corrigée sur d'autres graines, puis les cases de la Casemate et la coop
   ont été rejouées sur celles-ci. Les trois autres tanks n'ont pas changé.

La durée d'une partie est estimée à 25 secondes par tour de jeu, sans compter la carte, le butin et la boutique (10 à 15 minutes de plus).

## 3. Ce qui a changé

**Le point de départ**, mesuré avec le même bot : Casemate 6,7 %, Billard 7,3 %, Rempart 78,7 %, Démonteur 10,7 % de victoires en solo (150 parties par tank ; boss I battu dans 40,7 %, 24 %, 96,7 %, 42 % des parties) ; coop à 2, 3 et 4 : 85 %, 90 %, 100 % (60 parties par taille).
Les combats ordinaires ne coûtaient presque rien et les boss formaient un mur : ces deux-là causaient 81 % des morts de l'acte I. Le blindage des joueurs fondait sous les salves de 3 ou 4 obus.
Le Rempart, lui, ne perdait presque rien : Renvoi, blindage permanent rejouable et Soudure cumulable le rendaient peu à peu imprenable.

- **Ennemis.** PEN +1 et dégâts par obus en baisse : ils percent plus souvent mais moins fort, donc usent moins. Les salves passent de 3–4 obus à 2, sauf cinq actions signature.
  PV et dégâts des combats ordinaires en hausse, PV des boss en baisse de 27 à 36 %. Les boss gardent un gros coup annoncé, entouré de coups plus légers.
- **Surrégime** au tour 12 au lieu de 30. C'est le réglage qui empêche de gagner en attendant ; il ne touche presque pas les tanks qui finissent leurs combats à temps.
- **Tanks.** Voir le tableau. Le Rempart pioche 4 cartes au lieu de 5 : la Posture mobile (+1 carte) devient un vrai choix. Ses règles (+3 de face, Renvoi à 50 %) n'ont pas bougé.

| Tank | PV | Blindage | Artefact de départ |
|---|---|---|---|
| Casemate | 72 → 70 | 6 | inchangé (2 Visée par tour) ; Coup d'œil donne aussi 3 Renfort, Obus perforant 16 → 20 dégâts |
| Billard | 66 → 70 | 4 → 5 | Craie bleue : aussi 4 Renfort au premier ricochet du tour |
| Rempart | 84 → 80 | 8 → 6 (9 de face) | Plaque cabossée : 2 Renfort, une fois par tour, au lieu de 3 à chaque ricochet et 4 au départ |
| Démonteur | 74 → 78 | 6 | Pince coupante : arrache 2 au lieu de 1, et 2 Pièces ; Coup de pince 5 → 8 dégâts |

- **Coop.** À deux, chaque attaque ne visait qu'un joueur : chacun encaissait environ 60 % de ce qu'encaisse un joueur seul. Désormais PV ennemis × [1 ; 2,05 ; 3,15 ; 4,4],
  joueurs visés [1 ; 2 ; 2 ; 3], dégâts × [1 ; 1,1 ; 1,5 ; 1,45].
- **Paliers 2 à 4** : +15 % de dégâts au lieu de +10, que l'arrondi effaçait sur les petits obus. **Renfort d'équipe des ennemis** : il protège maintenant aussi ceux de droite, qui le perdaient en commençant leur tour.
- **Cartes dominantes** ramenées dans le rang : Pièce maîtresse (rend 1 énergie au lieu de 2 ; un compte neuf, qui la voit bien plus souvent, gagnait 53 % des parties contre 30 % tout débloqué),
  Pansement de ruban (3 Réparation → 1 : un soin gratuit à chaque combat), Point de soudure (s'épuise), Mastic époxy, Plaque sur grappe,
  Muraille au mètre, Remettre en triangle, Grêle de plombs.
- **Cartes délaissées** renforcées, souvent des Systèmes de rareté élevée trop lents pour les combats courts : Gerbe d'étincelles, Table truquée, Obus à l'émeri, Table rase, Craie grasse,
  Tube en laiton tourné, Poste d'affût, Ligne de mire, Télémètre, Moteur à deux temps, Pied-de-biche, et une vingtaine de communes de 10 à 20 %.
- **Artefacts de boss.** Dossier de concours (+1 énergie et +1 carte) était pris 9 fois sur 10 et valait 13 points de victoires : il perd sa carte. Canon fendu : +5 → +3 dégâts, −15 → −25 % de chance.
  Carapace de plomb, Colle instantanée, Carnet de commandes, Moteur gonflé et Plateau tournant renforcés.

## 4. Mesures finales

« Boss I » et « Boss II » : part des parties où ce boss est battu. Tours : moyennes. Tout le contenu est débloqué, sauf dans le tableau « compte neuf ».

### Solo, difficulté 0

| Case | Parties | Victoires | IC 95 % | Boss I | Boss II | Tours : combat / élite / boss | Partie gagnée |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Casemate | 300 | **35 %** | 29,8 – 40,6 | 90,7 % | 68,7 % | 3,3 / 7,7 / 11,6 | 97 tours, 40 min |
| Billard | 300 | **33,7 %** | 28,6 – 39,2 | 80 % | 45 % | 3,6 / 5,7 / 7,8 | 78 tours, 33 min |
| Rempart | 300 | **31 %** | 26 – 36,4 | 75,3 % | 45,7 % | 6 / 9,7 / 13,5 | 153 tours, 64 min |
| Démonteur | 300 | **32 %** | 27 – 37,5 | 80,7 % | 51,3 % | 4,8 / 7,1 / 9,1 | 106 tours, 44 min |

### Solo, difficulté 5

| Case | Parties | Victoires | IC 95 % | Boss I | Boss II | Tours : combat / élite / boss | Partie gagnée |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Casemate | 300 | **15,3 %** | 11,7 – 19,8 | 79,3 % | 50,7 % | 3 / 6,8 / 10,5 | 98 tours, 41 min |
| Billard | 300 | **16,3 %** | 12,6 – 20,9 | 60 % | 23,3 % | 3,3 / 4,7 / 6,5 | 68 tours, 28 min |
| Rempart | 300 | **17,3 %** | 13,5 – 22 | 62,7 % | 35,7 % | 5,4 / 8,7 / 12,6 | 149 tours, 62 min |
| Démonteur | 300 | **14 %** | 10,5 – 18,4 | 69,7 % | 33,7 % | 4,4 / 6,3 / 8,1 | 103 tours, 43 min |

### Solo, difficulté 10

| Case | Parties | Victoires | IC 95 % | Boss I | Boss II | Tours : combat / élite / boss | Partie gagnée |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Casemate | 300 | **1,3 %** | 0,5 – 3,4 | 47,7 % | 12,7 % | 2,9 / 5,9 / 9,8 | 84 tours, 35 min |
| Billard | 300 | **2,7 %** | 1,4 – 5,2 | 24,3 % | 4,7 % | 3,4 / 4,6 / 6,9 | 68 tours, 28 min |
| Rempart | 300 | **1,3 %** | 0,5 – 3,4 | 18,3 % | 3 % | 5,2 / 8,2 / 12,3 | 157 tours, 65 min |
| Démonteur | 300 | **2,3 %** | 1,1 – 4,7 | 32,3 % | 6,3 % | 4,4 / 5,6 / 7,9 | 91 tours, 38 min |

### Solo, difficulté 0, compte neuf (contenu à débloquer absent)

| Case | Parties | Victoires | IC 95 % | Boss I | Boss II | Tours : combat / élite / boss | Partie gagnée |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Casemate | 300 | **40,3 %** | 34,9 – 46 | 92 % | 80 % | 3,7 / 8,2 / 12,8 | 108 tours, 45 min |
| Billard | 300 | **35,3 %** | 30,1 – 40,9 | 79,7 % | 44 % | 3,6 / 5,3 / 8 | 80 tours, 34 min |
| Rempart | 300 | **27,3 %** | 22,6 – 32,6 | 71,3 % | 42,7 % | 5,9 / 9,7 / 13,1 | 148 tours, 62 min |
| Démonteur | 300 | **31,3 %** | 26,3 – 36,8 | 83 % | 58,7 % | 4,7 / 6,7 / 8,8 | 102 tours, 43 min |

### Coop, difficulté 0

| Case | Parties | Victoires | IC 95 % | Boss I | Boss II | Tours : combat / élite / boss | Partie gagnée |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 joueurs (6 duos) | 300 | **32,7 %** | 27,6 – 38,2 | 82,7 % | 52,7 % | 4,6 / 7,6 / 10,7 | 115 tours, 48 min |
| 3 joueurs (4 trios) | 300 | **31 %** | 26 – 36,4 | 83,7 % | 51,7 % | 4,5 / 7,3 / 9,7 | 110 tours, 46 min |
| 4 joueurs | 300 | **31 %** | 26 – 36,4 | 72,7 % | 45 % | 4,7 / 7,7 / 9,7 | 109 tours, 45 min |

### Rencontres les plus meurtrières (solo, difficulté 0)

| Acte 1 (220 morts) | Genre | Combats | PV perdus | Tours | Part des morts |
| --- | ---: | ---: | ---: | ---: | ---: |
| herisson | élite | 427 | 30,6 % | 8,5 | 19,5 % |
| chantier | élite | 381 | 22,8 % | 7,1 | 17,3 % |
| presse | boss | 511 | 12,8 % | 9,9 | 14,1 % |
| etau | boss | 522 | 17,2 % | 8,5 | 10 % |
| compresseur | élite | 379 | 27,9 % | 5,5 | 8,2 % |
| chaud-devant | combat | 109 | 23,2 % | 4 | 6,4 % |

| Acte 2 (348 morts) | Genre | Combats | PV perdus | Tours | Part des morts |
| --- | ---: | ---: | ---: | ---: | ---: |
| grand-circuit | boss | 355 | 22,8 % | 11,8 | 16,4 % |
| bal-des-mites | élite | 357 | 30,3 % | 7,9 | 15,8 % |
| coucou | boss | 388 | 24,4 % | 10,6 | 15,5 % |
| parade | début | 616 | 20,3 % | 4,1 | 5,2 % |
| paravent | combat | 99 | 28,7 % | 5,7 | 4,9 % |
| gigogne | élite | 331 | 15,3 % | 9 | 4,3 % |

| Acte 3 (237 morts) | Genre | Combats | PV perdus | Tours | Part des morts |
| --- | ---: | ---: | ---: | ---: | ---: |
| menage-de-printemps | début | 365 | 28,4 % | 5 | 15,6 % |
| collectionneur | boss | 215 | 24,2 % | 14,3 | 13,9 % |
| piece-unique | élite | 202 | 22,1 % | 7,9 | 8,9 % |
| poussiere-de-marbre | combat | 61 | 32 % | 6,5 | 7,6 % |
| chef-d-oeuvre | boss | 230 | 28,1 % | 11,6 | 7,2 % |
| vitre-et-laiton | début | 362 | 18,3 % | 4,4 | 7,2 % |

### Cartes : extrêmes (solo, difficulté 0, prises au moins 25 fois)

| Nom | Proposé | Pris | Écart (points) |
| --- | ---: | ---: | ---: |
| Bille fétiche | 211 | 18 % | +20,5 ± 15,1 |
| Cloche de verre | 232 | 23,7 % | +14,9 ± 12,6 |
| Cadence folle | 291 | 41,6 % | +11,4 ± 8,2 |
| Tout dans le même | 289 | 66,4 % | +11,3 ± 6,9 |
| Tir de riposte | 355 | 17,5 % | +11 ± 11,5 |
| Travail de tôlier | 281 | 12,1 % | +10,2 ± 15,7 |
| Grêle de plombs | 210 | 49,5 % | +10 ± 8,9 |
| Éparpiller | 328 | 47,6 % | +9,9 ± 7,3 |
| … |  |  |  |
| Obus effilé | 367 | 8,4 % | -8,1 ± 17 |
| Pose étudiée | 329 | 61,4 % | -9,2 ± 6,6 |
| Série en cours | 306 | 20,6 % | -9,3 ± 11,9 |
| Obus à l’émeri | 254 | 11 % | -10,6 ± 18,1 |
| Ricochet d’école | 316 | 12,3 % | -12,3 ± 14,7 |
| Tapis roulant | 295 | 11,2 % | -12,8 ± 16 |
| Poudre aux yeux | 312 | 9 % | -17,7 ± 17,5 |
| Table truquée | 228 | 24,6 % | -27,9 ± 12,9 |

### Artefacts de boss (choisis parmi 3)

| Nom | Proposé | Pris | Écart (points) |
| --- | ---: | ---: | ---: |
| Canon fendu | 498 | 25,1 % | +16,3 ± 8,5 |
| Colle instantanée | 453 | 33,6 % | +10,5 ± 7,6 |
| Dossier de concours | 472 | 56,1 % | +7,5 ± 5,9 |
| Moteur gonflé | 502 | 13,9 % | +5 ± 11,4 |
| Colle périmée | 468 | 58,1 % | +2,6 ± 5,8 |
| Carnet de commandes | 539 | 51,8 % | -4,4 ± 5,7 |
| Réchaud à alcool | 472 | 25 % | -7,4 ± 8,8 |
| Carapace de plomb | 502 | 61,9 % | -9,7 ± 5,4 |

### Autres artefacts : extrêmes (possédés au moins 25 fois)

| Nom | Possédé | Écart (points) |
| --- | ---: | ---: |
| Jupes à charnières | 39 | +8,5 ± 9,3 |
| Aimant de poche | 135 | +7 ± 6,1 |
| Pétards de fête | 156 | +6 ± 5,5 |
| Huile de rodage | 44 | +5,9 ± 11 |
| Compas à pointes | 143 | +5,3 ± 5,5 |
| Fer à souder | 98 | +5,3 ± 7,1 |
| Bac à pièces | 38 | +5,3 ± 9,9 |
| Tapis de découpe | 115 | +3,7 ± 6,2 |
| … |  |  |
| Carnet balistique | 74 | -4,1 ± 6,9 |
| Électroaimant | 132 | -4,3 ± 5,9 |
| Tampon amortisseur | 152 | -4,5 ± 5,1 |
| Boîte de vis | 163 | -4,6 ± 5,1 |
| Pointe diamant | 118 | -5,4 ± 6,2 |
| Décalque rare | 86 | -5,8 ± 6,2 |
| Lot en vrac | 72 | -6,9 ± 8,4 |
| Table de tir | 26 | -8,9 ± 16,1 |

Écart : victoires des parties où l'objet a été pris, moins celles attendues au même étage (cartes) ou avec autant d'artefacts. Seuls les écarts plus grands que leur marge disent quelque chose,
et sur une centaine de lignes, quelques-uns le font par hasard.

## 5. Refaire les mesures

```sh
npm run bilan -w @angle-mort/engine -- --runs 300 --seed mesure           # tous les tableaux du § 4 (environ 55 min sur 4 cœurs)
npm run bilan -w @angle-mort/engine -- --only solo-0 --runs 100           # une partie seulement : solo-0, solo-5, solo-10, neuf, coop-2…
npm run sim -- --runs 100 --tank rempart --difficulty 0 --top 20          # rapport détaillé : rencontres, cartes, artefacts
npm run sim -- --runs 100 --tank billard --bot glouton                    # l'ancien bot, pour comparer
npm run sim:combat -w @angle-mort/engine -- --tank casemate --enemy a1b-presse --runs 40   # un combat, les deux bots
npm run sim:combat -w @angle-mort/engine -- --tank rempart --enemy a2b-coucou --log        # le même, raconté coup par coup
```

Les mêmes graines rendent les mêmes parties. Après un changement de chiffres, refaire au moins `--only solo-0 --runs 100` : à 100 parties la marge est de ±9 points, à 300 de ±5.

## 6. Limites

- **Un bot n'est pas un humain.** Il calcule bien un tour et mal un plan : il monte peu de combinaisons, juge un paquet par ses moyennes, sous-estime les Systèmes lents.
  Un bon joueur fera mieux que lui, un débutant bien moins bien. Les écarts entre tanks sont plus sûrs que les niveaux absolus.
- Le bot lit parfaitement les probabilités et les intentions. Les tanks dont la force est là (Casemate, Démonteur) sont peut-être un peu surcotés pour un humain, ceux qui demandent un
  plan sur plusieurs tours (postures du Rempart) sous-cotés.
- En coop, les bots jouent l'un après l'autre, sans se parler ni prévoir ensemble : le tir croisé sert, l'entraide (cartes d'allié) beaucoup moins.
- Les cartes jamais prises par le stratège n'ont presque pas de mesure en partie réelle : leurs chiffres viennent des combats rejoués.
- La durée est une estimation. Il faudra la remplacer par les vraies parties des premiers joueurs, comme les taux de victoire.

### Ce qui n'est pas encore au but
- **Casemate, boss I** : battu dans 91 % des parties (cible 65 à 85). Le tank démarre fort et peine à l'acte III ; ses victoires finales sont dans la cible.
- **Difficulté 10** : 1,3 % pour la Casemate et le Rempart, sous les 2 % visés, depuis que les paliers 2 à 4 sont passés de +10 à +15 % de dégâts pour ramener la difficulté 5 dans sa cible.
  C'est le sommet, et un bon joueur fera mieux que le bot : à revoir avec de vraies parties.
- **Durée** : le Billard gagne en 32 minutes, Casemate et Démonteur en 40 à 44, hors carte, butin et boutique. Allonger leurs combats rendrait le Rempart trop long.
- **Élites du Rempart** : 9,7 tours en moyenne au lieu de 8 au plus.
- **Déblocages** : un compte neuf gagne à peu près autant (33,6 % en moyenne) qu'un compte complet (32,9 %), et davantage avec la Casemate (40 contre 35 %). Un paquet de cartes plus petit fait revenir
  les meilleures plus souvent.
- **Canon fendu** reste l'artefact de boss le plus rentable (+20 ± 8,5 points), mais le bot ne le prend qu'une fois sur quatre, quand il lui va. À surveiller avec de vrais joueurs.

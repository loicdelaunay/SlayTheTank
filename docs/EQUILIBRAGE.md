# Équilibrage de la v1

Les chiffres d'Angle Mort sont réglés par simulation : un bot joue des milliers de parties complètes avec le vrai moteur, on mesure, on corrige.
Ce document dit comment, donne les mesures finales, les commandes pour les refaire et ce qu'elles ne prouvent pas.

## 1. Où on en est

| Cible | Mesure | Verdict |
| --- | --- | --- |
| Solo, difficulté 0 : 25 à 40 % de victoires par tank | 29,3 à 35 % | atteint |
| Au plus 10 points d’écart entre tanks | 5,7 points | atteint |
| Boss I battu dans 65 à 85 % des parties | 73,3 à 91 % | atteint, sauf Casemate |
| Coop à 2, 3 et 4 : 25 à 45 % | 33,3 % / 33 % / 32 % | atteint |
| Difficulté 5 : autour de 10 à 20 % | 20,7 à 24 %, moyenne 22,7 % | un peu au-dessus |
| Difficulté 10 : 2 à 8 % | 2,3 à 4 %, moyenne 2,9 % | atteint |
| Aucune rencontre au-dessus de 20 % des morts de son acte | au plus 19,1 % (Hérisson) | atteint |
| Combats de 3 à 8 tours, boss de 6 à 14 | combats 3,4 à 5,9, élites 5,7 à 9,7, boss 7,9 à 13,4 | atteint, sauf les élites du Rempart (9,7) |
| Partie gagnée en 45 à 70 minutes (25 s par tour) | Casemate 40, Billard 32, Rempart 64, Démonteur 44 | Rempart seulement |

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
| Casemate | 300 | **35 %** | 29,8 – 40,6 | 91 % | 70,7 % | 3,4 / 7,6 / 11,7 | 96 tours, 40 min |
| Billard | 300 | **32,7 %** | 27,6 – 38,2 | 80,3 % | 45 % | 3,6 / 5,7 / 7,9 | 77 tours, 32 min |
| Rempart | 300 | **30,7 %** | 25,7 – 36,1 | 73,3 % | 45 % | 5,9 / 9,7 / 13,4 | 153 tours, 64 min |
| Démonteur | 300 | **29,3 %** | 24,5 – 34,7 | 80,3 % | 50,7 % | 4,8 / 7,1 / 9 | 105 tours, 44 min |

### Solo, difficulté 5

| Case | Parties | Victoires | IC 95 % | Boss I | Boss II | Tours : combat / élite / boss | Partie gagnée |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Casemate | 300 | **24 %** | 19,5 – 29,1 | 81,3 % | 59 % | 3,1 / 7 / 10,7 | 99 tours, 41 min |
| Billard | 300 | **23 %** | 18,6 – 28,1 | 70 % | 31,7 % | 3,4 / 5 / 7 | 73 tours, 31 min |
| Rempart | 300 | **23 %** | 18,6 – 28,1 | 71 % | 46 % | 5,6 / 9 / 12,9 | 149 tours, 62 min |
| Démonteur | 300 | **20,7 %** | 16,5 – 25,6 | 74,7 % | 43 % | 4,6 / 6,5 / 8,5 | 107 tours, 44 min |

### Solo, difficulté 10

| Case | Parties | Victoires | IC 95 % | Boss I | Boss II | Tours : combat / élite / boss | Partie gagnée |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Casemate | 300 | **3 %** | 1,6 – 5,6 | 52 % | 17 % | 3 / 6,2 / 10,1 | 90 tours, 37 min |
| Billard | 300 | **4 %** | 2,3 – 6,9 | 30,3 % | 7,3 % | 3,5 / 4,8 / 7,4 | 64 tours, 27 min |
| Rempart | 300 | **2,3 %** | 1,1 – 4,7 | 27 % | 4,7 % | 5,3 / 8,6 / 13 | 161 tours, 67 min |
| Démonteur | 300 | **2,3 %** | 1,1 – 4,7 | 40,7 % | 10 % | 4,5 / 6,2 / 8,4 | 112 tours, 47 min |

### Solo, difficulté 0, compte neuf (contenu à débloquer absent)

| Case | Parties | Victoires | IC 95 % | Boss I | Boss II | Tours : combat / élite / boss | Partie gagnée |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Casemate | 300 | **41 %** | 35,6 – 46,6 | 92,3 % | 78,3 % | 3,7 / 8,1 / 12,8 | 107 tours, 45 min |
| Billard | 300 | **36 %** | 30,8 – 41,6 | 80,3 % | 45,3 % | 3,6 / 5,3 / 7,9 | 80 tours, 33 min |
| Rempart | 300 | **28,3 %** | 23,5 – 33,7 | 72 % | 45,3 % | 5,9 / 9,7 / 13,1 | 149 tours, 62 min |
| Démonteur | 300 | **35,3 %** | 30,1 – 40,9 | 84,3 % | 60,3 % | 4,7 / 6,6 / 8,7 | 102 tours, 42 min |

### Coop, difficulté 0

| Case | Parties | Victoires | IC 95 % | Boss I | Boss II | Tours : combat / élite / boss | Partie gagnée |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 joueurs (6 duos) | 300 | **33,3 %** | 28,2 – 38,8 | 82,7 % | 52 % | 4,6 / 7,6 / 10,6 | 112 tours, 47 min |
| 3 joueurs (4 trios) | 300 | **33 %** | 27,9 – 38,5 | 83,7 % | 54 % | 4,5 / 7,1 / 9,7 | 109 tours, 46 min |
| 4 joueurs | 300 | **32 %** | 27 – 37,5 | 72,3 % | 46,7 % | 4,7 / 7,6 / 9,6 | 109 tours, 45 min |

### Rencontres les plus meurtrières (solo, difficulté 0)

| Acte 1 (225 morts) | Genre | Combats | PV perdus | Tours | Part des morts |
| --- | ---: | ---: | ---: | ---: | ---: |
| herisson | élite | 425 | 30,8 % | 8,5 | 19,1 % |
| chantier | élite | 381 | 22,4 % | 7 | 16 % |
| presse | boss | 515 | 12,8 % | 9,9 | 15,6 % |
| etau | boss | 520 | 17,5 % | 8,5 | 11,1 % |
| compresseur | élite | 385 | 27,8 % | 5,5 | 7,6 % |
| chaud-devant | combat | 109 | 23,2 % | 4 | 6,2 % |

| Acte 2 (341 morts) | Genre | Combats | PV perdus | Tours | Part des morts |
| --- | ---: | ---: | ---: | ---: | ---: |
| coucou | boss | 398 | 24,4 % | 10,6 | 17,6 % |
| grand-circuit | boss | 356 | 23,4 % | 11,6 | 17,6 % |
| bal-des-mites | élite | 360 | 30,4 % | 7,9 | 15,8 % |
| parade | début | 606 | 19,6 % | 4,1 | 5,6 % |
| gigogne | élite | 331 | 16 % | 9 | 5 % |
| sapin-range | combat | 86 | 26,5 % | 4,9 | 4,4 % |

| Acte 3 (251 morts) | Genre | Combats | PV perdus | Tours | Part des morts |
| --- | ---: | ---: | ---: | ---: | ---: |
| menage-de-printemps | début | 366 | 28,7 % | 5 | 16,3 % |
| collectionneur | boss | 216 | 23,3 % | 14,6 | 14,7 % |
| piece-unique | élite | 194 | 24,3 % | 8 | 9,2 % |
| chef-d-oeuvre | boss | 223 | 25,9 % | 11,6 | 7,6 % |
| vitre-et-laiton | début | 357 | 18,5 % | 4,1 | 6,8 % |
| poussiere-de-marbre | combat | 53 | 30,3 % | 6 | 6 % |

### Cartes : extrêmes (solo, difficulté 0, prises au moins 25 fois)

| Nom | Proposé | Pris | Écart (points) |
| --- | ---: | ---: | ---: |
| Cloche de verre | 236 | 26,7 % | +18,7 ± 11,7 |
| Plaque sur grappe | 297 | 16,2 % | +15,6 ± 12,9 |
| Bille fétiche | 217 | 18 % | +15,4 ± 15 |
| Tir de riposte | 355 | 16,9 % | +13,9 ± 11,7 |
| Cadence folle | 289 | 42,2 % | +12,9 ± 8,1 |
| Tout dans le même | 289 | 67,5 % | +12,2 ± 6,9 |
| Grêle de plombs | 212 | 49,5 % | +10,5 ± 8,9 |
| Éparpiller | 330 | 47 % | +10,2 ± 7,4 |
| … |  |  |  |
| Tube en laiton tourné | 290 | 50 % | -9,4 ± 8 |
| Ricochet d’école | 315 | 12,4 % | -11 ± 14,5 |
| Colle à prise lente | 309 | 30,4 % | -11,2 ± 9,6 |
| Obus à l’émeri | 252 | 11,1 % | -12,6 ± 18 |
| Pose étudiée | 330 | 61,5 % | -12,9 ± 6,5 |
| Poudre aux yeux | 311 | 8,7 % | -15,3 ± 17,6 |
| Tapis roulant | 286 | 11,5 % | -16,2 ± 15,7 |
| Table truquée | 229 | 25,3 % | -20,4 ± 12,6 |

### Artefacts de boss (choisis parmi 3)

| Nom | Proposé | Pris | Écart (points) |
| --- | ---: | ---: | ---: |
| Canon fendu | 501 | 24,6 % | +20,1 ± 8,5 |
| Dossier de concours | 471 | 57,3 % | +9,6 ± 5,8 |
| Colle instantanée | 446 | 33 % | +8,3 ± 7,8 |
| Moteur gonflé | 497 | 14,3 % | +3,1 ± 11,3 |
| Colle périmée | 467 | 58,9 % | 0 ± 5,8 |
| Carnet de commandes | 527 | 51,4 % | -2,4 ± 5,8 |
| Réchaud à alcool | 477 | 25,6 % | -6,9 ± 8,7 |
| Carapace de plomb | 506 | 61,1 % | -11,8 ± 5,4 |

### Autres artefacts : extrêmes (possédés au moins 25 fois)

| Nom | Possédé | Écart (points) |
| --- | ---: | ---: |
| Pétards de fête | 152 | +6,1 ± 5,5 |
| Cale à poncer | 143 | +5,2 ± 5,7 |
| Fer à souder | 97 | +4,7 ± 7,3 |
| Jupes à charnières | 37 | +4,7 ± 9,1 |
| Huile de rodage | 42 | +4,3 ± 11,6 |
| Aimant de poche | 130 | +4,3 ± 6,1 |
| Fiole graduée | 119 | +4 ± 5,9 |
| Chiffon d’atelier | 127 | +3,1 ± 5,8 |
| … |  |  |
| Compresseur muet | 32 | -4 ± 11,6 |
| Figurine du chef | 273 | -4,5 ± 3,7 |
| Lampe d’établi | 230 | -4,7 ± 4,4 |
| Pointe diamant | 118 | -5,6 ± 6,2 |
| Tampon amortisseur | 157 | -6,6 ± 4,7 |
| Bain décapant | 37 | -7,1 ± 11,5 |
| Décalque rare | 86 | -7,3 ± 6,1 |
| Carnet balistique | 72 | -8,8 ± 6,8 |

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
- **Difficulté 5** : 22,7 % en moyenne au lieu de 20 au plus. Les +10 % de dégâts des niveaux 2 à 4 sont arrondis en dessous à chaque obus : un obus de 9 reste à 9. Passer à +15 % suffirait sans
  doute, mais le nombre est aussi écrit dans l'interface (`diff.2` à `diff.4`).
- **Durée** : le Billard gagne en 32 minutes, Casemate et Démonteur en 40 à 44, hors carte, butin et boutique. Allonger leurs combats rendrait le Rempart trop long.
- **Élites du Rempart** : 9,7 tours en moyenne au lieu de 8 au plus.
- **Déblocages** : un compte neuf gagne un peu plus souvent (35 % en moyenne) qu'un compte complet (32 %), surtout avec la Casemate et le Démonteur. Un paquet de cartes plus petit fait revenir
  les meilleures plus souvent.
- **Canon fendu** reste l'artefact de boss le plus rentable (+20 ± 8,5 points), mais le bot ne le prend qu'une fois sur quatre, quand il lui va. À surveiller avec de vrais joueurs.

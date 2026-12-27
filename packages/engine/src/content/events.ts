/**
 * Les 24 événements : 6 communs aux trois actes, puis 6 par acte. Les conséquences chiffrées sont écrites sous chaque
 * choix par `describeEventOption` ; ici, seulement la scène. La dernière option n'a jamais de condition : on peut
 * toujours sortir. Pour un tirage (`chance`), `thenText`/`elseText` REMPLACENT `result` : chacun se lit seul.
 */
import type { EventDef, L10n, RunCond, RunEffect } from '../types.ts';

/** Texte FR/EN : apostrophes et guillemets courbes, espaces insécables : ajoutés ici pour garder une source facile à relire. */
const t = (fr: string, en: string): L10n => ({
  fr: fr.replaceAll("'", '’').replace(/ ([!?;:»])/g, '\u00A0$1').replaceAll('« ', '«\u00A0'),
  en: en.replaceAll("'", '’').replace(/"([^"]*)"/g, '“$1”'),
});
type Option = EventDef['options'][number];
const option = (label: L10n, result: L10n, effects: RunEffect[], cond?: RunCond): Option =>
  ({ label, ...(cond ? { if: cond } : {}), effects, result });
const chance = (pct: number, then: RunEffect[], thenText: L10n, orElse: RunEffect[], elseText: L10n): RunEffect =>
  ({ op: 'chance', pct, then, else: orElse, thenText, elseText });

const scrap = (n: number): RunEffect => ({ op: 'scrap', n });
const hurt = (n: number): RunEffect => ({ op: 'hurt', n });
const heal = (pct: number): RunEffect => ({ op: 'heal', pct });
const maxHp = (n: number): RunEffect => ({ op: 'maxHp', n });
const relic = (what: Omit<Extract<RunEffect, { op: 'relic' }>, 'op'>): RunEffect => ({ op: 'relic', ...what });
const potion: RunEffect = { op: 'potion' };
const malus = (kind: 'rouille' | 'bavure' | 'eclat' | 'surchauffe' | 'enrayage'): RunEffect => ({ op: 'gainCard', id: `malus-${kind}` });
const deck = (action: 'upgrade' | 'remove' | 'transform' | 'duplicate', n = 1, random = false): RunEffect =>
  ({ op: 'deck', action, n, ...(random ? { random } : {}) });
const atLeastHp = (gt: number): RunCond => ({ k: 'hp', gt });
const canPay = (gte: number): RunCond => ({ k: 'scrap', gte });

const ANY: EventDef['acts'] = [1, 2, 3];

// ─── Communs aux trois actes ──────────────────────────────────────────────────────────────────────
const common: EventDef[] = [
  {
    id: 'ev-tube-de-colle', acts: ANY, title: t('Tube de colle percé', 'Leaky Glue Tube'),
    text: t(
      "Un tube de colle éventré barre la route. La flaque avance d'un millimètre par minute, ce qui, à ton échelle, s'appelle une marée. Au milieu, quelque chose de précieux finit de couler.",
      "A burst glue tube blocks the road. The puddle creeps forward one millimeter a minute, which at your scale counts as a tide. Something valuable is sinking in the middle of it.",
    ),
    options: [
      option(t('Remorquer le tube', 'Tow the tube'),
        t("Tu repars avec le tube sur le dos. Il fuit, mais il tient. Toi aussi, surtout aux articulations.", 'You leave with the tube on your back. It leaks, but it holds. So do you, mostly at the joints.'),
        [relic({ id: 'evt-tube-de-colle' }), malus('bavure')]),
      option(t('Plonger pour le trésor', 'Dive for the treasure'),
        t("Tu ressors avec une poignée de ferraille et une patine que tu n'avais pas demandée. La moitié de ta peinture est restée au fond.", "You surface with a fistful of scrap and a finish you never asked for. Half your paint stayed at the bottom."),
        [hurt(8), scrap(75)], atLeastHp(8)),
      option(t('Combler une vieille fissure', 'Seal an old crack'),
        t('Un point ici, un point là. Tu attends que ça sèche en comptant les poils du pinceau.', 'A dab here, a dab there. You wait for it to dry and count the hairs on the brush.'),
        [{ op: 'heal', n: 12 }]),
    ],
    art: 'a split glue tube flooding a miniature road with thick amber glue, a tiny model tank hesitating at the shiny edge of the puddle',
  },
  {
    id: 'ev-chat', acts: ANY, title: t('Le chat passe', 'The Cat Walks By'),
    text: t(
      "Le sol tremble, puis plus rien. Une patte grande comme un immeuble se pose à côté de toi, sans bruit. Le chat de la maison a trouvé un nouveau jouet, et il a tout l'après-midi.",
      "The ground shakes, then goes quiet. A paw the size of a building lands beside you without a sound. The house cat has found a new toy, and has the whole afternoon free.",
    ),
    options: [
      option(t('Faire le mort', 'Play dead'),
        t('Tu coupes le moteur et tu attends.', 'You cut the engine and wait.'),
        [chance(60,
          [heal(20)], t("Il te renifle, te juge décevant et s'endort contre toi. C'est chaud, ça ronronne. Tu n'as pas aussi bien dormi depuis la boîte.", "It sniffs you, finds you disappointing and falls asleep against you. Warm, purring. You have not slept this well since the box."),
          [hurt(10)], t("Un tank mort roule très bien sous un canapé. Il te faut une heure pour revenir, et le chat t'attendait à la sortie.", 'A dead tank slides beautifully under a sofa. It takes you an hour to get back, and the cat is waiting at the exit.'))]),
      option(t('Grimper sur son dos', 'Climb on its back'),
        t("Dix secondes de rodéo, trois étagères traversées, un vase de moins. Tu retombes à côté d'une réserve que personne n'avait encore ouverte.", 'Ten seconds of rodeo, three shelves crossed, one vase fewer. You land next to a stash nobody had opened yet.'),
        [hurt(12), relic({ rarity: 'common' })], atLeastHp(12)),
      option(t('Lancer ta ferraille au loin', 'Throw your scrap away'),
        t("Le bruit l'attire de l'autre côté de la table. Tu en profites pour te délester d'une pièce qui cliquetait trop.", 'The clatter draws it across the table. You use the time to drop a part that rattled too much.'),
        [scrap(-45), deck('remove')], canPay(45)),
      option(t('Reculer tout doucement', 'Back away slowly'),
        t("Un centimètre. Un autre. Le chat bâille. Tu n'as jamais fait une manœuvre aussi propre, et personne ne l'a vue.", 'One centimeter. Then another. The cat yawns. It was the cleanest maneuver of your life, and nobody saw it.'),
        [hurt(3)]),
    ],
    art: 'a giant ginger cat paw resting on a cutting mat beside a tiny frightened model tank, blurred whiskers and curious amber eyes above',
  },
  {
    id: 'ev-tiroir', acts: ANY, title: t('Le tiroir à restes', 'The Leftovers Drawer'),
    text: t(
      "Un tiroir entrouvert. Dedans, vingt ans de pièces en trop : roues dépareillées, chenilles orphelines, une tourelle qui n'appartient à aucun char connu. Il grince quand tu t'approches, et il a l'air de vouloir se refermer.",
      "A drawer left ajar. Inside, twenty years of spare parts: odd wheels, orphaned tracks, a turret that fits no known tank. It creaks as you approach, and looks ready to slam shut.",
    ),
    options: [
      option(t('Rafler le dessus', 'Grab the top layer'),
        t("Deux poignées et tu files. Le tiroir claque derrière toi, vexé.", 'Two handfuls and you are gone. The drawer slams behind you, offended.'),
        [scrap(45)]),
      option(t('Fouiller tout au fond', 'Dig to the bottom'),
        t("Sous les roues, une merveille emballée dans du papier de soie. Et sous la merveille, une tache d'humidité qui te suit depuis.", 'Under the wheels, a marvel wrapped in tissue paper. And under the marvel, a patch of damp that has followed you ever since.'),
        [relic({ rarity: 'common' }), malus('rouille')]),
      option(t('Échanger une pièce', 'Swap a part'),
        t('Tu laisses une pièce, tu en prends une autre. Elle ne rentre pas. Avec un peu de lime, elle rentre.', 'You leave a part and take another. It does not fit. With a bit of filing, it fits.'),
        [deck('transform')]),
    ],
    art: 'an open wooden workbench drawer overflowing with mismatched plastic wheels, loose tracks, brass scraps and orphan turrets, seen from a tiny viewpoint',
  },
  {
    id: 'ev-notice', acts: ANY, title: t('Notice en charabia', 'Unreadable Manual'),
    text: t(
      "Une notice de montage, dépliée sur quatre mètres. Les schémas sont superbes, le texte ressemble à une averse. L'étape 7 montre clairement un tank avec six tourelles, et une main qui dit que c'est normal.",
      "An instruction sheet, unfolded over four meters. The diagrams are superb, the writing looks like rainfall. Step 7 clearly shows a tank with six turrets, and a hand gesture saying this is fine.",
    ),
    options: [
      option(t('Suivre les schémas', 'Follow the diagrams'),
        t("Tu arrives au bout, avec deux pièces neuves et la certitude de les avoir montées à l'envers. Ça marche quand même.", 'You reach the end with two new parts and the firm belief that both are upside down. They work anyway.'),
        [deck('transform', 2)]),
      option(t('Improviser', 'Wing it'),
        t('Tu regardes ailleurs et tu laisses faire tes pinces.', 'You look away and let your tweezers decide.'),
        [chance(55,
          [deck('upgrade', 2, true)], t("Tu sautes les étapes 3 à 11. Le résultat est meilleur que le dessin, et tu ne sauras jamais pourquoi.", 'You skip steps 3 to 11. The result beats the drawing, and you will never know why.'),
          [malus('enrayage')], t("Il te reste une vis. Il ne devrait pas te rester de vis. Quelque chose, quelque part, vient de se coincer.", 'You have one screw left. You should not have a screw left. Somewhere inside, something has just jammed.'))]),
      option(t('Voler la page 9', 'Steal page 9'),
        t("C'est toujours la page qui manque aux autres. Le coupable, maintenant, c'est toi. Tu as aussi récolté le tour de tasse à café qui allait avec.", 'It is always the page everyone else is missing. The culprit is now you. The damp coffee ring came with it.'),
        [relic({ id: 'evt-notice-manquante' }), malus('rouille')]),
    ],
    art: 'a huge unfolded instruction sheet with abstract exploded diagrams of a tank and curved arrows, draped over paint jars like a tent',
  },
  {
    id: 'ev-troc', acts: ANY, title: t('Troc au bord du tapis', 'Swap Meet'),
    text: t(
      "Trois vieux tanks ont étalé leur marchandise sur un chiffon. Ils parlent tous en même temps, chacun jure que les deux autres sont des escrocs. À vue de nez, ils ont tous raison.",
      "Three old tanks have laid out their goods on a rag. They all talk at once, each swearing the other two are crooks. At a glance, all three are right.",
    ),
    options: [
      option(t('Troquer un artefact', 'Trade a relic'),
        t("Il prend le tien sans même le regarder, et te tend le sien avec un clin d'œil. Tu as un doute. Lui aussi.", 'He takes yours without a glance and hands you his with a wink. You have doubts. So does he.'),
        [{ op: 'loseRelic' }, relic({ rarity: 'uncommon' })], { k: 'hasRelics', gte: 1 }),
      option(t('Acheter le lot mystère', 'Buy the mystery bundle'),
        t("Le sac contient deux flacons, un bouton de chemise et une odeur. Tu gardes les flacons.", 'The bag holds two bottles, a shirt button and a smell. You keep the bottles.'),
        [scrap(-40), potion, potion], canPay(40)),
      option(t('Payer une leçon', 'Pay for a lesson'),
        t("« Le secret, petit, c'est la deuxième couche. » C'est le seul bon conseil de la journée, et il valait son prix.", '"The secret, kid, is the second coat." It is the only good advice of the day, and worth the money.'),
        [scrap(-55), deck('upgrade')], canPay(55)),
      option(t('Passer ton chemin', 'Walk on'),
        t("Ils t'insultent un peu, pour la forme. L'un d'eux te lance une rondelle. Tu la gardes.", 'They insult you a little, for the sake of it. One of them throws a washer at you. You keep it.'),
        [scrap(12)]),
    ],
    art: 'three battered old model tanks huddled around a paint-stained rag covered with tiny trinkets, brass bits and little bottles, haggling under a desk lamp',
  },
  {
    id: 'ev-lampe', acts: ANY, title: t('Panne de lampe', 'Lights Out'),
    text: t(
      "La lampe grésille, clignote, puis s'éteint. Le monde entier tient maintenant dans le rond de tes phares. Quelque part dans le noir, quelque chose roule, s'arrête quand tu t'arrêtes, et repart avec toi.",
      "The lamp buzzes, flickers and dies. The whole world now fits inside your headlights. Somewhere in the dark something is rolling, stopping when you stop, starting when you start.",
    ),
    options: [
      option(t('Suivre le bruit', 'Follow the noise'),
        t('Tu avances, phares baissés.', 'You move forward with your lights low.'),
        [chance(60,
          [scrap(90)], t("C'était une bille. Une grosse bille, qui a roulé jusqu'à un tas de ferraille que personne ne surveille. Tu la remercies.", 'It was a marble. A large marble, which has rolled all the way to an unguarded pile of scrap. You thank it.'),
          [hurt(12)], t("C'était le bord de la table. Tu le découvres en deux temps : le vide, puis le tapis.", 'It was the edge of the table. You discover it in two stages: the drop, then the rug.'))]),
      option(t('Réparer le fusible', 'Fix the fuse'),
        t("Une gerbe d'étincelles, une odeur de brûlé, et la lumière revient. Sous un bon éclairage, ce qu'il te restait à peindre saute aux yeux.", 'A burst of sparks, a burning smell, and the light is back. Under proper lighting, what still needed painting is obvious.'),
        [hurt(7), deck('upgrade')], atLeastHp(7)),
      option(t('Attendre la lumière', 'Wait for the light'),
        t("Rien ne vient, à part le matin. Tu te réveilles reposé, à côté d'une bille qui devait rouler toute seule.", 'Nothing comes except morning. You wake up rested, next to a marble that must have been rolling on its own.'),
        [heal(18)]),
    ],
    art: 'a lone model tank in pitch darkness with two small warm headlights revealing scattered tools, a large glass marble gleaming at the edge of the light',
  },
];

// ─── Acte I : L'Établi ────────────────────────────────────────────────────────────────────────────
const act1: EventDef[] = [
  {
    id: 'ev-bain-d-appret', acts: [1], title: t("Bain d'apprêt", 'Primer Bath'),
    text: t(
      "Un bac de liquide gris, tiède, parfaitement lisse. On y trempe les modèles ratés pour qu'ils recommencent leur vie. Un panneau dessiné à la main montre un tank qui entre fâché et ressort sans aucune expression.",
      "A tub of gray liquid, lukewarm and perfectly smooth. Failed models are dipped here to start life over. A hand-drawn sign shows a tank going in angry and coming out with no expression at all.",
    ),
    options: [
      option(t('Plonger en entier', 'Go all the way in'),
        t("Tu ressors gris, lisse et léger. Tu as oublié deux ou trois choses. Tu ne sais plus lesquelles, c'est bon signe.", 'You come out gray, smooth and light. You have forgotten a thing or two. You no longer know what, which is a good sign.'),
        [maxHp(-6), deck('remove', 2)]),
      option(t('Tremper les chenilles', 'Dip your tracks'),
        t("Juste les chenilles. C'est tiède, ça picote. Un des ratés te raconte sa vie, tu fais semblant d'écouter.", 'Just the tracks. It is warm and it tingles. One of the failures tells you his life story, and you pretend to listen.'),
        [heal(22)]),
      option(t('Racler le fond du bac', 'Scrape the bottom'),
        t("Au fond, il y a tout ce que les autres ont laissé. C'est un peu triste, et ça se revend bien.", 'At the bottom lies everything the others left behind. It is a little sad, and it sells well.'),
        [scrap(55), malus('eclat')]),
    ],
    art: 'a shallow tub of smooth gray primer with a model tank half submerged, emerging blank and uniformly gray, drips forming perfect rings on the surface',
  },
  {
    id: 'ev-grappe-intacte', acts: [1], title: t('Grappe intacte', 'Untouched Sprue'),
    text: t(
      "Une grappe complète, jamais détachée. Toutes les pièces sont là, encore reliées à leur cadre, dans leur sachet. On entend presque le plastique retenir son souffle.",
      "A complete sprue, never cut. Every part is there, still joined to its frame, still in its bag. You can almost hear the plastic holding its breath.",
    ),
    options: [
      option(t('Couper proprement', 'Cut it cleanly'),
        t("Clic. Clic. Clic. Pas une bavure. Tu regrettes que personne ne t'ait vu faire.", 'Snip. Snip. Snip. Not a single flaw. You wish someone had been watching.'),
        [{ op: 'cardReward' }]),
      option(t('Tout arracher à la main', 'Rip it all off by hand'),
        t("Ça va plus vite et ça fait un bruit terrible. Tu as deux fois plus de pièces, et du plastique partout où il ne faut pas.", 'It is faster and makes a terrible noise. You get twice the parts, and plastic everywhere it should not be.'),
        [{ op: 'cardReward' }, { op: 'cardReward' }, malus('bavure')]),
      option(t('La revendre sous sachet', 'Sell it sealed'),
        t("Un collectionneur te l'achète sans discuter, puis te demande si tu l'as touchée. Tu mens très bien.", 'A collector buys it without haggling, then asks whether you touched it. You lie very well.'),
        [scrap(60)]),
    ],
    art: 'a pristine gray plastic sprue frame inside a clear bag, neat rows of tiny unassembled tank parts, soft window light and small cutting pliers nearby',
  },
  {
    id: 'ev-decalques', acts: [1], title: t('Décalques à la dérive', 'Decals Adrift'),
    text: t(
      "Une planche de décalques flotte dans une soucoupe d'eau tiède. Les motifs se décollent doucement : poissons, flammes, un numéro treize qui a l'air content de te voir. Il faut choisir vite, ils ne survivront pas à la prochaine vague.",
      "A decal sheet floats in a saucer of warm water. The designs are slowly lifting off: fish, flames, a number thirteen that seems pleased to see you. Choose fast, they will not survive the next ripple.",
    ),
    options: [
      option(t('Prendre le plus rare', 'Take the rarest one'),
        t("Il se pose de travers, évidemment. En voulant le recentrer, tu arraches un peu de ta peinture. De loin, l'ensemble a fière allure.", 'It lands crooked, of course. Trying to straighten it, you peel off some of your paint. From a distance it all looks splendid.'),
        [relic({ id: 'evt-decalque-rare' }), malus('eclat')]),
      option(t('En copier un', 'Copy one'),
        t("Même motif, même place, même éclat. Tu poses les deux côte à côte et tu ne sais déjà plus lequel est le vrai.", 'Same design, same spot, same shine. You lay them side by side and have already lost track of the original.'),
        [deck('duplicate')]),
      option(t("Boire l'eau de la soucoupe", 'Drink from the saucer'),
        t("Goût colle, arrière-goût papier. Étrangement, ça fait du bien.", 'Notes of glue, with a paper finish. Strangely, it does you good.'),
        [{ op: 'heal', n: 14 }]),
    ],
    art: 'a sheet of colorful waterslide decals floating in a white saucer, fish and flame shapes peeling loose, tiny tweezers reaching over the rim',
  },
  {
    id: 'ev-figurine', acts: [1], title: t('Le chef sans char', 'Commander, No Tank'),
    text: t(
      "Une figurine de chef de char, bras tendu, debout sur une gomme. Elle dirige des manœuvres depuis des années, sans personne au bout. En te voyant, elle ne baisse pas le bras : elle le pointe sur toi.",
      "A tank commander figure, arm outstretched, standing on an eraser. He has been directing maneuvers for years with nobody on the other end. When he sees you he does not lower his arm. He points it at you.",
    ),
    options: [
      option(t("L'embarquer", 'Take him aboard'),
        t("Il s'installe dans ta tourelle et critique aussitôt la peinture, la conduite et le café. Pour payer sa place, il exige que tu vendes « tout ce bazar ».", 'He settles into your turret and at once criticizes the paint, the driving and the coffee. To earn his seat, he makes you sell "all this junk".'),
        [scrap(-70), relic({ id: 'evt-figurine-chef' })], canPay(70)),
      option(t('Suivre un entraînement', 'Do a training session'),
        t("Six heures de demi-tours. Tu as mal partout, mais tu sais maintenant faire une chose correctement.", 'Six hours of about-turns. Everything hurts, but there is now one thing you can do properly.'),
        [hurt(9), deck('upgrade')], atLeastHp(9)),
      option(t('Lui rendre son salut', 'Return his salute'),
        t("Il reste bras tendu, ému. En partant, tu trouves quelques pièces posées dans ta trappe. Tu n'en parleras à personne.", 'He stands there, arm out, moved. As you leave you find a few coins tucked in your hatch. You will tell no one.'),
        [scrap(25)]),
    ],
    art: 'a comical round-bellied toy captain with a white moustache, yellow raincoat and sewing thimble for a helmet, standing proudly on a pink eraser with a toy telescope, long shadow across the workbench',
  },
  {
    id: 'ev-pinces', acts: [1], title: t('Pinces coincées', 'Stuck Tweezers'),
    text: t(
      "Une paire de pinces est coincée sous un dictionnaire. Entre ses mâchoires, un éclat doré. Le dictionnaire est ouvert à la lettre R, et il pèse quatre cents fois ton poids.",
      "A pair of tweezers is wedged under a dictionary. Something golden glints between its jaws. The dictionary is open at the letter R, and weighs four hundred times what you do.",
    ),
    options: [
      option(t('Tirer un bon coup', 'Give it a good pull'),
        t('Tu cales tes chenilles et tu tires.', 'You dig in your tracks and pull.'),
        [chance(50,
          [relic({ rarity: 'uncommon' })], t("Les pinces cèdent d'un coup. Tu traverses la moitié de l'établi en marche arrière, avec ta prise. Aucun mot ne décrit ta joie, même à la lettre R.", 'The tweezers give all at once. You cross half the workbench in reverse, prize in hand. No word describes your joy, not even under R.'),
          [hurt(14)], t("Les pinces ne bougent pas. Le dictionnaire, si. Tu découvres le mot « rabougri » d'extrêmement près.", 'The tweezers do not move. The dictionary does. You get to study the word "runt" at extremely close range.'))], atLeastHp(14)),
      option(t('Pousser le dictionnaire', 'Push the dictionary'),
        t("Trois heures pour gagner un centimètre. Tu casses une dent de barbotin et tu récupères le doré : du papier de chocolat, mais beaucoup.", 'Three hours to gain one centimeter. You chip a sprocket and recover the gold: chocolate foil, but plenty of it.'),
        [hurt(5), scrap(60)], atLeastHp(5)),
      option(t('Lire la page', 'Read the page'),
        t("« Ricochet, n. m. : rebond d'un projectile. » Tu relis trois fois. Ça change ta façon de voir les choses.", '"Ricochet, n.: the rebound of a projectile." You read it three times. It changes how you see things.'),
        [deck('transform')]),
    ],
    art: 'metal tweezers wedged under an enormous old open book, a golden glint held between the tips, a tiny tank attached with thread trying to pull',
  },
  {
    id: 'ev-pot-renverse', acts: [1], title: t('Pot renversé', 'Spilled Paint'),
    text: t(
      "Un pot de peinture vient de basculer. La vague avance lentement, d'un rouge magnifique, et recouvre tout : règles, vis, principes. Tu as quelques secondes pour décider si tu es assorti.",
      "A paint jar has just tipped over. The wave rolls forward slowly, a magnificent red, covering everything: rulers, screws, principles. You have a few seconds to decide whether it suits you.",
    ),
    options: [
      option(t('Rouler dedans', 'Roll in it'),
        t("Tu ressors éclatant. Il y en a aussi dans la culasse, dans les phares et dans les idées.", 'You come out dazzling. There is also some in the breech, in the headlights and in your thoughts.'),
        [deck('upgrade', 2, true), malus('bavure')]),
      option(t('Y tremper un pinceau', 'Dip a brush'),
        t("Une pièce, une couche, bien tendue. Le temps de finir, la vague t'arrive aux galets et décape ce qu'elle touche.", 'One part, one coat, nice and even. By the time you finish, the wave has reached your road wheels and stripped what it touched.'),
        [hurt(6), deck('upgrade')], atLeastHp(6)),
      option(t('Remplir une fiole', 'Fill a bottle'),
        t("Tu en sauves une fiole. L'étiquette a coulé, ce sera la surprise.", 'You save one bottle. The label has run, so it will be a surprise.'),
        [potion]),
    ],
    art: 'a tipped glass jar spilling a glossy wave of crimson paint across a green cutting mat, a small model tank facing it bravely',
  },
];

// ─── Acte II : Le Grenier ─────────────────────────────────────────────────────────────────────────
const act2: EventDef[] = [
  {
    id: 'ev-malle', acts: [2], title: t('La malle cadenassée', 'The Padlocked Trunk'),
    text: t(
      "Une malle, un cadenas, une odeur de lavande et de secret. Le cadenas est rouillé mais fier. Par le trou de la serrure, on voit briller quelque chose qui n'a pas vu le jour depuis longtemps.",
      "A trunk, a padlock, a smell of lavender and secrets. The padlock is rusty but proud. Through the keyhole you can see something shining that has not met daylight in years.",
    ),
    options: [
      option(t('Enfoncer la malle', 'Ram the trunk'),
        t("Au quatrième assaut, c'est la malle qui cède. De peu. Ta caisse a pris la forme du coin.", 'On the fourth charge, the trunk gives in. Narrowly. Your hull now has the shape of its corner.'),
        [hurt(16), relic({ rarity: 'uncommon' })], atLeastHp(16)),
      option(t('Crocheter la serrure', 'Pick the lock'),
        t("Un fil de laiton, de la patience et un peu de chance.", 'A length of brass wire, some patience and a bit of luck.'),
        [chance(45,
          [relic({ rarity: 'common' }), scrap(40)], t("Clic. Le plus joli bruit du grenier. À l'intérieur, tout est rangé, étiqueté et désormais à toi.", 'Click. The prettiest sound in the attic. Inside, everything is sorted, labelled and now yours.'),
          [malus('rouille')], t("Le fil casse dans la serrure et la rouille te tombe dessus. Le cadenas n'a pas bougé. Il a l'air encore plus fier.", 'The wire snaps in the lock and the rust rains down on you. The padlock has not moved. It looks prouder than ever.'))]),
      option(t('Dévisser les ferrures', 'Unscrew the fittings'),
        t("Tu laisses la malle à ses secrets et tu repars avec ses coins en métal. Tout le monde garde un peu de dignité, sauf la malle.", 'You leave the trunk its secrets and take its metal corners. Everyone keeps some dignity, except the trunk.'),
        [scrap(50)]),
    ],
    art: 'an old leather trunk with a rusty padlock in a dusty attic, golden light leaking through the keyhole onto a tiny model tank in front',
  },
  {
    id: 'ev-train', acts: [2], title: t('Train électrique', 'The Train Set'),
    text: t(
      "Le train tourne tout seul depuis Noël. Personne n'a pensé à l'éteindre, et lui n'a pas pensé à s'arrêter. Il ralentit en passant devant toi, portes ouvertes, et le contrôleur en étain te regarde avec insistance.",
      "The train has been running by itself since Christmas. Nobody thought to switch it off, and it never thought to stop. It slows down as it passes, doors open, and the tin conductor gives you a meaningful look.",
    ),
    options: [
      option(t('Acheter un billet couchette', 'Buy a sleeper ticket'),
        t("Douze tours de circuit dans des draps propres. Tu descends exactement où tu es monté, mais en bien meilleur état.", 'Twelve laps in clean sheets. You get off exactly where you got on, but in far better shape.'),
        [scrap(-50), heal(45)], canPay(50)),
      option(t('Voyager sans billet', 'Ride without a ticket'),
        t('Tu montes par le toit, le plus naturellement du monde.', 'You climb on by the roof, as if it were the most natural thing in the world.'),
        [chance(50,
          [heal(30), scrap(30)], t("Le contrôleur est peint sur la porte. Tu dors comme un wagon, et quelqu'un avait oublié sa monnaie sur la banquette.", 'The conductor is painted on the door. You sleep like a freight car, and somebody left their change on the seat.'),
          [hurt(10), scrap(-30)], t("Le contrôleur n'était pas décoratif. Il t'inflige une amende, puis la porte. Dans cet ordre, et en marche.", 'The conductor was not decorative. He gives you a fine, then the door. In that order, and while moving.'))]),
      option(t('Démonter un aiguillage', 'Dismantle a switch'),
        t("Le train part désormais vers le placard. Tu as gagné une jolie pièce de mécanique et, sans doute, un ennemi.", 'The train now heads into the closet. You have gained a fine piece of engineering and, most likely, an enemy.'),
        [{ op: 'cardReward', rarity: 'uncommon' }, malus('enrayage')]),
    ],
    art: 'a vintage toy train circling an attic floor at dusk with lit windows and open doors, a tin conductor leaning out toward a small model tank',
  },
  {
    id: 'ev-loupe', acts: [2], title: t('La loupe oubliée', 'The Forgotten Lens'),
    text: t(
      "Une loupe posée contre la lucarne concentre le soleil en un point blanc. Le point se promène sur le plancher et laisse derrière lui un trait noir, bien net. Il avance vers toi, sans se presser.",
      "A magnifying glass leaning on the skylight focuses the sun into one white dot. The dot wanders across the floorboards, leaving a neat black line behind it. It is heading your way, in no hurry.",
    ),
    options: [
      option(t('Aller la décrocher', 'Go and take it down'),
        t("Tu traverses le rayon deux fois, parce que la première tu avais oublié la loupe. Elle est fêlée, tu es tiède. Marché conclu.", 'You cross the beam twice, because the first time you forgot the lens. It is cracked, you are medium rare. Deal.'),
        [hurt(10), relic({ id: 'evt-loupe-felee' })], atLeastHp(10)),
      option(t('Souder au soleil', 'Weld by sunlight'),
        t("Travail de précision, finition parfaite. La chaleur, elle, est restée à l'intérieur.", 'Precision work, flawless finish. The heat, however, has stayed inside.'),
        [deck('upgrade', 2), malus('surchauffe')], { k: 'upgradable' }),
      option(t("Rester à l'ombre", 'Stay in the shade'),
        t("Le point blanc passe, hésite, et s'en prend à une mouche en plastique. Tu profites de l'ombre, et du spectacle.", 'The white dot passes, hesitates and picks on a plastic fly instead. You enjoy the shade, and the show.'),
        [heal(12)]),
    ],
    art: 'a brass magnifying glass leaning against a skylight, focusing sunlight into a burning white dot tracing a scorched line toward a miniature tank',
  },
  {
    id: 'ev-maison-de-poupee', acts: [2], title: t('Maison de poupée', 'The Dollhouse'),
    text: t(
      "Une maison à trois étages, sans façade. À l'intérieur, la table est mise pour quatre et le thé est peint dans les tasses. Une voix douce t'invite à entrer. Il n'y a personne dans la pièce.",
      "A three-story house with no front wall. Inside, the table is laid for four and the tea is painted into the cups. A soft voice invites you in. There is nobody in the room.",
    ),
    options: [
      option(t('Prendre le thé', 'Stay for tea'),
        t("Tu bois de la peinture dans une tasse minuscule, assis très droit. C'est absurde et merveilleux. Au moment de partir, ta chaise a rouillé avec toi dessus.", 'You drink paint from a minuscule cup, sitting very straight. It is absurd and wonderful. By the time you leave, your chair has rusted with you on it.'),
        [heal(50), malus('rouille')]),
      option(t("Fouiller l'étage", 'Search upstairs'),
        t("Une boîte à bijoux, une cassette, un portrait dont les yeux suivent tes chenilles. La voix douce répète « au voleur » de plus en plus près.", 'A jewel case, a strongbox, a portrait whose eyes follow your tracks. The soft voice repeats "thief", closer every time.'),
        [scrap(110), hurt(8), malus('eclat')], atLeastHp(8)),
      option(t('Emménager une semaine', 'Move in for a week'),
        t("On te tricote une housse. On te donne un prénom. Tu pars sur la pointe des chenilles, plus solide, en laissant de quoi payer le tricot.", 'Someone knits you a cozy. Someone gives you a name. You leave on tiptoe, sturdier than before, with enough left on the table to cover the wool.'),
        [scrap(-35), maxHp(7)], canPay(35)),
      option(t('Refuser poliment', 'Decline politely'),
        t("La voix comprend. Elle te souhaite bonne route et referme une porte qui n'existait pas. Un petit flacon t'attend sur le perron.", 'The voice understands. It wishes you a safe trip and closes a door that was not there. A small bottle is waiting on the porch.'),
        [potion]),
    ],
    art: 'an open-fronted antique dollhouse glowing at night in an attic, a tiny model tank squeezed at a miniature tea table with porcelain cups',
  },
  {
    id: 'ev-boite-scellee', acts: [2], title: t('Boîte jamais ouverte', 'Never Opened'),
    text: t(
      "Une maquette introuvable, encore sous cellophane. Fermée, elle vaut une fortune. Ouverte, elle vaut ce qu'elle a toujours voulu être. Elle ne dit rien, mais le carton frémit.",
      "An impossible-to-find kit, still in its shrink wrap. Sealed, it is worth a fortune. Opened, it is worth what it always wanted to be. It says nothing, but the cardboard quivers.",
    ),
    options: [
      option(t("L'ouvrir", 'Open it'),
        t("Le cellophane crie, quelque part un collectionneur se réveille en sueur. Les pièces sont parfaites. La colle du sachet, elle, a coulé partout.", 'The shrink wrap screams, and somewhere a collector wakes in a cold sweat. The parts are perfect. The glue in the bag has leaked all over them.'),
        [{ op: 'cardReward', rarity: 'rare' }, malus('bavure')]),
      option(t('La vendre fermée', 'Sell it sealed'),
        t("L'acheteur la range dans une armoire, dans une autre boîte. Tu comptes ta ferraille en évitant de regarder le carton.", 'The buyer puts it in a cupboard, inside another box. You count your scrap and avoid looking at the cardboard.'),
        [scrap(100)]),
      option(t('La secouer', 'Shake it'),
        t("Ça sonne creux, puis plein, puis ça tombe par un coin. Tu récupères ce qui dépasse et tu recolles le reste.", 'It sounds hollow, then full, then something drops out of one corner. You keep what fell and glue the rest shut.'),
        [potion, scrap(20)]),
    ],
    art: 'a mint vintage model kit box wrapped in shiny cellophane on a dusty attic shelf, plain cover picture of a tank, moonlight glinting on its wrapping',
  },
  {
    id: 'ev-veteran', acts: [2], title: t('Vétéran poussiéreux', 'The Dusty Veteran'),
    text: t(
      "Sous un drap, un très vieux tank en métal. Il a perdu un canon, une chenille et le fil de la conversation. « Approche, dit-il. De mon temps, on perçait à la main. »",
      'Under a sheet sits a very old metal tank. He has lost a barrel, a track and the thread of the conversation. "Come closer," he says. "In my day we pierced by hand."',
    ),
    options: [
      option(t('Écouter ses histoires', 'Listen to his stories'),
        t("La même bataille, quatre fois, avec quatre fins. À la cinquième, tu comprends enfin ce que tu faisais de travers.", 'The same battle, four times, with four endings. By the fifth, you finally see what you have been doing wrong.'),
        [deck('upgrade')]),
      option(t('Lui payer une révision', 'Pay for his overhaul'),
        t("Graissé, repeint, redressé : il a vingt ans de moins. Il insiste pour te donner sa plaque de ventre. « Je m'assieds, de toute façon. »", 'Greased, repainted, straightened: he looks twenty years younger. He insists on giving you his belly plate. "I mostly sit, these days."'),
        [scrap(-65), maxHp(10)], canPay(65)),
      option(t('Se servir pendant sa sieste', 'Rob him while he naps'),
        t("Il dort la bouche ouverte. Tu prends ce qui se dévisse. En partant, tu l'entends murmurer : « Bon choix, petit. » C'est bien pire que des reproches.", 'He sleeps with his hatch open. You take whatever unscrews. As you leave you hear him murmur, "Good pick, kid." It is far worse than being scolded.'),
        [relic({ rarity: 'uncommon' }), malus('rouille'), malus('rouille')]),
    ],
    art: 'a very old dented die-cast metal toy tank under a dusty white sheet, missing one track, kindly posture, warm light through attic boards',
  },
];

// ─── Acte III : La Vitrine ────────────────────────────────────────────────────────────────────────
const act3: EventDef[] = [
  {
    id: 'ev-concours', acts: [3], title: t('Concours de maquettes', 'The Model Contest'),
    text: t(
      "Des tables nappées de blanc, des loupes, un silence de bibliothèque. Les concurrents ne se regardent pas, ils se jaugent. Il reste une place dans la catégorie « Blindés, état d'usage ».",
      'Tables draped in white, magnifiers, the hush of a library. The contestants do not look at each other, they appraise. One slot is left in the "Armor, used condition" category.',
    ),
    options: [
      option(t("Payer l'inscription", 'Pay the entry fee'),
        t('Tu rentres le ventre et tu attends le verdict.', 'You suck in your belly and wait for the verdict.'),
        [scrap(-60), chance(50,
          [relic({ rarity: 'rare' })], t("Premier prix. Le jury parle de « vécu » et de « vérité ». Tu n'as pas osé dire que c'était de la vraie boue.", 'First prize. The jury speaks of "character" and "truth". You did not dare tell them it was real mud.'),
          [scrap(25), potion], t("Mention honorable, soit un ruban et un flacon de quelque chose. Le gagnant est un camion de pompiers.", 'Honorable mention: a ribbon and a bottle of something. The winner is a fire engine.'))], canPay(60)),
      option(t('Copier le favori', 'Copy the favorite'),
        t("Tu passes la nuit à quatre pattes sous sa table. Au matin, tu connais chaque trait de son ombrage, et une crampe rare.", 'You spend the night crawling under its table. By morning you know every stroke of its shading, and a rare kind of cramp.'),
        [hurt(10), deck('upgrade', 2)], atLeastHp(10)),
      option(t('Vider le buffet', 'Raid the buffet'),
        t("Personne ne touche au buffet dans un concours de maquettes, de peur des miettes. Tu n'as pas ces scrupules.", 'Nobody touches the buffet at a model contest, for fear of crumbs. You have no such scruples.'),
        [heal(25)]),
    ],
    art: 'elegant miniature tanks on white tablecloth pedestals at a hobby contest, giant magnifying glasses hovering above, one muddy scruffy tank among them',
  },
  {
    id: 'ev-vitre-fendue', acts: [3], title: t('Vitre fendue', 'The Cracked Pane'),
    text: t(
      "Une fissure court du sol au plafond de la vitrine. On pourrait s'y glisser, à condition de laisser quelque chose de l'autre côté. Un courant d'air passe, et il sent la liberté et le nettoyant pour vitres.",
      "A crack runs from the floor of the cabinet to its ceiling. You could squeeze through, if you were willing to leave something behind. A draft comes in, smelling of freedom and window cleaner.",
    ),
    options: [
      option(t('Passer par la fente', 'Squeeze through'),
        t("Tu frottes, tu forces, tu passes. De l'autre côté, tu es plus étroit, plus rapide, et il manque des choses qui ne manquent pas.", 'You scrape, you push, you are through. On the other side you are narrower, faster, and short of a few things you do not miss.'),
        [hurt(15), deck('remove', 2)], atLeastHp(15)),
      option(t('Ramasser les éclats', 'Gather the shards'),
        t("Ça coupe, ça brille, ça se vend. Tu en retrouveras dans tes chenilles jusqu'à la fin de tes jours.", 'They cut, they sparkle, they sell. You will be finding them in your tracks for the rest of your days.'),
        [scrap(130), malus('eclat'), malus('eclat')]),
      option(t('Reboucher à la résine', 'Fill it with resin'),
        t("Un travail invisible, donc jamais remercié. Il te reste un fond de résine, tu l'utilises sur toi.", 'Invisible work, and so never thanked. There is a little resin left over, and you use it on yourself.'),
        [heal(28)]),
    ],
    art: 'a long glowing crack running up a glass display cabinet wall, small tank facing the narrow gap, dust and cool light streaming in from outside',
  },
  {
    id: 'ev-gants-blancs', acts: [3], title: t('Les gants blancs', 'White Gloves'),
    text: t(
      "Une main gantée de blanc descend du ciel et te soulève avec une délicatesse insupportable. On te tourne, on te compare à une photo de toi plus jeune. Quelqu'un soupire. « On va devoir le restaurer. »",
      'A white-gloved hand descends from the sky and lifts you with unbearable gentleness. You are turned over and compared with a picture of your younger self. Someone sighs. "This one will need restoring."',
    ),
    options: [
      option(t('Se laisser restaurer', 'Submit to restoration'),
        t("Coton, solvant, retouches au poil unique. Tu ressors comme neuf. Un de tes souvenirs, jugé « non d'origine », est parti à la corbeille.", 'Cotton, solvent, touch-ups with a one-hair brush. You come out as good as new. One of your keepsakes, deemed "not original", went into the bin.'),
        [{ op: 'loseRelic' }, heal(100)], { k: 'hasRelics', gte: 1 }),
      option(t("Exiger l'état d'origine", 'Insist on factory state'),
        t("On retire tout ce qui dépasse, en s'excusant. Tu te sens mieux dessiné.", 'Everything that sticks out is removed, with apologies. You feel better drawn.'),
        [maxHp(-4), deck('remove')]),
      option(t('Se débattre', 'Put up a fight'),
        t("Tu tombes de haut, sur le tiroir des pièces détachées. Personne n'osera avouer l'incident, ni compter ce qui manque.", 'You fall a long way, into the spare parts drawer. Nobody will dare report the incident, or count what is missing.'),
        [hurt(13), scrap(95)], atLeastHp(13)),
      option(t('Prendre la pose', 'Strike a pose'),
        t("On te photographie sous ton meilleur profil, puis on t'oublie sur une étagère bien chauffée.", 'They photograph your best side, then forget you on a nicely heated shelf.'),
        [heal(15)]),
    ],
    art: 'a giant white-gloved hand delicately lifting a worn model tank by its turret inside a glass cabinet, cotton swabs and fine brushes waiting below',
  },
  {
    id: 'ev-etiquette', acts: [3], title: t('Étiquette de prix', 'The Price Tag'),
    text: t(
      "Au réveil, une étiquette pend à ton canon. C'est un prix. Il est vexant. Autour de toi, les autres modèles font semblant de ne pas avoir lu.",
      "You wake up with a tag hanging from your barrel. It is a price. It is insulting. Around you, the other models pretend they have not read it.",
    ),
    options: [
      option(t('Ajouter un zéro', 'Add a zero'),
        t("On te réserve dans l'heure, on verse des arrhes, et tu t'éclipses avec. L'encre, elle, a traversé la peinture.", 'Within the hour you are reserved, a deposit is paid, and you slip away with it. The ink, however, has soaked through your paint.'),
        [scrap(120), malus('rouille')]),
      option(t("L'arracher avec les dents", 'Tear it off'),
        t("La ficelle tenait mieux que ta peinture. Il faut tout reprendre, et finalement c'est plus réussi qu'avant.", 'The string held better than your paint did. It all needs redoing, and in the end it looks better than before.'),
        [hurt(9), deck('upgrade', 2, true)], atLeastHp(9)),
      option(t('Assumer', 'Own it'),
        t("Tu portes ton prix comme une médaille. Au bout d'une heure, les autres se tiennent plus droit, et toi aussi.", 'You wear your price like a medal. An hour later the others are standing straighter, and so are you.'),
        [maxHp(5)]),
    ],
    art: 'a small blank paper price tag tied with string to the gun barrel of an embarrassed model tank on a glass shelf, other models looking away',
  },
  {
    id: 'ev-double', acts: [3], title: t('Ton double', 'Your Double'),
    text: t(
      "Sur l'étagère d'en face, il y a toi. Même modèle, même année, mieux monté. Il te regarde avec un peu de pitié et beaucoup de vernis. « On m'avait dit que tu avais mal vieilli. »",
      'On the opposite shelf, there is you. Same model, same year, better built. He looks at you with a little pity and a lot of varnish. "I heard you had not aged well."',
    ),
    options: [
      option(t('Apprendre de lui', 'Learn from him'),
        t("Il t'explique son meilleur tour deux fois, très lentement. Tu le connais maintenant en double, ce qui tombe bien.", 'He explains his best trick twice, very slowly. You now know it in duplicate, which is rather the point.'),
        [deck('duplicate')]),
      option(t('Échanger vos pièces', 'Swap parts'),
        t("Vous démontez, vous comptez, vous remontez. À la fin, plus personne ne sait qui est l'original, et ça le contrarie énormément.", 'You take apart, count and reassemble. By the end nobody knows who the original is, which upsets him tremendously.'),
        [deck('transform', 3)]),
      option(t('Le défier', 'Challenge him'),
        t("Il connaît tous tes coups, mais il a peur des rayures. Pas toi. Tu repars cabossé, avec ce qu'il avait de plus beau.", 'He knows all your moves, but he is afraid of scratches. You are not. You leave dented, with the finest thing he owned.'),
        [hurt(20), relic({ rarity: 'uncommon' })], atLeastHp(20)),
      option(t('Lui tourner le dos', 'Turn your back'),
        t("Tu fais demi-tour avec toute la dignité que permettent tes chenilles. Derrière toi, un morceau de vernis tombe. Le sien.", 'You turn around with all the dignity your tracks allow. Behind you, a flake of varnish falls off. His.'),
        [heal(10)]),
    ],
    art: 'two identical model tanks facing each other across a mirrored glass shelf, one battered and muddy, the other immaculate and glossy under a spotlight',
  },
  {
    id: 'ev-apres-fermeture', acts: [3], title: t('Après la fermeture', 'After Hours'),
    text: t(
      "Les lumières s'éteignent, la clé tourne dans la serrure. Trois secondes de silence, puis toute la vitrine se met à bouger. Quelqu'un sort un accordéon de deux millimètres. Ce soir, c'est fête.",
      "The lights go out, a key turns in the lock. Three seconds of silence, then the whole cabinet starts to move. Somebody produces a two-millimeter accordion. Tonight, there is a party.",
    ),
    options: [
      option(t('Danser', 'Dance'),
        t("Tu écrases des pieds de plomb, tu tournes, tu ris. Au matin, tu te sens réparé d'une façon qu'aucune notice n'explique.", 'You step on lead feet, you spin, you laugh. By morning you feel mended in a way no manual explains.'),
        [heal(35)]),
      option(t('Jouer ta ferraille aux dés', 'Gamble your scrap'),
        t('Tu poses ta mise. Les dés sont plus grands que toi.', 'You place your bet. The dice are bigger than you are.'),
        [scrap(-70), chance(50,
          [scrap(190)], t("Double six. Il faut quatre figurines pour retourner le dé et t'annoncer la nouvelle. Tu paies une tournée, tu gardes le reste.", 'Double six. It takes four figurines to turn the die over and give you the news. You buy a round and keep the rest.'),
          [potion], t("Double un. Le dé te roule presque dessus. On t'offre un verre pour te consoler, et tu gardes le verre.", 'Snake eyes. The die nearly rolls over you. Someone buys you a drink out of pity, and you keep the bottle.'))], canPay(70)),
      option(t('Faire la tournée du bar', 'Clean out the bar'),
        t("Trois flacons dans la trappe, un quatrième dans le moteur. Le lendemain, il cogne au même rythme que ta tête.", 'Three bottles in the hatch, a fourth in the engine. The next day it knocks in time with your head.'),
        [potion, potion, potion, malus('surchauffe')]),
    ],
    art: 'miniature tanks and figurines partying at night inside a glass display cabinet, fairy lights, dancing shadows, two giant dice, one tiny accordion player',
  },
];

const events: EventDef[] = [...common, ...act1, ...act2, ...act3];
export default events;

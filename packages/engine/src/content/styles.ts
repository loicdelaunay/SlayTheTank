/** Styles de deck : trois par tank. Ils servent à présenter un tank, à étiqueter ses cartes et à orienter un peu le butin. */
import type { L10n, TankId } from '../types.ts';

export interface DeckStyle { id: string; name: L10n; pitch: L10n; cards: readonly string[] }
const style = (tank: TankId, id: string, fr: string, en: string, pitchFr: string, pitchEn: string, cards: string): DeckStyle => ({
  id, name: { fr, en }, pitch: { fr: pitchFr, en: pitchEn }, cards: cards.trim().split(/\s+/).map((c) => `${tank}-${c}`),
});

export const STYLES: Readonly<Record<TankId, readonly DeckStyle[]>> = {
  casemate: [
    style('casemate', 'tir-unique', 'Tir unique', 'One Big Shot', 'Empile la Visée, double-la, puis mets tout dans un seul obus.', 'Stack Aim, double it, then put everything into a single shell.',
      'special-1 obus-long tir-appuye retenir-son-souffle munition-choisie obus-lourd recul premier-tir telemetre ligne-de-mire regler-la-hausse poste-d-affut grosse-piece tube-en-laiton longue-patience un-seul-obus'),
    style('casemate', 'brochette', 'Brochette', 'Skewer', 'Traverse tous les ennemis alignés, et gagne à chaque trou.', 'Run through every enemy in line, and profit from each hole.',
      'enfilade balayer ecrouteuse plein-fouet embrocher compter-les-trous aligner-les-figurines onde-de-choc tout-le-convoi'),
    style('casemate', 'mines', 'Champ de mines', 'Minefield', 'Pose des mines, double-les, puis fais tout sauter en chaîne.', 'Lay mines, double them, then set the whole chain off.',
      'poser-une-mine repli-mine tir-piege guet-apens tapis-de-mines detonateur poudre-tassee champ-de-mines reaction-en-chaine moteur-coupe'),
  ],
  billard: [
    style('billard', 'carambolage', 'Carambolage', 'Carom', 'Tire pour rater : tes obus frappent plus fort à chaque rebond.', 'Shoot to miss: your shells hit harder on every bounce.',
      'special-1 effet-retro angle-ouvert rebond-amorti gratter ricochet-d-ecole coup-de-procede bande-de-velours trois-bandes bille-en-tete craie-grasse marquer-le-point coup-du-siecle table-truquee etincelles bille-fetiche'),
    style('billard', 'mitraille', 'Mitraille', 'Hail of Lead', 'Des rafales de petits obus, de plus en plus longues à chaque tour.', 'Bursts of small shells that grow longer every turn.',
      'special-2 poignee-de-billes eparpiller feu-continu cadence-folle chargeur-jumele toile-emeri grele-de-plombs moteur-rotatif'),
    style('billard', 'enchainement', 'Enchaînement', 'Combo', 'Joue plein de petites cartes : l’Élan monte, puis tout part d’un coup.', 'Play lots of small cards: Momentum builds, then it all goes at once.',
      'pichenette prendre-de-l-elan repolir rustine slalom recharger-en-roulant pied-au-plancher passe-passe enfiler-les-perles serie-en-cours remettre-en-triangle'),
  ],
  rempart: [
    style('rempart', 'forteresse', 'Forteresse', 'Fortress', 'Épaissis ta tôle sans fin : plus elle est épaisse, plus tu frappes fort.', 'Thicken your armor without end: the thicker it gets, the harder you hit.',
      'special-1 special-2 bord-de-tole cale-en-carton mastic-epoxy coup-d-oeil coup-de-masse pointe-de-proue stratifie-maison vitrine double-coque arracher-sa-plaque'),
    style('rempart', 'miroir', 'Miroir', 'Mirror', 'Laisse-les tirer : chaque obus qui ricoche leur revient dessus.', 'Let them shoot: every shell that ricochets comes back at them.',
      'jupes-laterales riposte crever-optique tole-a-renvoi barbeles briques-de-pate chrome-miroir tir-amorti'),
    style('rempart', 'belier', 'Bélier', 'Battering Ram', 'Garde ton Renfort, double-le, puis lâche tout en un seul choc.', 'Keep your Plating, double it, then release it all in one blow.',
      'pare-chocs contrepoids double-epaisseur point-de-soudure colle-lente empiler plaque-sur-grappe paravent bordee avalanche-de-tole coup-de-belier'),
  ],
  demonteur: [
    style('demonteur', 'casse', 'Casse', 'Scrapyard', 'Mets l’ennemi à nu : ses plaques deviennent tes Pièces et tes dégâts.', 'Strip the enemy bare: its plates become your Parts and your damage.',
      'special-1 obus-devisseur pied-de-biche boulon-de-fronde obus-ramasseur aimant-de-recup scie-a-ruban trophee-demonte canon-a-boulons reflexe-d-atelier desossage-integral grappe-vide'),
    style('demonteur', 'brasier', 'Brasier', 'Inferno', 'Allume un feu, double-le, propage-le, et empêche-le de s’éteindre.', 'Start a fire, double it, spread it, and never let it die out.',
      'fer-trop-chaud bain-de-decapant tourelle-chalumeau allumette-longue souffler-braises demontage-a-chaud etincelle-contagieuse tout-flambe'),
    style('demonteur', 'tourelles', 'Atelier de tourelles', 'Turret Workshop', 'Pose des tourelles qui tirent seules, de plus en plus fort à chaque tour.', 'Deploy turrets that fire on their own, harder every turn.',
      'tourelle-de-poche mortier-de-fortune etabli-roulant banc-de-reglage feu-a-volonte batterie-sur-ressorts surmultiplier tapis-roulant'),
  ],
};
const OF = new Map(Object.values(STYLES).flatMap((all) => all.flatMap((s) => s.cards.map((c) => [c, s] as const))));
/** Style auquel une carte appartient, ou undefined si elle va dans tous les decks. */
export const styleOf = (card: string): DeckStyle | undefined => OF.get(card);

/** Style vers lequel penche un deck : celui qui a le plus de cartes gagnées, à partir de deux. À égalité, aucun. */
export function leaningOf(deck: readonly { id: string }[]): DeckStyle | undefined {
  const count = new Map<DeckStyle, number>();
  for (const { id } of deck) { const s = OF.get(id); if (s && !id.includes('-special-')) count.set(s, (count.get(s) ?? 0) + 1); }
  const [first, second] = [...count].sort((a, b) => b[1] - a[1]);
  return first && first[1] >= 2 && first[1] > (second?.[1] ?? 0) ? first[0] : undefined;
}

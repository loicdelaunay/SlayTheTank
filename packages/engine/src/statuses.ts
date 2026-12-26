/** Altérations : noms, nature et textes d'infobulle. Les effets chiffrés vivent dans le moteur (SPEC § 3). */
import type { L10n, Lang, StatusId } from './types.ts';

export interface StatusDef {
  id: StatusId;
  name: L10n;
  /** `debuff` : altération négative, annulée par Vernis et retirée par `cleanse`. */
  kind: 'buff' | 'debuff';
  /** Vrai si X est une durée : -1 à la fin du tour du porteur. */
  decays: boolean;
  /** Règle générale, avec X pour la valeur. */
  rule: L10n;
  /** Règle avec la valeur en cours. Formulation neutre : vaut pour un joueur comme pour un ennemi. */
  text: Record<Lang, (n: number) => string>;
}

const N = '\u00A0';
const left = (n: number): string => (n === 1 ? 'Dernier tour.' : `Encore ${n} tours.`);
const leftEn = (n: number): string => (n === 1 ? 'Last turn.' : `${n} turns left.`);

/** Altération à durée : la même règle, suivie du nombre de tours restants. */
function timed(id: StatusId, kind: StatusDef['kind'], name: L10n, rule: L10n): StatusDef {
  return {
    id, kind, name, decays: true,
    rule: { fr: `${rule.fr} Dure X tours.`, en: `${rule.en} Lasts X turns.` },
    text: { fr: (n) => `${rule.fr} ${left(n)}`, en: (n) => `${rule.en} ${leftEn(n)}` },
  };
}
/** Altération à valeur : la règle s'écrit avec un nombre, ou X dans la définition générale. */
function valued(id: StatusId, kind: StatusDef['kind'], name: L10n, fr: (x: number | 'X') => string, en: (x: number | 'X') => string): StatusDef {
  return { id, kind, name, decays: false, rule: { fr: fr('X'), en: en('X') }, text: { fr, en } };
}

export const STATUSES: Record<StatusId, StatusDef> = {
  puissance: valued('puissance', 'buff', { fr: 'Puissance', en: 'Power' },
    (x) => `+${x} dégâts par obus.`, (x) => `+${x} damage per shell.`),
  calibrage: valued('calibrage', 'buff', { fr: 'Calibrage', en: 'Calibration' },
    (x) => `+${x} PEN par obus.`, (x) => `+${x} PEN per shell.`),
  visee: valued('visee', 'buff', { fr: 'Visée', en: 'Aim' },
    (x) => `+${x} PEN sur le prochain obus tiré, puis tout est consommé.`, (x) => `+${x} PEN on the next shell fired, then all of it is spent.`),
  reactif: valued('reactif', 'buff', { fr: 'Blindage réactif', en: 'Reactive Armor' },
    (x) => `Quand un obus perce ce tank, le tireur perd ${x} PV.`, (x) => `When a shell pierces this tank, the shooter loses ${x} HP.`),
  fumigene: timed('fumigene', 'buff', { fr: 'Fumigène', en: 'Smoke' }, {
    fr: `Les obus tirés sur ce tank ont −20${N}% de chance de percer.`, en: 'Shells fired at this tank have −20% chance to pierce.',
  }),
  reparation: valued('reparation', 'buff', { fr: 'Réparation', en: 'Repair Crew' },
    (x) => `Rend ${x} PV à la fin du tour, puis diminue de 1.`, (x) => `Restores ${x} HP at the end of the turn, then drops by 1.`),
  vernis: valued('vernis', 'buff', { fr: 'Vernis', en: 'Varnish' },
    (x) => (x === 1 ? 'Annule la prochaine altération négative.' : `Annule les ${x} prochaines altérations négatives.`),
    (x) => (x === 1 ? 'Negates the next negative status.' : `Negates the next ${x} negative statuses.`)),
  soudure: valued('soudure', 'buff', { fr: 'Soudure', en: 'Welding' },
    (x) => `Donne ${x} Renfort à la fin du tour.`, (x) => `Grants ${x} Plating at the end of the turn.`),
  blocage: timed('blocage', 'buff', { fr: 'Arc-boutement', en: 'Bracing' }, {
    fr: 'Le Renfort ne disparaît pas au début du tour.', en: 'Plating is not lost at the start of the turn.',
  }),
  fissure: timed('fissure', 'debuff', { fr: 'Fissuré', en: 'Cracked' }, {
    fr: `Les obus qui percent ce tank font +50${N}% de dégâts.`, en: 'Shells that pierce this tank deal +50% damage.',
  }),
  enraye: timed('enraye', 'debuff', { fr: 'Enrayé', en: 'Jammed' }, {
    fr: `Les obus de ce tank font −25${N}% de dégâts.`, en: 'This tank’s shells deal −25% damage.',
  }),
  dessoude: timed('dessoude', 'debuff', { fr: 'Dessoudé', en: 'Unsoldered' }, {
    fr: `Ce tank gagne −25${N}% de Renfort.`, en: 'This tank gains −25% Plating.',
  }),
  incendie: valued('incendie', 'debuff', { fr: 'Incendie', en: 'Fire' },
    (x) => `Perd ${x} PV au début du tour, sans passer par le Renfort, puis diminue de 1.`,
    (x) => `Loses ${x} HP at the start of the turn, bypassing Plating, then drops by 1.`),
  dechenille: timed('dechenille', 'debuff', { fr: 'Déchenillé', en: 'Detracked' }, {
    fr: 'Tous les obus frappent ce tank sur le Flanc.', en: 'Every shell hits this tank on the Flank.',
  }),
  aveugle: timed('aveugle', 'debuff', { fr: 'Aveuglé', en: 'Blinded' }, {
    fr: 'Les obus de ce tank ont −2 PEN.', en: 'This tank’s shells have −2 PEN.',
  }),
};

export const STATUS_IDS = Object.keys(STATUSES) as StatusId[];
export const isDebuff = (id: StatusId): boolean => STATUSES[id].kind === 'debuff';
/** Texte d'infobulle d'une altération, avec sa valeur en cours. */
export const describeStatus = (id: StatusId, n: number, lang: Lang): string => STATUSES[id].text[lang](n);

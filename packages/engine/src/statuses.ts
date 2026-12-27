/** Altérations : noms, nature et textes d'infobulle. Les effets chiffrés vivent dans le moteur (SPEC § 3). */
import type { L10n, Lang, StatusId } from './types.ts';

export interface StatusDef {
  id: StatusId;
  name: L10n;
  /** `debuff` : altération négative, annulée par Vernis et retirée par `cleanse`. */
  kind: 'buff' | 'debuff';
  /** Si X est une durée, le moment où elle perd 1 : au début du tour de son camp, après avoir servi, ou à la fin du tour du porteur. */
  decays?: 'start' | 'end';
  /** Règle générale, avec X pour la valeur. */
  rule: L10n;
  /** Règle avec la valeur en cours. Formulation neutre : vaut pour un joueur comme pour un ennemi. */
  text: Record<Lang, (n: number) => string>;
}

const N = '\u00A0';
const left = (n: number): string => (n === 1 ? 'S’arrête à la fin de son tour.' : `Encore ${n} tours.`);
const leftEn = (n: number): string => (n === 1 ? 'Ends when its turn ends.' : `${n} turns left.`);

/** Altération à durée, décomptée à la fin du tour du porteur : la même règle, suivie du nombre de tours restants. */
function timed(id: StatusId, kind: StatusDef['kind'], name: L10n, rule: L10n): StatusDef {
  return {
    id, kind, name, decays: 'end',
    rule: { fr: `${rule.fr} Dure X tours.`, en: `${rule.en} Lasts X turns.` },
    text: { fr: (n) => `${rule.fr} ${left(n)}`, en: (n) => `${rule.en} ${leftEn(n)}` },
  };
}
/** Altération à valeur : la règle s'écrit avec un nombre, ou X dans la définition générale. */
function valued(id: StatusId, kind: StatusDef['kind'], name: L10n, fr: (x: number | 'X') => string, en: (x: number | 'X') => string): StatusDef {
  return { id, kind, name, rule: { fr: fr('X'), en: en('X') }, text: { fr, en } };
}
/** Protection : X compte les fois où elle servira. */
function shield(id: StatusId, name: L10n, fr: (x: number | 'X') => string, en: (x: number | 'X') => string): StatusDef {
  return { ...valued(id, 'buff', name, fr, en), decays: 'start' };
}

export const STATUSES: Record<StatusId, StatusDef> = {
  puissance: valued('puissance', 'buff', { fr: 'Puissance', en: 'Power' },
    (x) => `+${x} dégâts par obus.`, (x) => `+${x} damage per shell.`),
  calibrage: valued('calibrage', 'buff', { fr: 'Calibrage', en: 'Calibration' },
    (x) => `+${x} mm de PEN par obus.`, (x) => `+${x} mm PEN per shell.`),
  visee: valued('visee', 'buff', { fr: 'Visée', en: 'Aim' },
    (x) => `+${x} mm de PEN sur le prochain obus tiré, puis tout est consommé.`, (x) => `+${x} mm PEN on the next shell fired, then all of it is spent.`),
  reactif: valued('reactif', 'buff', { fr: 'Blindage réactif', en: 'Reactive Armor' },
    (x) => `Quand un obus perce ce tank, le tireur perd ${x} PV.`, (x) => `When a shell pierces this tank, the shooter loses ${x} HP.`),
  fumigene: shield('fumigene', { fr: 'Fumigène', en: 'Smoke' },
    (x) => `Les obus tirés sur ce tank ont −40 mm de PEN, pendant ${x === 1 ? 'le prochain tour adverse' : `les ${x} prochains tours adverses`}.`,
    (x) => `Shells fired at this tank have −40 mm PEN, for the next ${x === 1 ? 'opposing turn' : `${x} opposing turns`}.`),
  reparation: valued('reparation', 'buff', { fr: 'Réparation', en: 'Repair Crew' },
    (x) => `Rend ${x} PV à la fin du tour, puis diminue de 1.`, (x) => `Restores ${x} HP at the end of the turn, then drops by 1.`),
  vernis: valued('vernis', 'buff', { fr: 'Vernis', en: 'Varnish' },
    (x) => (x === 1 ? 'Annule la prochaine altération négative.' : `Annule les ${x} prochaines altérations négatives.`),
    (x) => (x === 1 ? 'Negates the next negative status.' : `Negates the next ${x} negative statuses.`)),
  soudure: valued('soudure', 'buff', { fr: 'Soudure', en: 'Welding' },
    (x) => `Donne ${x} Renfort à la fin du tour.`, (x) => `Grants ${x} Plating at the end of the turn.`),
  blocage: shield('blocage', { fr: 'Arc-boutement', en: 'Bracing' },
    (x) => `Le Renfort ne disparaît pas au début ${x === 1 ? 'du prochain tour' : `des ${x} prochains tours`}.`,
    (x) => `Plating is not lost at the start of the next ${x === 1 ? 'turn' : `${x} turns`}.`),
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
    fr: 'Les obus de ce tank ont −40 mm de PEN.', en: 'This tank’s shells have −40 mm PEN.',
  }),
  cadence: valued('cadence', 'buff', { fr: 'Cadence', en: 'Fire Rate' },
    (x) => `Tes rafales de petit calibre tirent ${x} obus de plus, jusqu’à la fin du combat.`, (x) => `Your small-caliber bursts fire ${x} more ${x === 1 ? 'shell' : 'shells'}, for the rest of combat.`),
  elan: valued('elan', 'buff', { fr: 'Élan', en: 'Momentum' },
    (x) => `+${x} dégâts par obus. Disparaît à la fin du tour.`, (x) => `+${x} damage per shell. Lost at the end of the turn.`),
  breche: valued('breche', 'debuff', { fr: 'Brèche', en: 'Breach' },
    (x) => (x === 'X' ? `Chaque obus qui perce en laisse une. Chacune ajoute 10${N}% aux dégâts des obus des joueurs, jusqu’à la fin du combat.` : `Les obus des joueurs lui font +${x * 10}${N}% de dégâts, jusqu’à la fin du combat.`),
    (x) => (x === 'X' ? 'Every shell that pierces leaves one. Each adds 10% to the damage of players’ shells, for the rest of combat.' : `Players’ shells deal +${x * 10}% damage to it, for the rest of combat.`)),
  mine: valued('mine', 'debuff', { fr: 'Mine', en: 'Mine' },
    (x) => (x === 'X' ? `Toutes les Mines explosent quand l’ennemi agit${N}: 10 dégâts directs chacune.` : `${x === 1 ? 'Une Mine explose' : `${x} Mines explosent`} quand il agit${N}: 10 dégâts directs ${x === 1 ? '' : 'chacune'}.`.replace(' .', '.')),
    (x) => (x === 'X' ? 'All Mines go off when the enemy acts: 10 direct damage each.' : `${x === 1 ? 'A Mine goes off' : `${x} Mines go off`} when it acts: 10 direct damage${x === 1 ? '' : ' each'}.`)),
};

export const STATUS_IDS = Object.keys(STATUSES) as StatusId[];
/** Marques laissées sur la cible : ni Vernis ni nettoyage n'y peuvent rien. */
export const isMark = (id: StatusId): boolean => id === 'breche' || id === 'mine';
export const isDebuff = (id: StatusId): boolean => STATUSES[id].kind === 'debuff';
/** Texte d'infobulle d'une altération, avec sa valeur en cours. */
export const describeStatus = (id: StatusId, n: number, lang: Lang): string => STATUSES[id].text[lang](n);

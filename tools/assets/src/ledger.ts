import { existsSync, readFileSync } from 'node:fs';
import { UserError } from './errors.ts';
import { writeJson } from './files.ts';
import { isRecord, num } from './json.ts';

/** Plafond décidé par le client. ASSETS_BUDGET_USD peut l'abaisser, jamais le relever. */
export const HARD_CAP_USD = 100;

/** Tarifs Vertex AI relevés le 26/12/2026, en dollars par million de jetons. */
const RATES = { batch: { in: 0.75, text: 3.75, image: 15 }, online: { in: 1.5, text: 7.5, image: 30 } };
const IMAGE_1K = 1120, IMAGE_2K = 1680, IMAGE_IN = 1120, THINKING = 1070;
/**
 * Jetons de réflexion réservés par image. Rien ne borne cette réflexion chez Google, et elle varie d'une image à
 * l'autre (542 à 1072 dans ses exemples) : on bloque près de quatre fois le cas courant, rendu dès l'arrivée du coût réel.
 */
const THINKING_HELD = 4096;
export const MUSIC_USD = 0.08;
export const UPSCALE_USD = (IMAGE_2K * RATES.online.image + IMAGE_IN * RATES.online.in) / 1e6;

export type Tier = keyof typeof RATES;
/** `likely` : coût annoncé dans le devis. `held` : montant bloqué dans le registre jusqu'au coût réel. */
export interface Price { likely: number; held: number }
export function imagePrice(tier: Tier, promptChars: number, refs: number): Price {
  const cost = (thinking: number): number => (IMAGE_1K * RATES[tier].image + thinking * RATES[tier].text + (promptChars / 4 + refs * IMAGE_IN) * RATES[tier].in) / 1e6;
  return { likely: cost(THINKING), held: cost(THINKING_HELD) };
}
export const fixedPrice = (usd: number): Price => ({ likely: usd, held: usd });
export const sumPrices = (all: Price[]): Price => ({ likely: all.reduce((s, p) => s + p.likely, 0), held: all.reduce((s, p) => s + p.held, 0) });

/** Coût réel d'après `usageMetadata`, ou undefined si la réponse n'en contient pas. */
export function usageCost(tier: Tier, usage: unknown): number | undefined {
  const input = num(usage, 'promptTokenCount'), out = num(usage, 'candidatesTokenCount') ?? 0, thoughts = num(usage, 'thoughtsTokenCount') ?? 0;
  return input === undefined ? undefined : (input * RATES[tier].in + out * RATES[tier].image + thoughts * RATES[tier].text) / 1e6;
}

export type Kind = 'batch' | 'online' | 'music' | 'upscale';
/** reserved : budget bloqué, envoi non confirmé. sent : en cours chez Google. done : résultat rangé. void : rien n'a été facturé. */
export type Status = 'reserved' | 'sent' | 'done' | 'void';

/** Un élément demandé : clé de l'élément, numéro de prise, empreinte de la consigne. */
export interface Item { key: string; n: number; hash: string }

export interface Entry {
  id: string; // b001, m002... : préfixe des noms de prises
  kind: Kind;
  at: string;
  label: string;
  status: Status;
  /** Dossier dans le seau (lots) et suffixe du nom affiché chez Google. */
  dir?: string;
  job?: string;
  /** Texte compact « clé n empreinte », pour un registre lisible et léger. */
  items: string[];
  reservedUsd: number;
  actualUsd?: number;
  /** Prises refusées ou perdues : « clé n » → raison. */
  failed?: Record<string, string>;
  /** Prises payées dont l'image n'a pas pu être reliée au sujet : ni perdues, ni à redemander. */
  unmatched?: number;
  note?: string;
}

const pack = (i: Item): string => `${i.key} ${i.n} ${i.hash}`;
const unpack = (s: string): Item => { const [key = '', n = '1', hash = ''] = s.split(' '); return { key, n: Number(n), hash }; };
export const itemsOf = (e: Entry): Item[] => e.items.map(unpack);
export const failKey = (i: Pick<Item, 'key' | 'n'>): string => `${i.key} ${i.n}`;
export const takeId = (e: Pick<Entry, 'id'>, i: Pick<Item, 'n'>): string => `${e.id}-${i.n}`;
export const usd = (n: number): string => `${n.toFixed(n !== 0 && Math.abs(n) < 0.1 ? 3 : 2).replace('.', ',')} $`;
/** Arrondi au-dessus, sans se laisser tromper par le bruit des nombres flottants. */
const cents = (n: number): number => Math.ceil(n * 1e5 - 1e-6) / 1e5;

const LETTER: Record<Kind, string> = { batch: 'b', online: 'i', music: 'm', upscale: 'u' };

/** Registre de dépenses versionné : la seule source de vérité sur ce qui a été demandé et payé. */
export class Ledger {
  readonly path: string;
  readonly cap: number;
  readonly entries: Entry[];

  private constructor(path: string, cap: number, entries: Entry[]) { this.path = path; this.cap = cap; this.entries = entries; }

  static open(path: string, budget: string | undefined): Ledger {
    let cap = HARD_CAP_USD;
    if (budget?.trim()) {
      const n = Number(budget.replace(',', '.'));
      if (!(n >= 0)) throw new UserError('ASSETS_BUDGET_USD doit être un nombre positif.');
      cap = Math.min(HARD_CAP_USD, n);
    }
    // Un registre absent ou illisible bloque tout : repartir de zéro ferait oublier des dépenses.
    if (!existsSync(path)) throw new UserError(`Registre de dépenses absent : ${path}. Il est versionné : remettez-le avec « git checkout -- tools/assets/ledger.json » avant de continuer.`);
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch { raw = null; }
    if (!isRecord(raw) || !Array.isArray(raw.entries)) throw new UserError(`Registre de dépenses illisible : ${path}. Restaurez-le depuis git avant de continuer.`);
    return new Ledger(path, cap, raw.entries as Entry[]);
  }
  save(): void { writeJson(this.path, { note: 'Écrit par tools/assets. Dépenses Google en dollars. Ne pas modifier à la main.', capUsd: HARD_CAP_USD, committedUsd: cents(this.committed()), entries: this.entries }); }

  /** Dépensé + réservé. */
  committed(): number { return this.entries.reduce((s, e) => s + (e.status === 'void' ? 0 : (e.actualUsd ?? e.reservedUsd)), 0); }
  remaining(): number { return this.cap - this.committed(); }

  assertAffordable(price: Price): void {
    const hold = cents(price.held);
    if (this.committed() + hold > this.cap + 1e-9) {
      throw new UserError(`Plafond atteint : ${usd(this.committed())} déjà engagés sur ${usd(this.cap)}, il faudrait en réserver ${usd(hold)} de plus. Rien n’a été envoyé.`);
    }
  }
  /** Bloque le budget AVANT l'envoi et l'écrit sur disque : une coupure ne peut pas faire oublier une dépense. */
  reserve(o: { kind: Kind; label: string; items: Item[]; price: Price; dir?: string }): Entry {
    this.assertAffordable(o.price);
    const last = this.entries.reduce((m, e) => Math.max(m, Number(e.id.slice(1)) || 0), 0);
    const entry: Entry = {
      id: `${LETTER[o.kind]}${String(last + 1).padStart(3, '0')}`, kind: o.kind, at: new Date().toISOString(), label: o.label, status: 'reserved',
      ...(o.dir && { dir: o.dir }), items: o.items.map(pack), reservedUsd: cents(o.price.held),
    };
    this.entries.push(entry);
    this.save();
    return entry;
  }
  settle(entry: Entry, patch: Partial<Pick<Entry, 'status' | 'job' | 'actualUsd' | 'failed' | 'unmatched' | 'note'>>): void {
    Object.assign(entry, patch, patch.actualUsd !== undefined && { actualUsd: cents(patch.actualUsd) });
    if (entry.failed && !Object.keys(entry.failed).length) delete entry.failed;
    if (!entry.unmatched) delete entry.unmatched;
    this.save();
  }

  /** Prises valables (obtenues ou en cours) d'un élément pour cette consigne exacte. */
  takes(key: string, hash: string): { entry: Entry; item: Item }[] {
    return this.entries.filter((e) => e.status !== 'void').flatMap((entry) => itemsOf(entry)
      .filter((i) => i.key === key && i.hash === hash && !entry.failed?.[failKey(i)]).map((item) => ({ entry, item })));
  }
  /** Prises à demander pour arriver à `wanted` au total. Les numéros déjà utilisés ne resservent pas. */
  missing(key: string, hash: string, wanted: number): Item[] {
    const used = this.entries.filter((e) => e.status !== 'void').flatMap(itemsOf).filter((i) => i.key === key && i.hash === hash);
    const need = Math.max(0, wanted - this.takes(key, hash).length), from = used.reduce((m, i) => Math.max(m, i.n), 0);
    return Array.from({ length: need }, (_, i) => ({ key, hash, n: from + 1 + i }));
  }
}

/**
 * Protocole partagé serveur ↔ web. Types uniquement (importé avec `import type` côté web),
 * plus quelques constantes sans dépendance.
 */
import type { Action, GameEvent, RunStats, RunView, TankId } from '@angle-mort/engine';

export type Lang = 'fr' | 'en';

// ─── HTTP (/api). Session par cookie httpOnly `am_session`. Corps et réponses JSON. ───────────────
// Erreurs : statut 4xx/5xx + ApiError. Toute requête qui modifie exige l'en-tête `x-am: 1` (anti-CSRF).
export type ErrorCode =
  | 'bad-request' | 'unauthorized' | 'forbidden' | 'not-found' | 'rate-limited' | 'server-error'
  | 'email-taken' | 'name-taken' | 'bad-name' | 'weak-password' | 'bad-credentials' | 'email-unverified' | 'bad-token' | 'no-mail'
  | 'lobby-full' | 'lobby-started' | 'already-in-lobby' | 'not-host' | 'not-ready' | 'difficulty-locked' | 'run-active';
export interface ApiError { error: ErrorCode; message?: string }

export interface Me {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
  lang: Lang;
  /** Plus haut niveau de difficulté ouvert par tank (0 à 10). */
  unlocked: Record<TankId, number>;
  /** Plus haut niveau de difficulté gagné par tank, -1 si aucun. Le dernier (10) n'en ouvre pas d'autre : seul ce champ dit qu'il est gagné. */
  best: Record<TankId, number>;
  /** Expérience totale par tank ; niveaux et déblocages : engine/progression.ts. */
  xp: Record<TankId, number>;
  /** Salon ou partie en cours, à rejoindre au retour. */
  lobby: string | null;
}
/*
 Liens des e-mails : <site>/verify#token=<jeton> et <site>/reset#token=<jeton> (avant : ?token=, encore dans d'anciens messages).
 POST /api/auth/register   { email, password, name, lang, acceptTerms: true }  → { me }          (envoie l'e-mail de confirmation)
 POST /api/auth/login      { email, password }                                 → { me }
 POST /api/auth/logout                                                          → { ok: true }
 POST /api/auth/verify     { token }                                            → { me }          (401 `unauthorized` si ce navigateur
                            n'est pas connecté au compte du lien : se connecter puis renvoyer le même jeton, qui reste valable)
 POST /api/auth/resend                                                          → { ok: true }
 POST /api/auth/forgot     { email }                                            → { ok: true }    (réponse identique si inconnu)
 POST /api/auth/reset      { token, password }                                  → { me }          (ferme les autres sessions)
 GET  /api/me                                                                   → { me: Me | null }
 PATCH /api/me             { name?, lang?, password?: { current, next } }       → { me }
 GET  /api/me/export                                                            → toutes les données du compte (RGPD)
 DELETE /api/me            { password }                                         → { ok: true }
 GET  /api/me/history?before=<id>                                               → { runs: HistoryRun[] }
 GET  /api/me/collection                                                        → Collection
 GET  /api/lobbies                                                              → { lobbies: PublicLobby[] }
 POST /api/lobbies         { visibility, difficulty, maxPlayers, tank }         → { code }
 POST /api/lobbies/:code/join { tank? }                                         → { code }
 GET  /api/health                                                               → { ok, version, players }
*/
export interface HistoryRun {
  id: string;
  endedAt: string;
  won: boolean;
  abandoned: boolean;
  difficulty: number;
  act: number;
  floor: number;
  durationSec: number;
  tank: TankId;
  players: { name: string; tank: TankId }[];
  deck: { id: string; up: boolean }[];
  relics: string[];
  stats: RunStats;
  killedBy?: string; // id de rencontre
}
/** Expérience gagnée par le joueur avec le tank joué, et ce qu'elle débloque. */
export interface RunProgress { tank: TankId; xpBefore: number; xpAfter: number; levelBefore: number; levelAfter: number; cards: string[]; relics: string[] }
export interface Collection {
  cards: string[]; relics: string[]; enemies: string[]; potions: string[]; // déjà rencontrés
  tanks: Record<TankId, { runs: number; wins: number; best: number }>; // best = meilleure difficulté gagnée, -1 si aucune
}
export type Visibility = 'private' | 'public';
export interface PublicLobby { code: string; host: string; players: { name: string; tank: TankId }[]; maxPlayers: number; difficulty: number }

// ─── WebSocket (/ws, même cookie) ─────────────────────────────────────────────────────────────────
export interface LobbyPlayer {
  id: string; // id public du joueur (celui de PlayerRun.id)
  name: string;
  tank: TankId;
  ready: boolean;
  /** Faux s'il est coupé, ou si la partie l'attend depuis `idleAfterMs` sans un geste de sa part. */
  connected: boolean;
  /** Absent depuis (ms), 0 s'il est là. */
  awayMs: number;
  host: boolean;
}
export interface LobbyState {
  code: string; // 6 caractères sans ambiguïté ; lien : /j/<code>
  visibility: Visibility;
  difficulty: number;
  maxPlayers: number;
  status: 'waiting' | 'playing' | 'ended';
  players: LobbyPlayer[];
}
/** Vote ouvert contre un absent que la partie attend : à `needed` voix, son tour est fini d'office (hors combat, la salle est passée). */
export interface AwayVote { target: string; yes: string[]; needed: number }

/** Signaux prédéfinis, traduits par le client. */
export const SIGNALS = ['hello', 'thanks', 'nice', 'oops', 'wait', 'go', 'help', 'defend', 'focus', 'ricochet-setup', 'crossfire', 'low-hp', 'gg', 'laugh'] as const;
export type SignalId = (typeof SIGNALS)[number];

/**
 * Curseur d'un joueur. Les écrans n'ont ni la même taille ni la même disposition : la position est donnée par rapport à un
 * repère que tous affichent (`stage` le terrain, `e:…`/`p:…` un tank, `n:…` une salle, `o:…` un choix), en millièmes de sa boîte.
 * `card` : carte survolée dans la main.
 */
export interface CursorAt { on: string; x: number; y: number; card?: string }

export type ClientMsg =
  | { m: 'attach'; code: string } // rejoint le flux du salon dont on est membre
  | { m: 'lobby'; op: 'tank'; tank: TankId }
  | { m: 'lobby'; op: 'ready'; on: boolean }
  | { m: 'lobby'; op: 'config'; difficulty?: number; visibility?: Visibility; maxPlayers?: number } // hôte
  | { m: 'lobby'; op: 'kick'; player: string } // hôte, avant le départ
  | { m: 'lobby'; op: 'start' } // hôte ; tous prêts
  | { m: 'lobby'; op: 'leave' } // en partie : abandon
  | { m: 'lobby'; op: 'again' } // après la fin : retour au salon avec les mêmes joueurs
  | { m: 'act'; seq: number; action: Action } // seq : numéro croissant du client
  | { m: 'voteAway'; target: string }
  | { m: 'signal'; id: SignalId; target?: string } // target : unité ou joueur désigné
  | { m: 'hover'; card: string | null; target: string | null } // carte et cible envisagées, montrées aux alliés
  | { m: 'cursor'; at: CursorAt | null } // où pointe la souris, montré aux alliés ; null : hors du jeu
  | { m: 'sync' } // redemande l'état complet
  | { m: 'ping' };

export type ServerMsg =
  | { m: 'lobby'; lobby: LobbyState }
  /** rev croît de 1 à chaque changement d'état. Si le client en rate une, il envoie `sync`. */
  | { m: 'state'; rev: number; view: RunView; events: GameEvent[]; by?: string; full?: boolean }
  | { m: 'ack'; seq: number }
  | { m: 'reject'; seq: number; code: string } // EngineErrorCode ou ErrorCode ; l'état n'a pas changé
  | { m: 'awayVote'; votes: AwayVote[] }
  | { m: 'signal'; from: string; id: SignalId; target?: string }
  | { m: 'hover'; from: string; card: string | null; target: string | null }
  | { m: 'cursor'; from: string; at: CursorAt | null }
  /** unlocked : nouveau palier de difficulté ouvert avec ce tank. progress : absent d'une partie d'avant l'expérience. */
  | { m: 'result'; run: HistoryRun; unlocked?: number; progress?: RunProgress }
  | { m: 'error'; code: ErrorCode }
  | { m: 'replaced' } // compte ouvert dans un autre onglet
  | { m: 'pong' };

/** Codes de fermeture du WebSocket. Rouvrir aussitôt ne sert qu'après une coupure (tout autre code) ou `restart`. */
export const WS_CLOSE = {
  replaced: 4001, // compte ouvert dans un autre onglet : ne pas rouvrir
  unauthorized: 4401, // session tombée ou adresse non confirmée : ne pas rouvrir, relire /api/me
  tooMany: 4429, // trop de connexions ouvertes par ce compte : attendre
  policy: 1008, // débit dépassé ou message interdit : attendre
  restart: 1012, // le serveur redémarre
} as const;

export const LIMITS = { nameMin: 3, nameMax: 20, passwordMin: 10, awayVoteAfterMs: 60_000, idleAfterMs: 180_000, maxPlayers: 4 } as const;

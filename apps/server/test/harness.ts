import { randomBytes } from 'node:crypto';
import type { Action, RunView, TankId } from '@angle-mort/engine';
import { WebSocket } from 'ws';
import { buildApp, type App } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { openDb, openPglite, type Db } from '../src/db/db.ts';
import type { GameEngine } from '../src/game/engine.ts';
import type { Mail } from '../src/mail/templates.ts';
import type { ClientMsg, Me, ServerMsg } from '../src/protocol.ts';
import { fakeEngine } from './fake-engine.ts';

/** Délai d'absence des tests (60 s en vrai). */
export const AWAY_MS = 250;
export const PASSWORD = 'colle et pinces 135';

export interface TestServer {
  app: App;
  db: Db;
  url: string;
  mails: { to: string; lang: string; mail: Mail }[];
  /** Lignes du journal, toutes gravités confondues. */
  logs: string[];
  /** Arrête et relance le serveur sur la même base. */
  restart(over?: Partial<Config>): Promise<void>;
  stop(): Promise<void>;
}

/** PGlite en mémoire, ou un schéma jetable du PostgreSQL désigné par TEST_DATABASE_URL. */
export async function openTestDb(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return openPglite(null);
  const schema = `test_${randomBytes(6).toString('hex')}`;
  const admin = await openDb({ kind: 'postgres', url, pool: 1 }, () => undefined);
  await admin.exec(`CREATE SCHEMA ${schema}`);
  const scoped = new URL(url);
  scoped.searchParams.set('options', `-c search_path=${schema}`);
  const db = await openDb({ kind: 'postgres', url: scoped.href, pool: 5 }, () => undefined);
  return {
    ...db,
    async close() {
      await db.close();
      await admin.exec(`DROP SCHEMA ${schema} CASCADE`);
      await admin.close();
    },
  };
}

/** Vrai serveur (HTTP, WebSocket, base) sur un port libre. */
export async function startServer(over: Partial<Config> = {}, engine: GameEngine = fakeEngine, db?: Db): Promise<TestServer> {
  const base = db ?? (await openTestDb());
  const logs: string[] = [];
  const mails: TestServer['mails'] = [];
  const boot = async (o: Partial<Config>): Promise<void> => {
    const cfg: Config = {
      ...loadConfig({ NODE_ENV: 'test', HOST: '127.0.0.1', PORT: '0', PUBLIC_URL: 'http://localhost:5173', PGLITE_DIR: 'memory', LOG_LEVEL: 'debug' }),
      webDist: null, requireVerifiedEmail: true, scryptLogN: 10, rateScale: 1_000, awayVoteAfterMs: AWAY_MS, saveDelayMs: 10, ...o,
    };
    server.app = await buildApp({
      cfg, db: base, engine,
      mailer: { send: (to, lang, mail) => void mails.push({ to, lang, mail }), close() {} },
      logStream: { write: (line) => void logs.push(line) },
    });
    server.url = `http://127.0.0.1:${await server.app.listen()}`;
  };
  const server: TestServer = {
    app: undefined as unknown as App, db: base, url: '', mails, logs,
    async restart(o = {}) {
      await server.app.close();
      await boot({ ...over, ...o });
    },
    async stop() {
      await server.app.close();
      if (!db) await base.close();
    },
  };
  await boot(over);
  return server;
}

export const tokenIn = (mail: Mail | undefined): string => {
  if (!mail || !('link' in mail)) throw new Error('aucun e-mail avec lien');
  return new URLSearchParams(new URL(mail.link).hash.slice(1)).get('token') ?? '';
};

let nth = 0;

/** Navigateur simulé : un cookie, des requêtes, au plus un WebSocket. */
export class Client {
  readonly server: TestServer;
  cookie = '';
  ws: WebSocket | null = null;
  inbox: ServerMsg[] = [];
  closed: { code: number } | null = null;
  me!: Me;
  #seq = 0;
  #wake = new Set<() => void>();

  constructor(server: TestServer) {
    this.server = server;
  }

  /** Compte prêt à jouer : inscrit et confirmé. */
  static async player(server: TestServer, name = `Joueur ${++nth}`): Promise<Client> {
    const c = new Client(server);
    const email = `joueur${++nth}@example.test`;
    const r = await c.post('/auth/register', { email, password: PASSWORD, name, lang: 'fr', acceptTerms: true });
    if (r.status !== 200) throw new Error(`inscription refusée : ${JSON.stringify(r.body)}`);
    const v = await c.post<{ me: Me }>('/auth/verify', { token: tokenIn(server.mails.findLast((m) => m.to === email)?.mail) });
    c.me = v.body.me;
    return c;
  }

  async request<T = Record<string, unknown>>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: T; headers: Headers }> {
    const res = await fetch(`${this.server.url}/api${path}`, {
      method,
      headers: {
        ...(this.cookie ? { cookie: this.cookie } : {}), ...(method === 'GET' ? {} : { 'x-am': '1' }), ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const c of res.headers.getSetCookie()) if (c.startsWith('am_session=')) this.cookie = c.split(';')[0]!.endsWith('=') ? '' : c.split(';')[0]!;
    return { status: res.status, body: (await res.json()) as T, headers: res.headers };
  }
  get = <T = Record<string, unknown>>(path: string) => this.request<T>('GET', path);
  post = <T = Record<string, unknown>>(path: string, body: unknown = {}) => this.request<T>('POST', path, body);

  async createLobby(o: { visibility?: string; difficulty?: number; maxPlayers?: number; tank?: TankId } = {}): Promise<string> {
    const r = await this.post<{ code: string; error?: string }>('/lobbies', { visibility: 'private', difficulty: 0, maxPlayers: 4, tank: 'casemate', ...o });
    if (!r.body.code) throw new Error(`salon refusé : ${r.body.error}`);
    return r.body.code;
  }

  // ─── WebSocket ──────────────────────────────────────────────────────────────────────────────────
  async connect(origin = 'http://localhost:5173'): Promise<this> {
    this.inbox = [];
    this.closed = null;
    const ws = new WebSocket(`${this.server.url.replace('http', 'ws')}/ws`, { headers: { cookie: this.cookie, origin } });
    this.ws = ws;
    ws.on('message', (d) => {
      if (this.ws !== ws) return;
      this.inbox.push(JSON.parse(d.toString()) as ServerMsg);
      for (const w of this.#wake) w();
    });
    ws.on('close', (code) => {
      if (this.ws !== ws) return;
      this.closed = { code };
      for (const w of this.#wake) w();
    });
    await new Promise<void>((ok, fail) => ws.once('open', ok).once('error', fail));
    return this;
  }
  async attach(code: string): Promise<this> {
    await this.connect();
    this.send({ m: 'attach', code });
    await this.next('lobby');
    return this;
  }
  send(msg: ClientMsg): void {
    this.ws!.send(JSON.stringify(msg));
  }
  async disconnect(): Promise<void> {
    const ws = this.ws!;
    if (ws.readyState === WebSocket.CLOSED) return;
    ws.close();
    await new Promise((ok) => ws.once('close', ok));
  }

  /** Attend (et consomme jusqu'à) un message qui convient. */
  async next<M extends ServerMsg['m']>(m: M, ok: (msg: Extract<ServerMsg, { m: M }>) => boolean = () => true, ms = 8_000): Promise<Extract<ServerMsg, { m: M }>> {
    const isIt = (x: ServerMsg): x is Extract<ServerMsg, { m: M }> => x.m === m;
    return this.until(() => {
      const i = this.inbox.findIndex((x) => isIt(x) && ok(x));
      const found = this.inbox[i];
      if (!found || !isIt(found)) return null;
      this.inbox.splice(0, i + 1);
      return found;
    }, `message ${m}`, ms);
  }
  async until<T>(probe: () => T | null | undefined | false, what: string, ms = 8_000): Promise<T> {
    const deadline = Date.now() + ms;
    for (;;) {
      const v = probe();
      if (v) return v;
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`rien reçu : ${what}. Reçus : ${this.inbox.map((x) => JSON.stringify(x).slice(0, 160)).join('\n') || 'aucun'}`);
      await new Promise<void>((go) => {
        const wake = (): void => { this.#wake.delete(wake); clearTimeout(t); go(); };
        const t = setTimeout(wake, left);
        this.#wake.add(wake);
      });
    }
  }

  /** Joue une action et attend sa réponse : la nouvelle vue, ou le code du refus. */
  async act(action: Action): Promise<{ view: RunView; events: unknown[] } | string> {
    const seq = ++this.#seq;
    let state: Extract<ServerMsg, { m: 'state' }> | undefined;
    this.send({ m: 'act', seq, action });
    return this.until(() => {
      while (this.inbox.length) {
        const msg = this.inbox.shift()!;
        if (msg.m === 'state') state = msg;
        if (msg.m === 'reject' && msg.seq === seq) return msg.code;
        if (msg.m === 'ack' && msg.seq === seq) return { view: state!.view, events: state!.events };
      }
      return null;
    }, `réponse à ${action.t}`);
  }
  async view(): Promise<RunView> {
    this.send({ m: 'sync' });
    return (await this.next('state', (s) => !!s.full)).view;
  }
}

/** Salon à plusieurs, tous attachés, partie lancée par le premier. */
type Team = { 2: [Client, Client]; 4: [Client, Client, Client, Client] };
export async function startCoop<N extends 2 | 4>(server: TestServer, count: N): Promise<{ code: string; players: Team[N] }> {
  const players = await Promise.all(Array.from({ length: count }, () => Client.player(server)));
  const [host, ...guests] = players;
  const code = await host!.createLobby();
  await host!.attach(code);
  for (const g of guests) {
    await g.post(`/lobbies/${code}/join`, { tank: 'billard' });
    await g.attach(code);
    g.send({ m: 'lobby', op: 'ready', on: true });
  }
  await host!.next('lobby', (l) => l.lobby.players.length === count && l.lobby.players.slice(1).every((p) => p.ready));
  host!.send({ m: 'lobby', op: 'start' });
  for (const p of players) await p.next('state');
  return { code, players: players as Team[N] };
}
export const pause = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));

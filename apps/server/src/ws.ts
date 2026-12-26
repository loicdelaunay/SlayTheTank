import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import type { Session } from './auth/sessions.ts';
import type { Config } from './config.ts';
import { AppError, safeError } from './errors.ts';
import { parseMessage } from './game/messages.ts';
import type { Conn } from './game/room.ts';
import type { Rooms } from './game/rooms.ts';
import type { Limiter } from './http/limits.ts';
import { clientIp, ipKey, originAllowed, withoutBase } from './http/network.ts';
import type { Logger } from './log.ts';
import { WS_CLOSE, type ServerMsg } from './protocol.ts';

const MAX_PAYLOAD = 16 * 1024;
const MAX_BACKLOG = 4 * 1024 * 1024;
const MAX_PER_USER = 6;
const MINUTE = 60_000;
/**
 * Ouvertures. Le total par IP est large : une école ou un opérateur mobile partagent une adresse entre beaucoup de joueurs.
 * Au-delà, chacun répond de soi : les sessions valides par compte, les autres par IP, sans gêner les joueurs de la même adresse.
 */
const CONNECTS_PER_IP = { max: 600, windowMs: MINUTE };
const CONNECTS_PER_USER = { max: 60, windowMs: MINUTE };
const REFUSED_PER_IP = { max: 60, windowMs: MINUTE };
const MESSAGES = { perSecond: 30, burst: 90 };
/** Curseur et carte envisagée : budget à part, pour ne jamais priver une action du sien. L'excès se perd sans dommage. */
const PRESENCE = { perSecond: 45, burst: 90 };
const isPresence = (text: string): boolean => text.startsWith('{"m":"cursor"') || text.startsWith('{"m":"hover"');
const SIGNALS_PER_USER = { max: 8, windowMs: 10_000 };

interface Bucket { left: number; at: number }
interface Client extends Conn {
  socket: WebSocket;
  sessionHash: string;
  alive: boolean;
  /** Seaux à jetons, avec l'heure du dernier passage. */
  budget: Bucket;
  presence: Bucket;
  chain: Promise<void>;
}

export interface GatewayDeps {
  cfg: Pick<Config, 'origins' | 'allowLocalOrigins' | 'requireVerifiedEmail' | 'heartbeatMs' | 'basePath' | 'rateScale'>;
  rooms: Rooms;
  limiter: Limiter;
  log: Logger;
  trusted: (address: string) => boolean;
  /** Session portée par le cookie de la requête d'ouverture. */
  sessionOf: (req: IncomingMessage) => Promise<Session | null>;
}

/** Porte d'entrée WebSocket : authentifie, contrôle l'origine, limite, puis confie les messages aux salons. */
export class Gateway {
  readonly #d: GatewayDeps;
  readonly #wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_PAYLOAD,
    clientTracking: false,
    // Un état pèse de 8 ko (seul) à 31 ko (à quatre), 2 à 6 ko compressés : utile sur téléphone, et nginx ne compresse pas les WebSocket.
    // Sans contexte conservé, la mémoire par connexion reste faible.
    perMessageDeflate: { threshold: 1024, zlibDeflateOptions: { level: 1 }, serverNoContextTakeover: true, clientNoContextTakeover: true },
  });
  readonly #clients = new Set<Client>();
  /** Joueurs reliés, chacun compté une fois quel que soit son nombre d'onglets. */
  get online(): number { return new Set([...this.#clients].map((c) => c.userId)).size; }
  #heartbeat: NodeJS.Timeout | undefined;
  #closing = false;

  constructor(deps: GatewayDeps) {
    this.#d = deps;
  }

  listen(server: Server): void {
    server.on('upgrade', (req, socket: Duplex, head: Buffer) => {
      socket.on('error', () => socket.destroy());
      this.#upgrade(req, socket, head).catch((err: unknown) => {
        this.#d.log.error({ err: safeError(err) }, 'ouverture de WebSocket en échec');
        refuse(socket, 500);
      });
    });
    this.#heartbeat = setInterval(() => this.#beat(), this.#d.cfg.heartbeatMs).unref();
  }

  /** Ferme les connexions d'un compte (déconnexion, mot de passe changé, compte supprimé). */
  drop(userId: string, which: (sessionHash: string) => boolean = () => true): void {
    for (const c of this.#clients) if (c.userId === userId && which(c.sessionHash)) c.close(WS_CLOSE.unauthorized, 'session');
  }

  /** Annonce le redémarrage : les clients se reconnectent d'eux-mêmes. */
  async close(): Promise<void> {
    this.#closing = true;
    clearInterval(this.#heartbeat);
    for (const c of this.#clients) c.close(WS_CLOSE.restart, 'restart');
    for (let i = 0; i < 20 && this.#clients.size; i++) await new Promise((ok) => setTimeout(ok, 50));
    for (const c of this.#clients) c.socket.terminate();
    this.#wss.close();
  }

  async #upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    if (this.#closing) return refuse(socket, 503);
    if (withoutBase(req.url ?? '', this.#d.cfg.basePath).split('?')[0] !== '/ws') return refuse(socket, 404);
    if (!originAllowed(req.headers.origin, this.#d.cfg)) return refuse(socket, 403);
    const { limiter } = this.#d;
    const ip = ipKey(clientIp(req, this.#d.trusted));
    if (!limiter.allow(`ws:ip:${ip}`, CONNECTS_PER_IP)) return refuse(socket, 429);
    const session = await this.#d.sessionOf(req);
    if (socket.destroyed || this.#closing) return void socket.destroy();
    const allowed = session ? limiter.allow(`ws:user:${session.user.id}`, CONNECTS_PER_USER) : limiter.allow(`ws:refused:${ip}`, REFUSED_PER_IP);
    if (!allowed) return refuse(socket, 429);
    this.#wss.handleUpgrade(req, socket, head, (ws) => {
      // Un refus HTTP à l'ouverture est invisible en JavaScript : on accepte, on explique, on ferme.
      if (!session) return dismiss(ws, 'unauthorized', WS_CLOSE.unauthorized);
      if (this.#d.cfg.requireVerifiedEmail && !session.user.email_verified_at) return dismiss(ws, 'email-unverified', WS_CLOSE.unauthorized);
      if ([...this.#clients].filter((c) => c.userId === session.user.id).length >= MAX_PER_USER) return dismiss(ws, 'rate-limited', WS_CLOSE.tooMany);
      this.#welcome(ws, session);
    });
  }

  #welcome(socket: WebSocket, session: Session): void {
    const log = this.#d.log;
    const client: Client = {
      socket, userId: session.user.id, sessionHash: session.tokenHash, room: null, lastSeq: -1, alive: true,
      budget: { left: MESSAGES.burst, at: Date.now() }, presence: { left: PRESENCE.burst, at: Date.now() }, chain: Promise.resolve(),
      send(msg: ServerMsg) {
        if (socket.readyState !== WebSocket.OPEN) return;
        // Un client qui ne lit plus ne doit pas remplir la mémoire : il reviendra avec un état complet.
        if (socket.bufferedAmount > MAX_BACKLOG) return socket.terminate();
        socket.send(JSON.stringify(msg));
      },
      close: (code, reason) => socket.close(code, reason),
    };
    this.#clients.add(client);
    socket.on('pong', () => (client.alive = true));
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      this.#clients.delete(client);
      // Après les messages déjà reçus, dont un « attach » peut-être encore en cours.
      client.chain = client.chain.then(() => this.#d.rooms.detach(client));
    });
    socket.on('message', (data, isBinary) => {
      const text = data.toString();
      const quiet = !isBinary && isPresence(text), paid = quiet ? this.#spend(client.presence, PRESENCE) : this.#spend(client.budget, MESSAGES);
      if (!paid && quiet) return;
      if (isBinary || !paid) {
        client.send({ m: 'error', code: isBinary ? 'bad-request' : 'rate-limited' });
        return socket.close(WS_CLOSE.policy, 'policy');
      }
      client.chain = client.chain.then(() => this.#handle(client, text)).catch((err: unknown) => {
        log.error({ err: safeError(err) }, 'message WebSocket en échec');
        client.send({ m: 'error', code: 'server-error' });
      });
    });
  }

  async #handle(client: Client, text: string): Promise<void> {
    client.alive = true;
    const parsed = parseMessage(text);
    if (!parsed.msg) {
      if (parsed.badSeq !== undefined) client.send({ m: 'reject', seq: parsed.badSeq, code: 'bad-request' });
      else client.send({ m: 'error', code: 'bad-request' });
      return;
    }
    const { msg } = parsed;
    if (msg.m === 'ping') return client.send({ m: 'pong' });
    if (msg.m === 'attach' && !this.#clients.has(client)) return; // coupé entre-temps : ne pas évincer la connexion suivante
    if (msg.m === 'signal' && !this.#d.limiter.allow(`signal:${client.userId}`, SIGNALS_PER_USER)) return; // bavardage : on se tait
    try {
      await this.#d.rooms.receive(client, msg);
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      if (msg.m === 'act') client.send({ m: 'reject', seq: msg.seq, code: err.code });
      else client.send({ m: 'error', code: err.code });
    }
  }

  /** Seau à jetons par connexion. */
  #spend(b: Bucket, limit: { perSecond: number; burst: number }): boolean {
    const now = Date.now();
    const scale = this.#d.cfg.rateScale;
    b.left = Math.min(limit.burst * scale, b.left + ((now - b.at) / 1000) * limit.perSecond * scale);
    b.at = now;
    return --b.left >= 0;
  }

  #beat(): void {
    for (const c of this.#clients) {
      if (!c.alive) c.socket.terminate();
      else {
        c.alive = false;
        c.socket.ping();
      }
    }
  }
}

const REASONS: Record<number, string> = { 403: 'Forbidden', 404: 'Not Found', 429: 'Too Many Requests', 500: 'Internal Server Error', 503: 'Service Unavailable' };

function refuse(socket: Duplex, status: number): void {
  if (socket.destroyed) return;
  socket.end(`HTTP/1.1 ${status} ${REASONS[status] ?? 'Error'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

function dismiss(ws: WebSocket, code: 'unauthorized' | 'email-unverified' | 'rate-limited', close: number): void {
  ws.on('error', () => ws.terminate());
  ws.send(JSON.stringify({ m: 'error', code } satisfies ServerMsg));
  ws.close(close, code);
}

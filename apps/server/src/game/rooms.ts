import { randomInt } from 'node:crypto';
import type { TankId } from '@angle-mort/engine';
import { AppError, safeError } from '../errors.ts';
import type { ClientMsg, PublicLobby, Visibility } from '../protocol.ts';
import { Room, type Conn, type RoomDeps } from './room.ts';

/** Sans 0/O, 1/I/L, ni voyelles : lisible à voix haute et incapable de former un mot. */
export const CODE_ALPHABET = '23456789BCDFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 6;
const LISTED = 50;
const UPKEEP_EVERY_MS = 30_000;

const newCode = (): string => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');

/** Tous les salons du serveur. Un compte est membre d'un seul salon à la fois. */
export class Rooms {
  readonly #d: Omit<RoomDeps, 'released' | 'gone'>;
  readonly #rooms = new Map<string, Room>();
  readonly #byUser = new Map<string, Room>();
  /** Salons fermés dont l'effacement en base n'est pas encore confirmé. */
  readonly #closing = new Set<Room>();
  #upkeep: NodeJS.Timeout | undefined;

  constructor(deps: Omit<RoomDeps, 'released' | 'gone'>) {
    this.#d = deps;
  }

  /** Recharge les salons après un démarrage. Les parties elles-mêmes sont lues au retour d'un joueur. */
  async restore(): Promise<number> {
    // Du plus ancien au plus récent : si une panne a laissé un joueur dans deux salons, le dernier fréquenté l'emporte.
    const rows = (await this.#d.store.loadLobbies()).sort((a, b) => a.activeAt.getTime() - b.activeAt.getTime());
    for (const row of rows) {
      const room = new Room(row, this.#deps());
      this.#rooms.set(room.code, room);
      for (const id of room.memberIds) this.#byUser.set(id, room);
    }
    this.#upkeep = setInterval(() => void this.upkeep(), UPKEEP_EVERY_MS).unref();
    return this.#rooms.size;
  }

  // ─── Appels HTTP ────────────────────────────────────────────────────────────────────────────────
  /** Salon ou partie à rejoindre au retour. Une partie terminée n'en est plus une. */
  codeOf(userId: string): string | null {
    const room = this.#byUser.get(userId);
    return room && room.status !== 'ended' ? room.code : null;
  }

  async create(
    user: { id: string; name: string },
    o: { visibility: Visibility; difficulty: number; maxPlayers: number; tank: TankId },
  ): Promise<string> {
    if (o.difficulty > (await this.#d.store.progress(user.id)).unlocked[o.tank]) throw new AppError('difficulty-locked');
    await this.#free(user.id);
    let code = newCode();
    while (this.#rooms.has(code)) code = newCode();
    const now = new Date();
    const room = new Room(
      {
        code, visibility: o.maxPlayers === 1 ? 'private' : o.visibility, difficulty: o.difficulty, maxPlayers: o.maxPlayers, status: 'waiting', hostId: user.id,
        members: [], kicked: [], runId: null, rev: 0, playedMs: 0, createdAt: now, activeAt: now,
      },
      this.#deps(),
    );
    this.#enter(room, user, o.tank);
    this.#rooms.set(code, room);
    // Solo : aucune salle d'attente, la partie démarre avec le salon.
    if (o.maxPlayers === 1) {
      try {
        await room.exec(() => room.start(user.id));
      } catch (err) {
        await room.exec(() => room.discard());
        throw err;
      }
    }
    return code;
  }

  async join(user: { id: string; name: string }, code: string, tank: TankId | undefined): Promise<string> {
    const room = this.#rooms.get(code);
    if (!room) throw new AppError('not-found');
    if (this.#byUser.get(user.id) !== room) {
      // On ne quitte son salon que pour un autre où l'on peut entrer (revérifié à l'entrée : la dernière place peut partir).
      await room.exec(() => room.checkEntry(user.id));
      await this.#free(user.id);
    }
    await room.exec(() => this.#enter(room, user, tank));
    return code;
  }

  listPublic(): PublicLobby[] {
    return [...this.#rooms.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => r.listing())
      .filter((l) => l !== null)
      .slice(0, LISTED);
  }

  async rename(userId: string, name: string): Promise<void> {
    const room = this.#byUser.get(userId);
    await room?.exec(() => room.rename(userId, name));
  }

  /** Compte supprimé : il quitte son salon sans laisser d'historique. */
  async removeUser(userId: string): Promise<void> {
    const room = this.#byUser.get(userId);
    await room?.exec(() => room.leave(userId, false));
  }

  // ─── Messages ───────────────────────────────────────────────────────────────────────────────────
  async receive(conn: Conn, msg: Exclude<ClientMsg, { m: 'ping' }>): Promise<void> {
    const id = conn.userId;
    if (msg.m === 'attach') {
      const target = this.#rooms.get(msg.code);
      if (!target) throw new AppError('not-found');
      if (conn.room && conn.room !== target) this.detach(conn);
      return target.exec(() => target.attach(conn));
    }
    const room = conn.room;
    if (!room) {
      if (msg.m === 'act') return conn.send({ m: 'reject', seq: msg.seq, code: 'not-found' });
      if (msg.m === 'hover' || msg.m === 'cursor' || (msg.m === 'lobby' && msg.op === 'leave')) return; // exclu ou déjà parti
      throw new AppError('not-found');
    }
    // L'exclusion ou le départ peut précéder ce message dans la file : on revérifie au moment d'agir.
    const inRoom = (op: () => void | Promise<void>): Promise<void> =>
      room.exec(() => {
        if (conn.room !== room) throw new AppError('not-found');
        return op();
      });
    switch (msg.m) {
      case 'act': return inRoom(() => room.act(conn, msg.seq, msg.action));
      case 'sync': return inRoom(() => room.sync(id));
      case 'voteAway': return inRoom(() => room.voteAway(id, msg.target));
      case 'signal': return inRoom(() => room.signal(id, msg.id, msg.target));
      case 'hover': return room.hover(id, msg.card, msg.target);
      case 'cursor': return room.cursor(id, msg.at);
      case 'lobby':
        switch (msg.op) {
          case 'tank': return inRoom(() => room.setTank(id, msg.tank));
          case 'ready': return inRoom(() => room.setReady(id, msg.on));
          case 'config': return inRoom(() => room.configure(id, msg));
          case 'kick': return inRoom(() => room.kick(id, msg.player));
          case 'start': return inRoom(() => room.start(id));
          case 'leave': return inRoom(() => room.leave(id));
          case 'again': return inRoom(() => room.again(id));
        }
    }
  }

  detach(conn: Conn): void {
    const room = conn.room;
    if (room) room.exec(() => room.detach(conn)).catch((err: unknown) => this.#d.log.error({ err: safeError(err) }, 'départ d’une connexion en échec'));
  }

  // ─── Entretien ──────────────────────────────────────────────────────────────────────────────────
  async upkeep(now = Date.now()): Promise<void> {
    for (const room of this.#rooms.values()) {
      await room.exec(() => room.upkeep(now)).catch((err: unknown) => this.#d.log.error({ err: safeError(err) }, 'entretien d’un salon en échec'));
    }
    for (const room of this.#closing) await this.#erase(room);
  }

  /** Enregistre tout avant l'arrêt. Renvoie le nombre de salons que la base a refusés. */
  async flush(): Promise<number> {
    clearInterval(this.#upkeep);
    const all = [...this.#rooms.values(), ...this.#closing];
    const saved = await Promise.all(all.map(async (room) => {
      await room.exec(() => undefined); // laisse finir l'opération en cours
      return room.flush();
    }));
    return saved.filter((ok) => !ok).length;
  }

  async #erase(room: Room): Promise<void> {
    if (await room.flush()) this.#closing.delete(room);
  }

  // ─── Rouages ────────────────────────────────────────────────────────────────────────────────────
  #deps(): RoomDeps {
    return {
      ...this.#d,
      released: (userId, room) => {
        if (this.#byUser.get(userId) === room) this.#byUser.delete(userId);
      },
      gone: (room) => {
        this.#rooms.delete(room.code);
        this.#closing.add(room);
        void this.#erase(room);
      },
    };
  }

  /** Inscrit un joueur ; vérification et ajout d'un seul tenant, deux requêtes simultanées ne passent pas. */
  #enter(room: Room, user: { id: string; name: string }, tank: TankId | undefined): void {
    const current = this.#byUser.get(user.id);
    if (current && current !== room) throw new AppError(current.status === 'playing' ? 'run-active' : 'already-in-lobby');
    room.add(user, tank);
    this.#byUser.set(user.id, room);
  }

  /** Libère un joueur du salon qu'il n'occupe plus vraiment. S'il y joue ou y attend avec d'autres, refuse. */
  async #free(userId: string): Promise<void> {
    const room = this.#byUser.get(userId);
    if (!room) return;
    await room.exec(async () => {
      if (!room.memberIds.includes(userId)) return;
      if (!room.canSlipAway(userId)) throw new AppError(room.status === 'playing' ? 'run-active' : 'already-in-lobby');
      await room.leave(userId);
    });
  }
}

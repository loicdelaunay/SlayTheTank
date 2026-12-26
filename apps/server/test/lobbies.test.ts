import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import type { Me, PublicLobby } from '../src/protocol.ts';
import { AWAY_MS, Client, PASSWORD, pause, startServer, type TestServer } from './harness.ts';

let server: TestServer;
beforeAll(async () => void (server = await startServer()));
afterAll(() => server.stop());

const lobbies = async (c: Client): Promise<PublicLobby[]> => (await c.get<{ lobbies: PublicLobby[] }>('/lobbies')).body.lobbies;

describe('salons', () => {
  it('réunit deux joueurs, du lien au départ', async () => {
    const [host, guest] = [await Client.player(server), await Client.player(server)];
    const code = await host.createLobby({ tank: 'rempart' });
    expect(code).toMatch(/^[2-9BCDFGHJKMNPQRSTVWXYZ]{6}$/);
    await host.attach(code);
    expect((await guest.post(`/lobbies/${code.toLowerCase()}/join`, { tank: 'billard' })).body).toEqual({ code });
    await guest.attach(code);
    const { lobby } = await host.next('lobby', (l) => l.lobby.players.length === 2 && l.lobby.players.every((p) => p.connected));
    expect(lobby).toMatchObject({ code, status: 'waiting', visibility: 'private', difficulty: 0, maxPlayers: 4 });
    expect(lobby.players).toMatchObject([
      { id: host.me.id, name: host.me.name, tank: 'rempart', host: true, awayMs: 0 },
      { id: guest.me.id, name: guest.me.name, tank: 'billard', host: false, ready: false },
    ]);

    host.send({ m: 'lobby', op: 'start' });
    expect((await host.next('error')).code).toBe('not-ready');
    guest.send({ m: 'lobby', op: 'start' });
    expect((await guest.next('error')).code).toBe('not-host');
    guest.send({ m: 'lobby', op: 'tank', tank: 'demonteur' });
    guest.send({ m: 'lobby', op: 'ready', on: true });
    await host.next('lobby', (l) => l.lobby.players[1]!.ready && l.lobby.players[1]!.tank === 'demonteur');
    host.send({ m: 'lobby', op: 'start' });
    await guest.next('lobby', (l) => l.lobby.status === 'playing');
    const state = await guest.next('state');
    expect(state.rev).toBe(1);
    expect(state.view.you).toBe(guest.me.id);
    expect(state.view.players.map((p) => [p.id, p.tank])).toEqual([[host.me.id, 'rempart'], [guest.me.id, 'demonteur']]);
    expect((await guest.get<{ me: Me }>('/me')).body.me.lobby).toBe(code);

    const late = await Client.player(server);
    expect((await late.post(`/lobbies/${code}/join`)).body).toEqual({ error: 'lobby-started' });
  });

  it('refuse un salon plein, inconnu, ou un deuxième salon', async () => {
    const [a, b, c] = [await Client.player(server), await Client.player(server), await Client.player(server)];
    const code = await a.createLobby({ maxPlayers: 2 });
    await b.post(`/lobbies/${code}/join`);
    expect((await b.post(`/lobbies/${code}/join`)).body).toEqual({ code }); // déjà dedans : sans effet
    expect((await c.post(`/lobbies/${code}/join`)).body).toEqual({ error: 'lobby-full' });
    expect((await c.post('/lobbies/ZZZZZZ/join')).body).toEqual({ error: 'not-found' });
    expect((await c.post('/lobbies/..%2Fme/join')).body).toEqual({ error: 'not-found' });
    await b.attach(code);
    expect((await b.post('/lobbies', { visibility: 'private', difficulty: 0, maxPlayers: 4, tank: 'casemate' })).body).toEqual({ error: 'already-in-lobby' });
    // Seul dans sa salle d'attente, ou plus devant, on peut changer d'avis.
    const first = await c.createLobby();
    const second = await c.createLobby();
    expect(second).not.toBe(first);
    expect((await a.post(`/lobbies/${second}/join`)).body).toEqual({ code: second });
    expect((await b.next('lobby', (l) => l.lobby.players.length === 1)).lobby.players[0]).toMatchObject({ id: b.me.id, host: true });
  });

  it('ne quitte pas son salon pour un autre où il ne peut pas entrer', async () => {
    const [host, owner, third] = [await Client.player(server), await Client.player(server), await Client.player(server)];
    const other = await owner.createLobby({ maxPlayers: 2 });
    await owner.attach(other);
    await host.post(`/lobbies/${other}/join`);
    owner.send({ m: 'lobby', op: 'kick', player: host.me.id });
    await owner.next('lobby', (l) => l.lobby.players.length === 1);
    const mine = await host.createLobby({ visibility: 'public' });
    await host.attach(mine);

    const refused = async (code: string, error: string) => {
      expect((await host.post(`/lobbies/${code}/join`)).body).toEqual({ error });
      expect((await host.get<{ me: Me }>('/me')).body.me.lobby).toBe(mine);
    };
    await refused(other, 'forbidden');
    const pair = await third.createLobby({ maxPlayers: 2 });
    await (await Client.player(server)).post(`/lobbies/${pair}/join`);
    await refused(pair, 'lobby-full');
    await refused(await (await Client.player(server)).createLobby({ maxPlayers: 1 }), 'lobby-started'); // solo : déjà lancé

    // Le lien déjà envoyé aux amis marche toujours.
    const friend = await Client.player(server);
    expect((await friend.post(`/lobbies/${mine}/join`)).body).toEqual({ code: mine });
  });

  it('n’inscrit un joueur qu’à un seul salon, même avec des requêtes simultanées', async () => {
    const c = await Client.player(server);
    const body = { visibility: 'private', difficulty: 0, maxPlayers: 4, tank: 'casemate' };
    const codes = (await Promise.all(Array.from({ length: 6 }, () => c.post<{ code?: string }>('/lobbies', body)))).map((r) => r.body.code).filter(Boolean);
    const [rows] = await Promise.all([server.db.query<{ code: string }>('SELECT code FROM lobbies WHERE members @> $1::jsonb', [JSON.stringify([{ id: c.me.id }])]), pause(50)]);
    expect(codes.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(1);
    expect(codes).toContain((await c.get<{ me: Me }>('/me')).body.me.lobby);
  });

  it('liste les salons publics ouverts et occupés, et eux seuls', async () => {
    const [host, guest] = [await Client.player(server), await Client.player(server)];
    const code = await host.createLobby({ visibility: 'public', maxPlayers: 2 });
    expect((await lobbies(guest)).some((l) => l.code === code)).toBe(false); // personne de connecté
    await host.attach(code);
    expect((await lobbies(guest)).find((l) => l.code === code)).toEqual({
      code, host: host.me.name, players: [{ name: host.me.name, tank: 'casemate' }], maxPlayers: 2, difficulty: 0,
    });
    host.send({ m: 'lobby', op: 'config', visibility: 'private' });
    await host.next('lobby', (l) => l.lobby.visibility === 'private');
    expect((await lobbies(guest)).some((l) => l.code === code)).toBe(false);
    host.send({ m: 'lobby', op: 'config', visibility: 'public', maxPlayers: 1 });
    await host.next('lobby', (l) => l.lobby.maxPlayers === 1);
    expect((await guest.post(`/lobbies/${code}/join`)).body).toEqual({ error: 'lobby-full' });
  });

  it('réserve les réglages à l’hôte et la difficulté à ce qu’il a ouvert', async () => {
    const [host, guest] = [await Client.player(server), await Client.player(server)];
    expect((await host.post('/lobbies', { visibility: 'private', difficulty: 1, maxPlayers: 4, tank: 'casemate' })).body).toEqual({ error: 'difficulty-locked' });
    await server.db.query('INSERT INTO tank_progress (user_id, tank, unlocked) VALUES ($1, $2, 3)', [host.me.id, 'casemate']);
    const code = await host.createLobby({ difficulty: 3 });
    await host.attach(code);
    await guest.post(`/lobbies/${code}/join`);
    await guest.attach(code);
    host.send({ m: 'lobby', op: 'config', difficulty: 4 });
    expect((await host.next('error')).code).toBe('difficulty-locked');
    guest.send({ m: 'lobby', op: 'config', difficulty: 0 });
    expect((await guest.next('error')).code).toBe('not-host');
    host.send({ m: 'lobby', op: 'tank', tank: 'billard' }); // rien d'ouvert avec ce tank
    expect((await host.next('lobby', (l) => l.lobby.players[0]!.tank === 'billard')).lobby.difficulty).toBe(0);
  });

  it('exclut un joueur, qui ne peut pas revenir', async () => {
    const [host, guest] = [await Client.player(server), await Client.player(server)];
    const code = await host.createLobby();
    await host.attach(code);
    await guest.post(`/lobbies/${code}/join`);
    await guest.attach(code);
    guest.send({ m: 'lobby', op: 'kick', player: host.me.id });
    expect((await guest.next('error')).code).toBe('not-host');
    host.send({ m: 'lobby', op: 'kick', player: guest.me.id });
    expect((await guest.next('error')).code).toBe('forbidden');
    await host.next('lobby', (l) => l.lobby.players.length === 1);
    expect((await guest.post(`/lobbies/${code}/join`)).body).toEqual({ error: 'forbidden' });
    expect((await guest.get<{ me: Me }>('/me')).body.me.lobby).toBeNull();
    guest.send({ m: 'lobby', op: 'ready', on: true });
    expect((await guest.next('error')).code).toBe('not-found');
  });

  it('passe la main quand l’hôte part ou s’absente trop longtemps', async () => {
    const [a, b, c] = [await Client.player(server), await Client.player(server), await Client.player(server)];
    const code = await a.createLobby();
    await a.attach(code);
    for (const x of [b, c]) {
      await x.post(`/lobbies/${code}/join`);
      await x.attach(code);
    }
    a.send({ m: 'lobby', op: 'leave' });
    const left = await c.next('lobby', (l) => l.lobby.players.length === 2);
    expect(left.lobby.players.find((p) => p.host)!.id).toBe(b.me.id);
    await b.disconnect();
    const gone = await c.next('lobby', (l) => l.lobby.players.some((p) => !p.connected));
    expect(gone.lobby.players.find((p) => p.host)!.id).toBe(b.me.id);
    const moved = await c.next('lobby', (l) => l.lobby.players.find((p) => p.host)!.id === c.me.id);
    expect(moved.lobby.players.find((p) => p.id === b.me.id)!.awayMs).toBeGreaterThanOrEqual(AWAY_MS);
  });

  it('ferme un salon d’attente vide après son délai, sans toucher aux autres', async () => {
    const [idle, live] = [await Client.player(server), await Client.player(server)];
    const [empty, busy] = [await idle.createLobby(), await live.createLobby()];
    await live.attach(busy);
    await server.app.rooms.upkeep(Date.now() + 29 * 60_000);
    expect((await idle.get<{ me: Me }>('/me')).body.me.lobby).toBe(empty);
    await server.app.rooms.upkeep(Date.now() + 31 * 60_000);
    expect((await idle.get<{ me: Me }>('/me')).body.me.lobby).toBeNull();
    expect((await live.get<{ me: Me }>('/me')).body.me.lobby).toBe(busy);
  });
});

describe('WebSocket', () => {
  it('refuse une autre origine, une connexion anonyme et un salon étranger', async () => {
    const c = await Client.player(server);
    const status = (origin: string | undefined) =>
      new Promise((ok) => new WebSocket(`${server.url.replace('http', 'ws')}/ws`, { headers: { cookie: c.cookie, ...(origin ? { origin } : {}) } })
        .on('unexpected-response', (_req, res) => ok(res.statusCode)).on('open', () => ok('ouvert')).on('error', () => undefined));
    expect(await status('https://ailleurs.test')).toBe(403);
    expect(await status(undefined)).toBe(403);
    expect(await status('http://localhost:5173')).toBe('ouvert');

    const stranger = await new Client(server).connect();
    expect((await stranger.next('error')).code).toBe('unauthorized');
    await stranger.until(() => stranger.closed?.code === 4401, 'fermeture');

    const owner = await Client.player(server);
    const code = await owner.createLobby();
    await c.connect();
    c.send({ m: 'attach', code });
    expect((await c.next('error')).code).toBe('forbidden');
    c.send({ m: 'attach', code: 'ZZZZZZ' });
    expect((await c.next('error')).code).toBe('not-found');
    c.send({ m: 'ping' });
    await c.next('pong');
  });

  it('survit aux messages malformés', async () => {
    const c = await Client.player(server);
    await c.connect();
    for (const raw of ['pas du json', '[]', 'null', '{"m":"attach"}', '{"m":"lobby","op":"kick"}', '{"m":"signal","id":"insulte"}']) {
      c.ws!.send(raw);
      expect((await c.next('error')).code).toBe('bad-request');
    }
    c.ws!.send('{"m":"act","seq":7,"action":{"t":"play"}}');
    expect(await c.next('reject')).toMatchObject({ seq: 7, code: 'bad-request' });
  });

  it('prévient l’ancien onglet quand un deuxième prend sa place', async () => {
    const first = await Client.player(server);
    const code = await first.createLobby();
    await first.attach(code);
    const second = new Client(server);
    second.cookie = first.cookie;
    await second.attach(code);
    await first.next('replaced');
    await first.until(() => first.closed?.code === 4001, 'fermeture');
    second.send({ m: 'sync' });
    expect((await second.next('lobby')).lobby.players[0]).toMatchObject({ connected: true });
  });

  it('ferme la connexion d’une session déconnectée, pas celle des autres appareils', async () => {
    const c = await Client.player(server);
    const other = new Client(server);
    await other.post('/auth/login', { email: c.me.email, password: PASSWORD });
    await c.connect();
    await other.connect();
    await c.post('/auth/logout');
    await c.until(() => c.closed?.code === 4401, 'fermeture');
    other.send({ m: 'ping' });
    await other.next('pong');
  });

  it('un onglet déconnecté qui insiste ne prive pas les autres joueurs de la même adresse', async () => {
    const strict = await startServer({ rateScale: 1 }, undefined, server.db);
    try {
      const player = await Client.player(strict);
      const dead = await Client.player(strict);
      const cookie = dead.cookie;
      await dead.post('/auth/logout');
      const open = (c: string) => new Promise<number>((ok) => {
        const ws = new WebSocket(`${strict.url.replace('http', 'ws')}/ws`, { headers: { cookie: c, origin: 'http://localhost:5173' } });
        ws.on('unexpected-response', (_req, res) => ok(res.statusCode ?? 0)).on('close', (code) => ok(code)).on('error', () => undefined);
      });
      const codes: number[] = [];
      for (let i = 0; i < 65; i++) codes.push(await open(cookie));
      expect(codes).toEqual([...Array<number>(60).fill(4401), ...Array<number>(5).fill(429)]);
      await player.attach(await player.createLobby());
      // Un compte connecté répond de ses propres ouvertures (la première est faite).
      for (let i = 0; i < 59; i++) {
        const tab = new Client(strict);
        tab.cookie = player.cookie;
        await tab.connect();
        await tab.disconnect();
      }
      expect(await open(player.cookie)).toBe(429);
    } finally {
      await strict.stop();
    }
  }, 30_000);

  it('coupe un client qui inonde le serveur', async () => {
    const strict = await startServer({ rateScale: 1 }, undefined, server.db);
    try {
      const c = await Client.player(strict);
      await c.connect();
      for (let i = 0; i < 200; i++) c.send({ m: 'ping' });
      await c.until(() => c.closed?.code === 1008, 'fermeture');
    } finally {
      await strict.stop();
    }
  });
});

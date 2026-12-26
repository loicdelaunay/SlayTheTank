import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashToken } from '../src/auth/sessions.ts';
import type { Me } from '../src/protocol.ts';
import { Client, PASSWORD, startServer, tokenIn, type TestServer } from './harness.ts';

let server: TestServer;
beforeAll(async () => void (server = await startServer()));
afterAll(() => server.stop());

const form = (over: Record<string, unknown> = {}) => ({ email: 'claire@example.test', password: PASSWORD, name: 'Claire 35', lang: 'fr', acceptTerms: true, ...over });
const lastMail = (to: string) => server.mails.findLast((m) => m.to === to)?.mail;

describe('inscription, confirmation, connexion', () => {
  it('suit le parcours complet', async () => {
    const c = new Client(server);
    const r = await c.request<{ me: Me }>('POST', '/auth/register', form({ email: '  Claire@Example.test ' }));
    expect(r.status).toBe(200);
    expect(r.body.me).toMatchObject({ email: 'claire@example.test', emailVerified: false, name: 'Claire 35', lang: 'fr', lobby: null });
    expect(r.body.me.unlocked).toEqual({ casemate: 0, billard: 0, rempart: 0, demonteur: 0 });
    expect(r.body.me.best).toEqual({ casemate: -1, billard: -1, rempart: -1, demonteur: -1 });
    expect(r.body.me.xp).toEqual({ casemate: 0, billard: 0, rempart: 0, demonteur: 0 });
    const cookie = r.headers.getSetCookie()[0]!;
    expect(cookie).toMatch(/^am_session=[A-Za-z0-9_-]{43};/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');

    // Jouer exige l'adresse confirmée.
    expect((await c.post('/lobbies', { visibility: 'private', difficulty: 0, maxPlayers: 4, tank: 'casemate' })).body).toEqual({ error: 'email-unverified' });

    const token = tokenIn(lastMail('claire@example.test'));
    const other = new Client(server); // lien ouvert sur un autre appareil : il faut s'y connecter, puis le même lien sert
    const refused = await other.post('/auth/verify', { token });
    expect([refused.status, refused.body]).toEqual([401, { error: 'unauthorized' }]);
    expect((await other.get('/me')).body).toEqual({ me: null });
    await other.post('/auth/login', { email: 'claire@example.test', password: PASSWORD });
    const v = await other.post<{ me: Me }>('/auth/verify', { token });
    expect(v.body.me).toMatchObject({ id: r.body.me.id, emailVerified: true });
    expect((await c.get<{ me: Me }>('/me')).body.me.emailVerified).toBe(true); // l'autre appareil reste connecté

    // Usage unique, mais un double clic n'est pas une erreur pour qui est déjà confirmé.
    expect((await new Client(server).post('/auth/verify', { token })).body).toEqual({ error: 'bad-token' });
    expect((await other.post('/auth/verify', { token })).status).toBe(200);

    await c.post('/auth/logout');
    expect((await c.get('/me')).body).toEqual({ me: null });
    const login = await c.post<{ me: Me }>('/auth/login', { email: 'CLAIRE@example.test', password: PASSWORD });
    expect(login.body.me.emailVerified).toBe(true);
  });

  it('ne confirme pas, par le clic de sa victime, un compte ouvert au nom d’un autre', async () => {
    const intruder = new Client(server);
    const email = 'victime@example.test';
    await intruder.post('/auth/register', form({ email, name: 'Intrus' }));
    const token = tokenIn(lastMail(email));
    const victim = new Client(server);
    const elsewhere = await Client.player(server); // la victime peut aussi être connectée à un autre compte
    for (const c of [victim, elsewhere]) expect((await c.post('/auth/verify', { token })).body).toEqual({ error: 'unauthorized' });
    expect((await elsewhere.get<{ me: Me }>('/me')).body.me.id).toBe(elsewhere.me.id);
    expect((await intruder.get<{ me: Me }>('/me')).body.me.emailVerified).toBe(false);

    // La victime prend possession du compte par « mot de passe oublié » : l'intrus en est chassé pour de bon.
    await victim.post('/auth/forgot', { email });
    await server.app.background.idle();
    const mine = await victim.post<{ me: Me }>('/auth/reset', { token: tokenIn(lastMail(email)), password: 'peinture mate 42' });
    expect(mine.body.me).toMatchObject({ email, emailVerified: true, xp: { casemate: 0 } });
    expect((await intruder.get('/me')).body).toEqual({ me: null });
    expect((await intruder.post('/auth/login', { email, password: PASSWORD })).body).toEqual({ error: 'bad-credentials' });
  });

  it('traite une adresse illisible comme une adresse inconnue', async () => {
    const before = server.logs.length;
    for (const email of ['a\u0000@b.co', '\u0000', 'pas-une-adresse', '']) {
      const r = await new Client(server).post('/auth/login', { email, password: 'x' });
      expect([email, r.status, r.body]).toEqual([email, 401, { error: 'bad-credentials' }]);
    }
    expect(server.logs.slice(before).join('')).not.toContain('requête en échec');
  });

  it('refuse les formulaires invalides', async () => {
    const c = new Client(server);
    const code = async (o: Record<string, unknown>) => (await c.post('/auth/register', form({ email: 'neuf@example.test', name: 'Neuf', ...o }))).body;
    expect(await code({ email: 'pas-une-adresse' })).toEqual({ error: 'bad-request' });
    expect(await code({ acceptTerms: false })).toEqual({ error: 'bad-request' });
    expect(await code({ lang: 'de' })).toEqual({ error: 'bad-request' });
    expect(await code({ password: 'court' })).toEqual({ error: 'weak-password' });
    expect(await code({ password: 'motdepasse1' })).toEqual({ error: 'weak-password' });
    expect(await code({ name: 'ab' })).toEqual({ error: 'bad-name' });
    expect(await code({ name: 'C0nn4rd' })).toEqual({ error: 'bad-name' });
    expect(await code({ email: 'claire@example.test' })).toEqual({ error: 'email-taken' });
    expect(await code({ name: 'CLAIRE-35' })).toEqual({ error: 'name-taken' });
  });

  it('exige l’en-tête anti-CSRF et refuse une origine étrangère', async () => {
    const c = new Client(server);
    expect((await c.request('POST', '/auth/login', { email: 'a@b.test', password: 'x' }, { 'x-am': '' })).status).toBe(403);
    expect((await c.request('POST', '/auth/login', { email: 'a@b.test', password: 'x' }, { origin: 'https://ailleurs.test' })).status).toBe(403);
    expect((await c.request('POST', '/auth/login', { email: 'a@b.test', password: 'x' }, { origin: 'http://localhost:5173' })).status).toBe(401);
  });

  it('protège une route de l’API quelle que soit la façon d’écrire son adresse', async () => {
    const c = await Client.player(server);
    const forged = (path: string, headers: Record<string, string> = {}) =>
      fetch(server.url + path, { method: 'POST', headers: { cookie: c.cookie, origin: 'https://ailleurs.test', 'content-type': 'text/plain', ...headers }, body: '' });
    for (const path of ['/api/auth/logout', '/%61pi/auth/logout', '/ap%69/auth/logout']) {
      const res = await forged(path);
      expect([path, res.status, res.headers.get('cache-control')]).toEqual([path, 403, 'no-store']);
      expect((await forged(path, { 'x-am': '1' })).status).toBe(403); // l'origine étrangère suffit au refus
    }
    expect((await c.get<{ me: Me }>('/me')).body.me.id).toBe(c.me.id);
    expect((await fetch(`${server.url}/%61pi/me`)).headers.get('cache-control')).toBe('no-store');
  });

  it('ne garde en base ni mot de passe ni jeton en clair', async () => {
    const c = await Client.player(server);
    const token = c.cookie.split('=')[1]!;
    const dump = JSON.stringify([await server.db.query('SELECT * FROM users'), await server.db.query('SELECT * FROM sessions'), await server.db.query('SELECT * FROM email_tokens')]);
    expect(dump).not.toContain(PASSWORD);
    expect(dump).not.toContain(token);
    expect(dump).toContain(hashToken(token));
  });
});

describe('mot de passe oublié', () => {
  it('répond pareil que l’adresse existe ou non', async () => {
    const c = new Client(server);
    const before = server.mails.length;
    const unknown = await c.post('/auth/forgot', { email: 'personne@example.test' });
    const known = await c.post('/auth/forgot', { email: 'claire@example.test' });
    expect(unknown.body).toEqual(known.body);
    expect(unknown.status).toBe(known.status);
    await server.app.background.idle();
    expect(server.mails.length).toBe(before + 1);
  });

  it('change le mot de passe, une seule fois, et ferme les autres sessions', async () => {
    const c = await Client.player(server);
    const email = c.me.email;
    await new Client(server).post('/auth/forgot', { email });
    await server.app.background.idle();
    const token = tokenIn(lastMail(email));
    const other = new Client(server);
    expect((await other.post('/auth/reset', { token, password: 'court' })).body).toEqual({ error: 'weak-password' });
    expect((await other.post<{ me: Me }>('/auth/reset', { token, password: 'peinture mate 42' })).body.me.id).toBe(c.me.id);
    expect((await c.get('/me')).body).toEqual({ me: null }); // l'ancienne session est tombée
    expect((await other.get<{ me: Me }>('/me')).body.me.id).toBe(c.me.id);
    expect((await new Client(server).post('/auth/reset', { token, password: 'peinture mate 43' })).body).toEqual({ error: 'bad-token' });
    expect((await new Client(server).post('/auth/login', { email, password: PASSWORD })).body).toEqual({ error: 'bad-credentials' });
    expect((await new Client(server).post('/auth/login', { email, password: 'peinture mate 42' })).status).toBe(200);
    expect(lastMail(email)?.kind).toBe('password-changed');
  });

  it('refuse un jeton périmé ou du mauvais type', async () => {
    const c = await Client.player(server);
    await c.post('/auth/forgot', { email: c.me.email });
    await server.app.background.idle();
    const token = tokenIn(lastMail(c.me.email));
    expect((await new Client(server).post('/auth/verify', { token })).body).toEqual({ error: 'bad-token' });
    await server.db.query(`UPDATE email_tokens SET expires_at = now() - interval '1 second' WHERE token_hash = $1`, [hashToken(token)]);
    expect((await c.post('/auth/reset', { token, password: 'peinture mate 42' })).body).toEqual({ error: 'bad-token' });
  });
});

it('un nouveau mot de passe annule le lien « mot de passe oublié » en attente', async () => {
  const c = await Client.player(server);
  await c.post('/auth/forgot', { email: c.me.email });
  await server.app.background.idle();
  const token = tokenIn(lastMail(c.me.email));
  await c.request('PATCH', '/me', { lang: 'en' }); // changer autre chose n'y touche pas
  expect(await server.db.query('SELECT 1 FROM email_tokens WHERE token_hash = $1', [hashToken(token)])).toHaveLength(1);
  expect((await c.request('PATCH', '/me', { password: { current: PASSWORD, next: 'peinture mate 42' } })).status).toBe(200);
  expect((await new Client(server).post('/auth/reset', { token, password: 'peinture mate 43' })).body).toEqual({ error: 'bad-token' });
});

it('met les jetons des liens dans le fragment, que le navigateur garde pour lui', async () => {
  const c = await Client.player(server);
  await c.post('/auth/forgot', { email: c.me.email });
  await server.app.background.idle();
  const links = server.mails.filter((m) => m.to === c.me.email).map(({ mail }) => new URL('link' in mail ? mail.link : ''));
  expect(links.map((l) => [l.origin, l.pathname, l.search])).toEqual([['http://localhost:5173', '/verify', ''], ['http://localhost:5173', '/reset', '']]);
  for (const l of links) expect(l.hash).toMatch(/^#token=[A-Za-z0-9_-]{43}$/);
});

describe('profil', () => {
  it('modifie pseudo, langue et mot de passe', async () => {
    const c = await Client.player(server);
    const second = new Client(server);
    await second.post('/auth/login', { email: c.me.email, password: PASSWORD });
    expect((await c.request<{ me: Me }>('PATCH', '/me', { name: 'Nouveau Nom', lang: 'en' })).body.me).toMatchObject({ name: 'Nouveau Nom', lang: 'en' });
    expect((await c.request('PATCH', '/me', { name: 'Claire 35' })).body).toEqual({ error: 'name-taken' });
    expect((await c.request('PATCH', '/me', { password: { current: 'faux', next: 'peinture mate 42' } })).body).toEqual({ error: 'bad-credentials' });
    expect((await c.request('PATCH', '/me', { password: { current: PASSWORD, next: 'peinture mate 42' } })).status).toBe(200);
    expect((await second.get('/me')).body).toEqual({ me: null });
    expect((await c.get<{ me: Me }>('/me')).body.me.name).toBe('Nouveau Nom');
  });

  it('exporte tout, puis supprime tout', async () => {
    const c = await Client.player(server);
    const data = await c.get<{ account: { email: string }; sessions: unknown[]; history: unknown[] }>('/me/export');
    expect(data.body.account.email).toBe(c.me.email);
    expect(data.body.sessions).toHaveLength(1);
    expect(JSON.stringify(data.body)).not.toMatch(/scrypt|token/i);
    expect((await c.request('DELETE', '/me', { password: 'faux mot de passe' })).status).toBe(401);
    expect((await c.request('DELETE', '/me', { password: PASSWORD })).body).toEqual({ ok: true });
    expect((await c.get('/me')).body).toEqual({ me: null });
    for (const table of ['sessions', 'email_tokens', 'tank_progress', 'collection_items', 'run_history']) {
      expect(await server.db.query(`SELECT 1 FROM ${table} WHERE user_id = $1`, [c.me.id])).toHaveLength(0);
    }
    expect((await c.post('/auth/login', { email: c.me.email, password: PASSWORD })).body).toEqual({ error: 'bad-credentials' });
  });

  it('refuse les visiteurs', async () => {
    const c = new Client(server);
    for (const path of ['/me/export', '/me/history', '/me/collection', '/lobbies']) expect((await c.get(path)).status).toBe(401);
  });
});

describe('sessions et purge', () => {
  it('prolonge une session utilisée et oublie une session périmée', async () => {
    const c = await Client.player(server);
    const hash = hashToken(c.cookie.split('=')[1]!);
    await server.db.query(`UPDATE sessions SET last_used_at = now() - interval '2 days', expires_at = now() + interval '1 day' WHERE token_hash = $1`, [hash]);
    expect((await c.request('GET', '/me')).headers.getSetCookie()[0]).toContain('Max-Age=2592000');
    const [row] = await server.db.query<{ expires_at: Date }>('SELECT expires_at FROM sessions WHERE token_hash = $1', [hash]);
    expect(row!.expires_at.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    await server.db.query(`UPDATE sessions SET expires_at = now() - interval '1 second' WHERE token_hash = $1`, [hash]);
    expect((await c.get('/me')).body).toEqual({ me: null });
  });

  it('supprime les comptes jamais confirmés, pas les autres', async () => {
    const kept = await Client.player(server);
    const c = new Client(server);
    await c.post('/auth/register', form({ email: 'fantome@example.test', name: 'Fantome' }));
    await server.db.query(`UPDATE users SET created_at = now() - interval '8 days'`);
    expect((await server.app.accounts.purge()).accounts).toBe(1);
    expect((await c.get('/me')).body).toEqual({ me: null });
    expect((await kept.get<{ me: Me }>('/me')).body.me.id).toBe(kept.me.id);
  });
});

describe('limites de débit', () => {
  it('bloque les essais de mot de passe, sans distinguer les adresses inconnues', async () => {
    const strict = await startServer({ rateScale: 1 }, undefined, server.db);
    try {
      const c = await Client.player(strict);
      const attempts = async (email: string) => {
        const codes: number[] = [];
        for (let i = 0; i < 10; i++) codes.push((await new Client(strict).post('/auth/login', { email, password: 'mauvais mot de passe' })).status);
        return codes;
      };
      const expected = [...Array<number>(8).fill(401), 429, 429];
      expect(await attempts(c.me.email)).toEqual(expected);
      expect(await attempts('inconnu@example.test')).toEqual(expected);
      // Même le bon mot de passe attend la fin de la fenêtre.
      const blocked = await new Client(strict).post('/auth/login', { email: c.me.email, password: PASSWORD });
      expect(blocked.body).toEqual({ error: 'rate-limited' });
      expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    } finally {
      await strict.stop();
    }
  });

  it('serre une attaque venue de partout sans fermer la porte au joueur', async () => {
    const strict = await startServer({ rateScale: 1, trustedProxies: ['127.0.0.0/8'] }, undefined, server.db);
    try {
      const { me } = await Client.player(strict);
      const from = async (ip: string, password: string) =>
        (await new Client(strict).request('POST', '/auth/login', { email: me.email, password }, { 'x-forwarded-for': ip })).status;
      for (let net = 0; net < 8; net++) for (let i = 0; i < 8; i++) expect(await from(`198.51.${net}.1`, 'mauvais mot de passe')).toBe(401);
      // Plus de 60 échecs : un réseau entier n'a plus que cinq essais...
      const codes: number[] = [];
      for (let i = 0; i < 7; i++) codes.push(await from(`203.0.113.${i}`, 'mauvais mot de passe'));
      expect(codes).toEqual([401, 401, 401, 401, 401, 429, 429]);
      // ...mais le joueur entre, d'où qu'il vienne.
      expect(await from('192.0.2.7', PASSWORD)).toBe(200);
      expect(await from('2001:db8:7::1', PASSWORD)).toBe(200);
    } finally {
      await strict.stop();
    }
  });

  it('limite les inscriptions par IP, lue derrière nginx', async () => {
    const strict = await startServer({ rateScale: 1, trustedProxies: ['127.0.0.0/8'] }, undefined, server.db);
    try {
      // L'entrée de gauche vient du client : la varier ne doit pas remettre le compteur à zéro.
      const from = async (ip: string, fake: string) => (await new Client(strict).request('POST', '/auth/register', {}, { 'x-forwarded-for': `${fake}, ${ip}` })).status;
      const codes: number[] = [];
      for (let i = 0; i < 11; i++) codes.push(await from('203.0.113.9', `10.9.8.${i}`));
      expect(codes).toEqual([...Array<number>(10).fill(400), 429]);
      expect(await from('203.0.113.10', '10.9.8.1')).toBe(400);
    } finally {
      await strict.stop();
    }
  });
});

it('ne laisse ni adresse, ni pseudo, ni jeton, ni IP dans le journal', () => {
  const journal = server.logs.join('');
  expect(journal).toContain('POST /api/auth/login');
  expect(journal).not.toMatch(/example\.test|Claire|am_session|127\.0\.0\.1:\d+.*token|token=/);
});

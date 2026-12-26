import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pkg from '../package.json' with { type: 'json' };
import { Background } from '../src/background.ts';
import { loadConfig } from '../src/config.ts';
import { createMailer } from '../src/mail/mailer.ts';
import { pause, startServer, type TestServer } from './harness.ts';

describe('site construit et en-têtes', () => {
  let server: TestServer;
  let dist: string;
  beforeAll(async () => {
    dist = await mkdtemp(join(tmpdir(), 'angle-mort-dist-'));
    await mkdir(join(dist, 'build'));
    await mkdir(join(dist, 'assets'));
    await writeFile(join(dist, 'index.html'), '<!doctype html><title>Angle Mort</title>');
    await writeFile(join(dist, 'build/app-1a2b.js'), 'console.log(1)');
    await mkdir(join(dist, 'assets/enemy'));
    for (const file of ['tank.webp', 'enemy/moustique.1a2b3c4d.webp', 'enemy/x.1a2b3c4d.mp3', 'manifest.json']) await writeFile(join(dist, 'assets', file), '{}');
    await writeFile(join(dist, '.env'), 'SECRET=1');
    server = await startServer({ webDist: dist, production: true, publicUrl: 'https://jeu.example.com', origins: ['https://jeu.example.com'] });
  });
  afterAll(async () => {
    await server.stop();
    await rm(dist, { recursive: true });
  });
  const get = (path: string) => fetch(server.url + path);

  it('sert la page à toutes les adresses de l’application', async () => {
    for (const path of ['/', '/j/ABC234', '/verify?token=x', '/regles/']) {
      const res = await get(path);
      expect([path, res.status, res.headers.get('content-type'), res.headers.get('cache-control')]).toEqual([path, 200, 'text/html; charset=utf-8', 'no-cache']);
      expect(await res.text()).toContain('Angle Mort');
    }
  });
  it('répond 404 en JSON pour l’API et les fichiers absents', async () => {
    for (const path of ['/api/inconnu', '/assets/absent.webp', '/.env', '/assets/../../package.json', '/%2e%2e/package.json', '/ws']) {
      const res = await get(path);
      expect([path, res.status, await res.text()]).toEqual([path, 404, '{"error":"not-found"}']);
    }
  });
  it('met en cache selon la nature du fichier', async () => {
    expect((await get('/build/app-1a2b.js')).headers.get('cache-control')).toContain('immutable');
    for (const path of ['/assets/enemy/moustique.1a2b3c4d.webp', '/assets/enemy/x.1a2b3c4d.mp3']) {
      expect((await get(path)).headers.get('cache-control'), path).toBe('public, max-age=31536000, immutable');
    }
    expect((await get('/assets/manifest.json')).headers.get('cache-control')).toBe('no-cache'); // la liste des noms à jour
    expect((await get('/assets/tank.webp')).headers.get('cache-control')).toMatch(/max-age=86400/); // sans empreinte
    expect((await get('/api/me')).headers.get('cache-control')).toBe('no-store');
  });
  it('pose les en-têtes de sécurité partout', async () => {
    for (const path of ['/', '/api/me', '/api/inconnu', '/build/app-1a2b.js']) {
      const h = (await get(path)).headers;
      const csp = h.get('content-security-policy')!;
      expect(csp).toContain("default-src 'none'");
      expect(csp).toContain("script-src 'self';");
      expect(csp).toContain("connect-src 'self' wss://jeu.example.com");
      expect(h.get('x-content-type-options')).toBe('nosniff');
      expect(h.get('strict-transport-security')).toMatch(/max-age/);
      expect(h.get('x-powered-by')).toBeNull();
    }
  });
  it('donne son état de santé', async () => {
    expect(await (await get('/api/health')).json()).toEqual({ ok: true, version: pkg.version, players: 0 });
  });
  it('refuse un corps trop gros ou illisible', async () => {
    const post = (body: string) => fetch(`${server.url}/api/auth/login`, { method: 'POST', headers: { 'x-am': '1', 'content-type': 'application/json' }, body });
    expect(await (await post('{')).json()).toEqual({ error: 'bad-request' });
    const big = await post(JSON.stringify({ email: 'x'.repeat(20_000) }));
    expect([big.status, await big.json()]).toEqual([413, { error: 'bad-request' }]);
  });
});

describe('jeu servi dans un dossier du site', () => {
  let server: TestServer;
  let dist: string;
  beforeAll(async () => {
    dist = await mkdtemp(join(tmpdir(), 'angle-mort-dist-'));
    await mkdir(join(dist, 'build'));
    await writeFile(join(dist, 'index.html'), '<title>Angle Mort</title><meta content="/icons/a.png"><script src="./build/app.js"></script>');
    await writeFile(join(dist, 'build/app.js'), 'console.log(1)');
    server = await startServer({ webDist: dist, production: true, publicUrl: 'https://exemple.fr/jeu', basePath: '/jeu', origins: ['https://exemple.fr'] });
  });
  afterAll(async () => {
    await server.stop();
    await rm(dist, { recursive: true });
  });
  it('sert la page, le code et l’API sous ce dossier, que le proxy le retire ou non', async () => {
    for (const path of ['/jeu/', '/jeu', '/jeu/j/ABC234', '/jeu/index.html', '/jeu?x=1', '/', '/j/ABC234']) {
      const res = await fetch(server.url + path);
      expect([path, res.status, await res.text()]).toEqual([path, 200, '<title>Angle Mort</title><meta content="https://exemple.fr/jeu/icons/a.png"><script src="/jeu/build/app.js"></script>']);
    }
    expect(await (await fetch(`${server.url}/jeu/build/app.js`)).text()).toBe('console.log(1)');
    expect((await fetch(`${server.url}/jeu/api/health`)).status).toBe(200);
    expect(await (await fetch(`${server.url}/jeux/api/health`)).text()).toContain('<title>'); // un autre dossier n'atteint pas l'API
  });
  it('ne décide pas de HSTS pour tout le domaine, et garde ses cookies pour lui', async () => {
    const res = await fetch(`${server.url}/jeu/api/auth/register`, {
      method: 'POST', headers: { 'x-am': '1', 'content-type': 'application/json', origin: 'https://exemple.fr' },
      body: JSON.stringify({ email: 'dossier@exemple.fr', password: 'un long mot de passe 42', name: 'Dossier', lang: 'fr', acceptTerms: true }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('strict-transport-security')).toBeNull();
    expect(res.headers.get('set-cookie')).toMatch(/; Path=\/jeu;/);
  });
  it('sans e-mails : ne réclame aucune confirmation et le dit pour un mot de passe oublié', async () => {
    const mute = await startServer({ production: true, requireVerifiedEmail: false, smtp: null });
    const post = async (path: string, body: object) => {
      const r = await fetch(mute.url + path, { method: 'POST', headers: { 'x-am': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
      return [r.status, await r.json()] as const;
    };
    const [status, body] = await post('/api/auth/register', { email: 'muet@exemple.fr', password: 'un long mot de passe 42', name: 'Muet', lang: 'fr', acceptTerms: true });
    expect([status, (body as { me: { emailVerified: boolean } }).me.emailVerified]).toEqual([200, true]);
    expect(await post('/api/auth/forgot', { email: 'muet@exemple.fr' })).toEqual([503, { error: 'no-mail' }]);
    await mute.stop();
  });
  it('lit le dossier dans PUBLIC_URL', () => {
    const cfg = loadConfig({ PUBLIC_URL: 'https://exemple.fr/jeu/' });
    expect([cfg.publicUrl, cfg.basePath, cfg.origins]).toEqual(['https://exemple.fr/jeu', '/jeu', ['https://exemple.fr']]);
    expect(loadConfig({ PUBLIC_URL: 'https://exemple.fr' }).basePath).toBe('');
    for (const bad of ['https://exemple.fr/jeu?x', 'https://exemple.fr//jeu', 'https://exemple.fr/je u']) expect(() => loadConfig({ PUBLIC_URL: bad }), bad).toThrow(/PUBLIC_URL/);
  });
});

describe('envoi SMTP', () => {
  /** Serveur SMTP minimal : garde les messages ; `refuse` répond 550 au destinataire. */
  async function smtp(refuse = false): Promise<{ server: Server; port: number; messages: string[] }> {
    const messages: string[] = [];
    const server = createServer((s) => {
      let data: string | null = null;
      s.write('220 test\r\n');
      s.on('error', () => undefined);
      s.on('data', (chunk) => {
        const text = chunk.toString();
        if (data !== null) {
          data += text;
          if (data.endsWith('\r\n.\r\n')) { messages.push(data); data = null; s.write('250 ok\r\n'); }
          return;
        }
        for (const line of text.split('\r\n').filter(Boolean)) {
          if (/^DATA/i.test(line)) { data = ''; s.write('354 go\r\n'); }
          else if (/^QUIT/i.test(line)) s.end('221 bye\r\n');
          else if (/^RCPT/i.test(line) && refuse) s.write('550 5.1.1 <claire@example.test> inconnue\r\n');
          else s.write('250 ok\r\n');
        }
      });
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    return { server, port: (server.address() as AddressInfo).port, messages };
  }
  const setup = (port: number, env: Record<string, string> = {}) => {
    const lines: string[] = [];
    const write = (...a: unknown[]) => void lines.push(JSON.stringify(a));
    const log = { debug: write, info: write, warn: write, error: write };
    const background = new Background(log);
    const cfg = loadConfig({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String(port), MAIL_FROM: 'Angle Mort <jeu@example.test>', ...env });
    return { lines, background, mailer: createMailer(cfg, log, background) };
  };

  it('envoie texte et HTML', async () => {
    const box = await smtp();
    const { mailer, background } = setup(box.port);
    mailer.send('claire@example.test', 'fr', { kind: 'verify', link: 'https://jeu.example.com/verify?token=abc' });
    await background.idle();
    mailer.close();
    box.server.close();
    expect(box.messages).toHaveLength(1);
    expect(box.messages[0]).toMatch(/From: Angle Mort <jeu@example\.test>/);
    expect(box.messages[0]).toMatch(/text\/plain[\s\S]*text\/html/);
  });

  it('n’envoie rien en clair quand TLS est exigé, et ne journalise pas l’adresse refusée', async () => {
    const plain = await smtp();
    const strict = setup(plain.port, { SMTP_USER: 'u', SMTP_PASS: 'secret-smtp' });
    strict.mailer.send('claire@example.test', 'fr', { kind: 'password-changed' });
    await pause(300);
    strict.mailer.close();
    plain.server.close();
    expect(plain.messages).toHaveLength(0);

    const full = await smtp(true);
    const refused = setup(full.port);
    refused.mailer.send('claire@example.test', 'fr', { kind: 'password-changed' });
    await refused.background.idle();
    refused.mailer.close();
    full.server.close();
    expect(refused.lines.join('')).toContain('550');
    expect([...strict.lines, ...refused.lines].join('')).not.toMatch(/claire|secret-smtp/);
  });

  it('sans SMTP, écrit le message dans le journal en développement seulement', () => {
    const dev = setup(1, { SMTP_HOST: '' });
    dev.mailer.send('claire@example.test', 'en', { kind: 'verify', link: 'http://localhost:5173/verify?token=abc' });
    expect(dev.lines.join('')).toContain('token=abc');
    const prod = setup(1, { SMTP_HOST: '', NODE_ENV: 'production', PUBLIC_URL: 'https://jeu.example.com', DATABASE_URL: 'postgres://h/b', REQUIRE_EMAIL_VERIFICATION: 'false' });
    prod.mailer.send('claire@example.test', 'en', { kind: 'verify', link: 'https://jeu.example.com/verify?token=abc' });
    expect(prod.lines.join('')).toContain('SMTP_HOST');
    expect(prod.lines.join('')).not.toMatch(/token=abc|claire/);
  });
});

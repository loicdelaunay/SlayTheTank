import type { IncomingMessage } from 'node:http';
import { describe, expect, it } from 'vitest';
import { cleanName, isOffensive, nameKey } from '../src/auth/names.ts';
import { hashPassword, isWeakPassword, needsRehash, verifyPassword } from '../src/auth/password.ts';
import { loadConfig, PRIVATE_NETWORKS } from '../src/config.ts';
import { safeError } from '../src/errors.ts';
import { clientIp, compileTrust, ipKey, networkKey, originAllowed } from '../src/http/network.ts';
import { renderMail } from '../src/mail/templates.ts';

describe('pseudos', () => {
  it('accepte des pseudos ordinaires', () => {
    for (const n of ['Élodie', 'Jean-Luc', "D'Artagnan", 'Tank 55', 'Joueur 1337', 'Concombre', 'Bitume 75', 'Monténégro', 'Therapist', 'Constance', 'Isis', 'Nigeria', 'Classic_Ass0rti', 'X_x 90', 'Culotte de char', 'Panzerette']) {
      expect(cleanName(n), n).toBe(n);
    }
    expect(cleanName('  deux   mots ')).toBe('deux mots');
  });
  it('refuse les pseudos injurieux, même déguisés', () => {
    for (const n of ['Connard', 'c0nn4rd', 'C o n n a r d', 'connnnard', 'GrosCon', 'gros con', 'con75', 'Sal0pe', 'enculé', 'n1gg3r', 'Fuuuck', 'xXhitlerXx', 'p.d', 'Neo-Nazi', 'fils de pute', 'big a55', 'FDP', 'sh1t']) {
      expect(isOffensive(n), n).toBe(true);
      expect(cleanName(n), n).toBeNull();
    }
  });
  it('refuse les formes piégeuses', () => {
    for (const n of ['ab', 'x'.repeat(21), '...', '-nom-', 'a  b!', '<b>nom</b>', 'nom\u200bcaché', '\u202Egnp', 'Αλφα', 'Аlехandrе', 'admin', 'Angle Mort', 'a..b', 'nom@site']) {
      expect(cleanName(n), n).toBeNull();
    }
  });
  it('reconnaît deux écritures du même pseudo', () => {
    expect(new Set(['Élan-7', 'elan 7', 'ELAN7', 'É.l.a.n_7'].map(nameKey)).size).toBe(1);
    expect(nameKey('Élan 8')).not.toBe(nameKey('Élan 7'));
  });
});

describe('mots de passe', () => {
  it('sale, vérifie, et repère les vieux paramètres', async () => {
    const [a, b] = [await hashPassword('peinture mate 42', 10), await hashPassword('peinture mate 42', 10)];
    expect(a).not.toBe(b);
    expect(await verifyPassword('peinture mate 42', a)).toBe(true);
    expect(await verifyPassword('peinture mate 43', a)).toBe(false);
    expect(await verifyPassword('x', 'autre$format')).toBe(false);
    expect([needsRehash(a, 10), needsRehash(a, 15)]).toEqual([false, true]);
  });
  it('tient avec les paramètres de production', async () => {
    const { scryptLogN } = loadConfig({});
    expect(scryptLogN).toBeGreaterThanOrEqual(15);
    const hashes = await Promise.all(Array.from({ length: 5 }, () => hashPassword('peinture mate 42', scryptLogN))); // plus que MAX_PARALLEL
    expect(await verifyPassword('peinture mate 42', hashes[4]!)).toBe(true);
  });
  it('refuse les mots de passe faibles', () => {
    const me = { email: 'camille.martin@example.test', name: 'Camille35' };
    for (const p of ['court', '1234567890', '0987654321', 'abcdefghijk', 'aaaaaaaaaaaa', 'Password123!', 'motdepasse2024', 'azertyuiop', 'camille.martin', 'Camille35', 'camille.martin99', 'x'.repeat(300)]) {
      expect(isWeakPassword(p, me), p).toBe(true);
    }
    for (const p of ['colle et pinces', 'Tr0is-petits-pots', 'grüneFarbe77']) expect(isWeakPassword(p, me), p).toBe(false);
  });
});

describe('réseau', () => {
  const req = (remoteAddress: string, forwarded?: string) =>
    ({ socket: { remoteAddress }, headers: forwarded ? { 'x-forwarded-for': forwarded } : {} }) as unknown as IncomingMessage;
  it('ne croit X-Forwarded-For que d’un proxy de confiance', () => {
    const trust = compileTrust(PRIVATE_NETWORKS);
    expect(clientIp(req('172.18.0.1', '203.0.113.9'), trust)).toBe('203.0.113.9');
    expect(clientIp(req('::ffff:127.0.0.1', '1.1.1.1, 203.0.113.9'), trust)).toBe('203.0.113.9'); // l'entrée forgée par le client est ignorée
    expect(clientIp(req('203.0.113.9', '1.1.1.1'), trust)).toBe('203.0.113.9');
    expect(clientIp(req('127.0.0.1', '1.1.1.1'), compileTrust([]))).toBe('127.0.0.1');
    expect(() => compileTrust(['nginx'])).toThrow(/TRUST_PROXY/);
    expect(() => compileTrust(['10.0.0.0/99'])).toThrow(/TRUST_PROXY/);
  });
  it('regroupe les adresses IPv6 par /64', () => {
    expect(ipKey('::ffff:203.0.113.9')).toBe('203.0.113.9');
    expect(ipKey('2001:db8:1:2:3:4:5:6')).toBe(ipKey('2001:0db8:0001:0002::1'));
    expect(ipKey('2001:db8:1:3::1')).not.toBe(ipKey('2001:db8:1:2::1'));
    expect(ipKey('::1')).toBe('0:0:0:0');
  });
  it('regroupe les clés par réseau, /24 ou /48', () => {
    const net = (address: string) => networkKey(ipKey(address));
    expect(net('203.0.113.9')).toBe(net('::ffff:203.0.113.200'));
    expect(net('203.0.113.9')).not.toBe(net('203.0.114.9'));
    expect(net('2001:db8:1:2::1')).toBe(net('2001:db8:1:3::1'));
    expect(net('2001:db8:1::1')).not.toBe(net('2001:db8:2::1'));
  });
  it('contrôle les origines', () => {
    const prod = { origins: ['https://jeu.example.com'], allowLocalOrigins: false };
    expect(originAllowed('https://jeu.example.com', prod)).toBe(true);
    for (const o of [undefined, 'null', 'http://jeu.example.com', 'https://jeu.example.com.evil.test', 'http://localhost:5173']) expect(originAllowed(o, prod)).toBe(false);
    expect(originAllowed('http://localhost:5173', { origins: [], allowLocalOrigins: true })).toBe(true);
    expect(originAllowed('http://localhost.evil.test', { origins: [], allowLocalOrigins: true })).toBe(false);
  });
});

describe('configuration', () => {
  const prod = { NODE_ENV: 'production', PUBLIC_URL: 'https://jeu.example.com/', DATABASE_URL: 'postgres://u:p@h/b', SMTP_HOST: 'smtp.example.com', MAIL_FROM: 'Jeu <jeu@example.com>' };
  it('a des valeurs sûres en production', () => {
    expect(loadConfig(prod)).toMatchObject({
      production: true, publicUrl: 'https://jeu.example.com', cookieSecure: true, requireVerifiedEmail: true, allowLocalOrigins: false, trustedProxies: [], awayVoteAfterMs: 60_000,
      smtp: { port: 587, secure: false, requireTls: false },
    });
    expect(loadConfig({ ...prod, SMTP_PORT: '465', SMTP_USER: 'u', SMTP_PASS: 'p' }).smtp).toMatchObject({ secure: true, requireTls: true });
    expect(loadConfig({ ...prod, REQUIRE_EMAIL_VERIFICATION: 'false', SMTP_HOST: '' })).toMatchObject({ requireVerifiedEmail: false, smtp: null });
  });
  it('dit tout ce qui manque ou ne va pas', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/PUBLIC_URL[\s\S]*DATABASE_URL[\s\S]*SMTP_HOST/);
    expect(() => loadConfig({ PORT: 'abc', PUBLIC_URL: 'jeu.example.com' })).toThrow(/PORT[\s\S]*PUBLIC_URL/);
    expect(() => loadConfig({ REQUIRE_EMAIL_VERIFICATION: 'peut-être' })).toThrow(/REQUIRE_EMAIL_VERIFICATION/);
  });
  it('marche sans rien en développement', () => {
    expect(loadConfig({})).toMatchObject({ production: false, port: 3000, cookieSecure: false, requireVerifiedEmail: false, smtp: null, database: { kind: 'pglite' } });
  });
});

it('retire les adresses e-mail des erreurs journalisées', () => {
  const err = Object.assign(new Error('550 <claire@example.test> inconnue'), { code: 'EENVELOPE', detail: 'Key (email)=(claire@example.test)' });
  expect(JSON.stringify(safeError(err))).not.toContain('claire');
  expect(safeError(err)).toMatchObject({ code: 'EENVELOPE' });
});

it('écrit les e-mails dans les deux langues, liens échappés', () => {
  for (const lang of ['fr', 'en'] as const) {
    const m = renderMail({ kind: 'reset', link: 'https://jeu.example.com/reset?token=a&b="c' }, lang);
    expect(m.text).toContain('https://jeu.example.com/reset?token=a&b="c');
    expect(m.html).toContain('token=a&amp;b=&quot;c');
    expect(m.html).toContain(`lang="${lang}"`);
  }
  expect(renderMail({ kind: 'verify', link: 'x' }, 'fr').subject).not.toBe(renderMail({ kind: 'verify', link: 'x' }, 'en').subject);
});

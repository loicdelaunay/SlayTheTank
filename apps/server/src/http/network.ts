import type { IncomingMessage } from 'node:http';
import { BlockList, isIP, isIPv6 } from 'node:net';
import type { Config } from '../config.ts';

/** Fonction de confiance commune à Fastify et au WebSocket : l'adresse est-elle celle d'un de nos proxys ? */
export function compileTrust(proxies: string[]): (address: string) => boolean {
  const list = new BlockList();
  for (const entry of proxies) {
    const [ip = '', bits] = entry.split('/');
    const family = isIP(ip);
    const prefix = bits === undefined ? NaN : Number(bits);
    if (!family || (bits !== undefined && !(Number.isInteger(prefix) && prefix >= 0 && prefix <= (family === 6 ? 128 : 32)))) {
      throw new Error(`TRUST_PROXY : « ${entry} » n'est ni une IP ni un CIDR`);
    }
    if (bits === undefined) list.addAddress(ip, family === 6 ? 'ipv6' : 'ipv4');
    else list.addSubnet(ip, prefix, family === 6 ? 'ipv6' : 'ipv4');
  }
  return (address) => {
    const ip = unmap(address);
    return isIP(ip) !== 0 && list.check(ip, isIPv6(ip) ? 'ipv6' : 'ipv4');
  };
}

/** Retire le dossier public (/jeu/api/me → /api/me). Marche aussi si le proxy l'a déjà retiré. */
export function withoutBase(url: string, base: string): string {
  if (!base || !url.startsWith(base)) return url;
  const rest = url.slice(base.length);
  return rest === '' ? '/' : rest.startsWith('/') ? rest : rest.startsWith('?') ? `/${rest}` : url;
}

/** ::ffff:10.0.0.1 (IPv4 vue par une prise IPv6) → 10.0.0.1 */
const unmap = (ip: string): string => ip.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');

/** IP du client d'une requête brute : on remonte X-Forwarded-For tant que l'adresse est un proxy de confiance. */
export function clientIp(req: IncomingMessage, trusted: (address: string) => boolean): string {
  const header = req.headers['x-forwarded-for'];
  const chain = (Array.isArray(header) ? header.join(',') : (header ?? '')).split(',').map((s) => s.trim()).filter(Boolean);
  let ip = req.socket.remoteAddress ?? '';
  while (chain.length && trusted(ip)) ip = chain.pop() ?? ip;
  return ip;
}

/** Clé de limite de débit : l'adresse IPv4, ou le /64 IPv6 (un abonné en a des milliards d'adresses). */
export function ipKey(address: string): string {
  const ip = unmap(address);
  if (!isIPv6(ip)) return ip;
  const [head = '', tail] = ip.split('%')[0]!.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '').toLowerCase()).join(':');
}

/** Réseau d'une clé rendue par `ipKey` : /24 en IPv4, /48 en IPv6, soit ses trois premiers groupes. */
export const networkKey = (key: string): string => key.split(/[.:]/).slice(0, 3).join('.');

/** Origine autorisée à ouvrir le WebSocket et à modifier : la nôtre, ou localhost en développement. */
export function originAllowed(origin: string | undefined, cfg: Pick<Config, 'origins' | 'allowLocalOrigins'>): boolean {
  if (!origin) return false;
  if (cfg.origins.includes(origin)) return true;
  return cfg.allowLocalOrigins && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin);
}

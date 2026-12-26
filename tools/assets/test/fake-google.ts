/** Faux Google local : jeton OAuth, Cloud Storage, lots, images en ligne et Lyria. Aucun appel ne sort de la machine. */
import { createVerify, generateKeyPairSync } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import type { Endpoints } from '../src/google.ts';
import { at, list, num, str } from '../src/json.ts';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
export const SECRET_PART = PEM.split('\n')[3] ?? '';
export const KEY_JSON = JSON.stringify({ type: 'service_account', project_id: 'projet-test', private_key_id: 'k1', private_key: PEM, client_email: 'images@projet-test.iam.gserviceaccount.com' });
export const KEY_B64 = Buffer.from(KEY_JSON).toString('base64');
export const BUCKET = 'projet-test-angle-mort';

const RATIO: Record<string, [number, number]> = { '1:1': [1024, 1024], '4:3': [1152, 864], '3:2': [1248, 832], '16:9': [1344, 756] };
export async function fakeImage(aspect: string, transparent: boolean, tint = 120): Promise<Buffer> {
  const [width, height] = RATIO[aspect] ?? [1024, 1024];
  if (!transparent) return sharp({ create: { width, height, channels: 3, background: { r: tint, g: 90, b: 60 } } }).jpeg().toBuffer();
  const body = await sharp({ create: { width: Math.round(width * 0.8), height: Math.round(height * 0.5), channels: 4, background: { r: tint, g: 40, b: 20, alpha: 1 } } }).png().toBuffer();
  return sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite([{ input: body, left: Math.round(width * 0.1), top: Math.round(height * 0.3) }]).png().toBuffer();
}
/** Deux secondes de trames MP3 vides à 128 kb/s, 44,1 kHz. */
export const fakeMp3 = (): Buffer => Buffer.concat(Array.from({ length: 77 }, () => { const f = Buffer.alloc(417); f.set([0xff, 0xfb, 0x90, 0x00]); return f; }));

interface Job { id: string; displayName: string; input: string; out: string; state: string; ok: number }
type Fault = { when: RegExp; status: number | 'drop' | 'cut'; after?: boolean; times: number; message?: string };

export class FakeGoogle {
  readonly objects = new Map<string, Buffer>();
  readonly jobs: Job[] = [];
  readonly calls: string[] = [];
  readonly ranges: string[] = [];
  readonly bodies: { path: string; body: unknown }[] = [];
  tokens = 0;
  goodToken = '';
  permissions = ['storage.objects.create', 'storage.objects.get', 'storage.objects.list'];
  /** Coupe le téléchargement d'un .jsonl après ce nombre d'octets, une fois par valeur. */
  cutAt: number[] = [];
  /** Prévenu à chaque appel, avant la réponse. */
  onCall: ((call: string) => void) | undefined;
  #faults: Fault[] = [];
  readonly #server = createServer((req, res) => { this.#handle(req, res).catch((e: unknown) => { res.statusCode = 599; res.end(String(e)); }); });
  endpoints: Endpoints = { token: '', storage: '', vertex: '' };

  async start(): Promise<this> {
    await new Promise<void>((r) => this.#server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${(this.#server.address() as AddressInfo).port}`;
    this.endpoints = { token: `${base}/token`, storage: base, vertex: base };
    return this;
  }
  stop(): Promise<void> { this.#server.closeAllConnections(); return new Promise((r) => this.#server.close(() => r())); }
  /** Prochain appel qui correspond : statut d'erreur, ou coupure. `after` = la demande est exécutée puis la réponse perdue. `cut` = exécutée, réponse 200 coupée au milieu du corps. */
  fail(when: RegExp, status: Fault['status'], o: { after?: boolean; times?: number; message?: string } = {}): void { this.#faults.push({ when, status, ...(o.message !== undefined && { message: o.message }), after: o.after || status === 'cut', times: o.times ?? 1 }); }
  count(re: RegExp): number { return this.calls.filter((c) => re.test(c)).length; }

  /**
   * Termine un lot : résultats mélangés, répartis sur deux fichiers, avec un doublon. `rewrite` change le texte de la demande
   * que Google recopie, `garble` abîme la ligne, `announced` est le nombre d'images que Google dit avoir faites.
   */
  async finish(id: string, o: { blocked?: (text: string) => boolean; drop?: (text: string) => boolean; rewrite?: (text: string) => string; garble?: (text: string) => boolean; announced?: number; state?: string } = {}): Promise<void> {
    const job = this.jobs.find((j) => j.id === id);
    if (!job) throw new Error(`lot inconnu ${id}`);
    const lines = (this.objects.get(job.input)?.toString('utf8') ?? '').trim().split('\n'), rows: string[] = [];
    for (const [i, line] of lines.entries()) {
      const request: unknown = at(JSON.parse(line), 'request'), text = str(list(request, 'contents', 0, 'parts').at(-1), 'text') ?? '';
      if (o.drop?.(text)) continue;
      const cfg = at(request, 'generationConfig', 'imageConfig'), transparent = str(cfg, 'background') === 'TRANSPARENT';
      const usageMetadata = { promptTokenCount: 400, candidatesTokenCount: 1120, thoughtsTokenCount: 800 };
      const response = o.blocked?.(text)
        ? { candidates: [{ finishReason: 'IMAGE_SAFETY' }], usageMetadata: { promptTokenCount: 400, thoughtsTokenCount: 100 } }
        : { candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ thought: true, inlineData: { mimeType: 'image/png', data: 'AAAA' } }, { inlineData: { mimeType: transparent ? 'image/png' : 'image/jpeg', data: (await fakeImage(str(cfg, 'aspectRatio') ?? '', transparent, 60 + (i % 180))).toString('base64') } }] } }], usageMetadata };
      const echo: unknown = o.rewrite ? { contents: [{ role: 'user', parts: [{ text: o.rewrite(text) }] }] } : request;
      const row = JSON.stringify({ status: '', processed_time: '2026-12-26T00:00:00Z', request: echo, response });
      rows.push(o.garble?.(text) ? row.slice(0, row.length >> 1) : row);
    }
    rows.reverse();
    const half = Math.ceil(rows.length / 2);
    this.objects.set(`${job.out}prediction-x/predictions_00001.jsonl`, Buffer.from(`${rows.slice(0, half).join('\n')}\n`));
    this.objects.set(`${job.out}prediction-x/predictions_00002.jsonl`, Buffer.from([...rows.slice(half), rows[0]].join('\n'))); // doublon, sans saut de ligne final
    job.state = o.state ?? 'JOB_STATE_SUCCEEDED';
    job.ok = o.announced ?? rows.length;
  }

  async #handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks), url = new URL(req.url ?? '/', 'http://x'), path = decodeURIComponent(url.pathname), call = `${req.method} ${path}`;
    this.calls.push(call);
    this.onCall?.(call);
    const fault = this.#faults.find((f) => f.when.test(call) && f.times > 0);
    if (fault) fault.times--;
    if (fault && !fault.after) {
      if (typeof fault.status !== 'number') { req.socket.destroy(); return; }
      return json(res, fault.status, { error: { code: fault.status, status: 'TEST_ERROR', message: fault.message ?? `panne ${fault.status}, Bearer ${this.goodToken}` } });
    }
    const send = (status: number, body: unknown): void => { if (fault?.status === 'cut') cutBody(res, body); else if (fault) req.socket.destroy(); else json(res, status, body); };

    if (path === '/token') {
      const jwt = new URLSearchParams(raw.toString()).get('assertion') ?? '', [h = '', c = '', s = ''] = jwt.split('.');
      const claims: unknown = JSON.parse(Buffer.from(c, 'base64url').toString());
      const good = createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, s, 'base64url');
      if (!good || str(claims, 'aud') !== 'https://oauth2.googleapis.com/token' || (num(claims, 'exp') ?? 0) - (num(claims, 'iat') ?? 0) !== 3600) return send(400, { error: 'invalid_grant', error_description: 'Invalid JWT Signature.' });
      this.goodToken = `ya29.jeton-${++this.tokens}`;
      return send(200, { access_token: this.goodToken, expires_in: 3599, token_type: 'Bearer' });
    }
    if (req.headers.authorization !== `Bearer ${this.goodToken}`) return send(401, { error: { code: 401, status: 'UNAUTHENTICATED', message: 'jeton refusé' } });

    const bucket = `/storage/v1/b/${BUCKET}`;
    if (path === `/upload${bucket}/o`) { this.objects.set(url.searchParams.get('name') ?? '', raw); return send(200, {}); }
    if (path === `${bucket}/iam/testPermissions`) return send(200, { permissions: url.searchParams.getAll('permissions').filter((p) => this.permissions.includes(p)) });
    if (path === `${bucket}/o`) {
      // Deux objets par page, pour éprouver la pagination.
      const all = [...this.objects.keys()].filter((k) => k.startsWith(url.searchParams.get('prefix') ?? '')).sort(), from = Number(url.searchParams.get('pageToken') ?? 0);
      return send(200, { items: all.slice(from, from + 2).map((name) => ({ name })), ...(from + 2 < all.length && { nextPageToken: String(from + 2) }) });
    }
    if (path.startsWith(`${bucket}/o/`)) return this.#download(req, res, path.slice(bucket.length + 3));

    const vertex = '/v1/projects/projet-test/locations/global/';
    if (!path.startsWith(vertex)) return send(404, { error: { code: 404, status: 'NOT_FOUND', message: path } });
    const rest = path.slice(vertex.length), body: unknown = raw.length ? JSON.parse(raw.toString()) : null;
    if (body) this.bodies.push({ path: rest, body });
    const view = (j: Job): object => ({ name: `projects/123/locations/global/batchPredictionJobs/${j.id}`, displayName: j.displayName, state: j.state, completionStats: { successfulCount: String(j.ok) } });
    if (rest === 'batchPredictionJobs' && req.method === 'POST') {
      const strip = (u: string | undefined): string => (u ?? '').replace(`gs://${BUCKET}/`, '');
      const job: Job = { id: String(9000 + this.jobs.length), displayName: str(body, 'displayName') ?? '', input: strip(str(body, 'inputConfig', 'gcsSource', 'uris', 0)), out: strip(str(body, 'outputConfig', 'gcsDestination', 'outputUriPrefix')), state: 'JOB_STATE_PENDING', ok: 0 };
      if (!this.objects.has(job.input)) return send(400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'entrée absente' } });
      this.jobs.push(job);
      return send(200, view(job));
    }
    if (rest === 'batchPredictionJobs') return send(200, { batchPredictionJobs: this.jobs.map(view) });
    const one = /^batchPredictionJobs\/(\d+)(:cancel)?$/.exec(rest), job = one && this.jobs.find((j) => j.id === one[1]);
    if (job) { if (one[2]) job.state = 'JOB_STATE_CANCELLED'; return send(200, one[2] ? {} : view(job)); }
    if (rest.endsWith(':countTokens')) return send(200, { totalTokens: 3 });
    if (rest.endsWith(':generateContent')) {
      const cfg = at(body, 'generationConfig', 'imageConfig'), up = str(cfg, 'task') === 'UPSCALE', transparent = str(cfg, 'background') === 'TRANSPARENT';
      const data = up ? await sharp({ create: { width: 2720, height: 1530, channels: 3, background: '#334455' } }).jpeg().toBuffer() : await fakeImage(str(cfg, 'aspectRatio') ?? '', transparent);
      return send(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ inlineData: { mimeType: transparent ? 'image/png' : 'image/jpeg', data: data.toString('base64') } }] } }], usageMetadata: { promptTokenCount: 1120, candidatesTokenCount: up ? 1680 : 1120 } });
    }
    // Comme le vrai service : réponse vide si l'en-tête de version manque.
    if (rest === 'interactions' && req.headers['api-revision'] !== '2026-05-20') return send(200, { status: 'completed', object: 'interaction' });
    if (rest === 'interactions') return send(200, { status: 'completed', steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: 'Un jazz feutré.' }] }, { type: 'model_output', content: [{ type: 'audio', mime_type: 'audio/mpeg', data: fakeMp3().toString('base64') }] }] });
    return send(404, { error: { code: 404, status: 'NOT_FOUND', message: rest } });
  }

  #download(req: IncomingMessage, res: ServerResponse, name: string): void {
    const data = this.objects.get(name);
    if (!data) return json(res, 404, { error: { code: 404, status: 'NOT_FOUND', message: name } });
    const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0);
    if (from) this.ranges.push(`${name}@${from}`);
    if (from >= data.length && from) { res.statusCode = 416; res.end(); return; }
    res.statusCode = from ? 206 : 200;
    res.setHeader('content-length', data.length - from);
    const cut = name.endsWith('.jsonl') ? this.cutAt.shift() : undefined;
    if (cut === undefined) { res.end(data.subarray(from)); return; }
    res.write(data.subarray(from, from + cut), () => setTimeout(() => res.destroy(), 20));
  }
}
function cutBody(res: ServerResponse, body: unknown): void {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(200, { 'content-type': 'application/json', 'content-length': data.length });
  res.write(data.subarray(0, data.length >> 1), () => setTimeout(() => res.destroy(), 20));
}
function json(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(body));
}

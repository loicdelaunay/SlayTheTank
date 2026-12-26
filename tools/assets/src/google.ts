import type { ServiceKey } from './auth.ts';
import { TokenSource } from './auth.ts';
import { AmbiguousError, HttpError, send, type Req, type Sleep } from './http.ts';
import { list, num, str } from './json.ts';

export const MODEL_IMAGE = 'gemini-nano-banana-3';
export const MODEL_MUSIC = 'lyria-3-pro-preview';

export interface Endpoints { token: string; storage: string; vertex: string }
export const GOOGLE: Endpoints = {
  token: 'https://oauth2.googleapis.com/token',
  storage: 'https://storage.googleapis.com',
  vertex: 'https://aiplatform.googleapis.com',
};

export interface BatchJob { id: string; state: string; ok: number; failed: number; error?: string }
const ENDED = new Set(['JOB_STATE_SUCCEEDED', 'JOB_STATE_PARTIALLY_SUCCEEDED', 'JOB_STATE_FAILED', 'JOB_STATE_CANCELLED', 'JOB_STATE_EXPIRED']);
export const jobEnded = (state: string): boolean => ENDED.has(state);

const JSON_TYPE = { 'content-type': 'application/json; charset=utf-8' };
/** fetch de Node coupe de lui-même après 300 s sans réponse. */
const GENERATE_MS = 290_000;

/** Client REST minimal : Cloud Storage et Vertex AI (point d'accès « global » seulement). */
export class Google {
  readonly project: string;
  readonly bucket: string;
  readonly #tokens: TokenSource;
  readonly #ep: Endpoints;
  readonly #sleep: Sleep;

  constructor(key: ServiceKey, bucket: string, ep: Endpoints, sleep: Sleep) {
    this.project = key.projectId; this.bucket = bucket; this.#ep = ep; this.#sleep = sleep;
    this.#tokens = new TokenSource(key, ep.token, GOOGLE.token, sleep);
  }

  /** Ne renvoie rien : le jeton ne sort pas de cette classe. */
  async authenticate(): Promise<void> { await this.#tokens.get(); }

  /**
   * Pour un appel `once`, seule AmbiguousError peut avoir coûté quelque chose : jeton introuvable ou 4xx,
   * Google n'a rien exécuté.
   */
  async #call<T>(url: string, req: Req, read: (res: Response) => Promise<T>): Promise<T> {
    for (let renewed = false; ; renewed = true) {
      const headers = { ...req.headers, authorization: `Bearer ${await this.#tokens.get()}` };
      try {
        return await send(url, { ...req, headers }, this.#sleep, read);
      } catch (e) {
        if (renewed || !(e instanceof HttpError) || e.status !== 401) throw e;
        this.#tokens.drop();
      }
    }
  }
  #json(url: string, req: Req = {}): Promise<unknown> { return this.#call<unknown>(url, req, (res) => res.json()); }

  // ─── Cloud Storage ──────────────────────────────────────────────────────────────────────────────
  uri(name: string): string { return `gs://${this.bucket}/${name}`; }
  #object(name: string): string { return `${this.#ep.storage}/storage/v1/b/${encodeURIComponent(this.bucket)}/o/${encodeURIComponent(name)}`; }

  /** Parmi les droits demandés, ceux que la clé possède vraiment sur le seau. 404 si le seau n'existe pas. */
  async bucketPermissions(wanted: string[]): Promise<string[]> {
    const q = wanted.map((p) => `permissions=${encodeURIComponent(p)}`).join('&');
    const body = await this.#json(`${this.#ep.storage}/storage/v1/b/${encodeURIComponent(this.bucket)}/iam/testPermissions?${q}`);
    return list(body, 'permissions').filter((p) => typeof p === 'string');
  }
  async upload(name: string, data: string | Uint8Array<ArrayBuffer>, type: string): Promise<void> {
    await this.#json(`${this.#ep.storage}/upload/storage/v1/b/${encodeURIComponent(this.bucket)}/o?uploadType=media&name=${encodeURIComponent(name)}`,
      { method: 'POST', headers: { 'content-type': type }, body: data, timeoutMs: 280_000 });
  }
  async listObjects(prefix: string): Promise<string[]> {
    const names: string[] = [];
    let page = '';
    do {
      const body = await this.#json(`${this.#ep.storage}/storage/v1/b/${encodeURIComponent(this.bucket)}/o?prefix=${encodeURIComponent(prefix)}&fields=${encodeURIComponent('items(name),nextPageToken')}${page && `&pageToken=${encodeURIComponent(page)}`}`);
      for (const it of list(body, 'items')) { const n = str(it, 'name'); if (n) names.push(n); }
      page = str(body, 'nextPageToken') ?? '';
    } while (page);
    return names;
  }
  async read(name: string): Promise<Buffer> {
    return Buffer.from(await this.#call(`${this.#object(name)}?alt=media`, { timeoutMs: 280_000 }, (res) => res.arrayBuffer()));
  }

  /** Lignes d'un gros fichier JSONL, une par une. Une coupure reprend au début de la ligne interrompue. */
  async *lines(name: string): AsyncGenerator<string> {
    let done = 0; // octets des lignes déjà rendues
    for (let failures = 0; ; ) {
      const before = done;
      try {
        const headers: Record<string, string> = done ? { range: `bytes=${done}-` } : {};
        const res = await this.#call(`${this.#object(name)}?alt=media`, { headers, timeoutMs: 900_000 }, (r) => Promise.resolve(r));
        if (done && res.status !== 206) throw new Error('reprise du téléchargement refusée');
        let parts: Uint8Array[] = [];
        for await (const chunk of res.body ?? []) {
          let rest: Uint8Array = chunk;
          for (let nl = rest.indexOf(10); nl >= 0; nl = rest.indexOf(10)) {
            const line = Buffer.concat([...parts, rest.subarray(0, nl)]);
            parts = []; rest = rest.subarray(nl + 1);
            yield line.toString('utf8');
            done += line.length + 1; // après le yield : une ligne n'est acquise qu'une fois traitée
          }
          if (rest.length) parts.push(rest);
        }
        if (parts.length) yield Buffer.concat(parts).toString('utf8');
        return;
      } catch (e) {
        if (e instanceof HttpError && e.status === 416) return; // tout était déjà lu
        if (e instanceof HttpError) throw e;
        failures = done > before ? 1 : failures + 1;
        if (failures > 5) throw e;
        await this.#sleep(1000 * 2 ** failures);
      }
    }
  }

  // ─── Vertex AI ──────────────────────────────────────────────────────────────────────────────────
  #vertex(path: string): string { return `${this.#ep.vertex}/v1/projects/${encodeURIComponent(this.project)}/locations/global/${path}`; }

  /** Appel gratuit, qui prouve que l'API est activée et le modèle accessible. */
  async countTokens(text: string): Promise<number> {
    const body = await this.#json(this.#vertex(`publishers/google/models/${MODEL_IMAGE}:countTokens`),
      { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text }] }] }) });
    return num(body, 'totalTokens') ?? 0;
  }
  async createBatch(o: { displayName: string; input: string; outputPrefix: string }): Promise<BatchJob> {
    return toJob(await this.#json(this.#vertex('batchPredictionJobs'), {
      method: 'POST', headers: JSON_TYPE, once: true,
      body: JSON.stringify({
        displayName: o.displayName, model: `publishers/google/models/${MODEL_IMAGE}`,
        inputConfig: { instancesFormat: 'jsonl', gcsSource: { uris: [this.uri(o.input)] } },
        outputConfig: { predictionsFormat: 'jsonl', gcsDestination: { outputUriPrefix: this.uri(o.outputPrefix) } },
      }),
    }));
  }
  async getBatch(id: string): Promise<BatchJob> { return toJob(await this.#json(this.#vertex(`batchPredictionJobs/${encodeURIComponent(id)}`))); }
  async cancelBatch(id: string): Promise<void> {
    await this.#json(this.#vertex(`batchPredictionJobs/${encodeURIComponent(id)}:cancel`), { method: 'POST', headers: JSON_TYPE, body: '{}' });
  }
  /** Retrouve un lot par son nom, pour savoir si un envoi interrompu est bien parti. */
  async findBatch(displayName: string): Promise<BatchJob | null> {
    const q = `filter=${encodeURIComponent(`display_name="${displayName}"`)}&pageSize=20`;
    const hit = list(await this.#json(this.#vertex(`batchPredictionJobs?${q}`)), 'batchPredictionJobs').find((j) => str(j, 'displayName') === displayName);
    return hit ? toJob(hit) : null;
  }
  async canListBatches(): Promise<void> { await this.#json(this.#vertex('batchPredictionJobs?pageSize=1')); }

  /** Image en ligne, tout de suite et au plein tarif. */
  generate(body: object): Promise<unknown> {
    return this.#json(this.#vertex(`publishers/google/models/${MODEL_IMAGE}:generateContent`),
      { method: 'POST', headers: JSON_TYPE, body: JSON.stringify(body), once: true, timeoutMs: GENERATE_MS });
  }
  /** Un morceau complet en MP3. */
  async compose(prompt: string): Promise<{ audio: Buffer; notes: string }> {
    const body = await this.#json(this.#vertex('interactions'), {
      // Sans cet en-tête, Google répond « completed » avec un contenu vide, et facture. Lyria n'accepte que store=false.
      method: 'POST', headers: { ...JSON_TYPE, 'api-revision': '2026-05-20' }, once: true, timeoutMs: GENERATE_MS,
      body: JSON.stringify({ model: MODEL_MUSIC, store: false, input: [{ type: 'user_input', content: [{ type: 'text', text: prompt }] }] }),
    });
    const content = list(body, 'steps').filter((s) => str(s, 'type') === 'model_output').flatMap((s) => list(s, 'content'));
    const notes = content.map((c) => str(c, 'text') ?? '').filter(Boolean).join('\n\n');
    const data = content.map((c) => (str(c, 'type') === 'audio' ? str(c, 'data') : undefined)).find(Boolean);
    if (!data) throw new AmbiguousError(`Lyria a répondu sans musique (état ${str(body, 'status') ?? 'inconnu'}) ${notes.slice(0, 200)}`.trim());
    return { audio: Buffer.from(data, 'base64'), notes };
  }
}

function toJob(raw: unknown): BatchJob {
  const id = str(raw, 'name')?.split('/').at(-1);
  if (!id) throw new AmbiguousError('réponse de Vertex sans identifiant de lot');
  const error = str(raw, 'error', 'message');
  return {
    id, state: str(raw, 'state') ?? 'JOB_STATE_UNSPECIFIED',
    ok: num(raw, 'completionStats', 'successfulCount') ?? 0, failed: num(raw, 'completionStats', 'failedCount') ?? 0,
    ...(error && { error }),
  };
}

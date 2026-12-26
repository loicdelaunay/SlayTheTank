/** Construction des requêtes d'image et lecture des réponses, communes au lot et à l'appel en ligne. */
import { createHash } from 'node:crypto';
import { promptOf, type Asset } from './catalog.ts';
import { list, num, str } from './json.ts';
import { REFERENCE_NOTE, SPECS } from './style.ts';

export interface RefPart { uri: string; mime: string }

export function imageRequest(a: Asset, n: number, refs: RefPart[]): object {
  const spec = SPECS[a.family];
  return {
    // `role` est obligatoire en lot. temperature, topP, topK et seed sont refusés par ce modèle.
    contents: [{ role: 'user', parts: [...refs.flatMap((r) => [{ fileData: { fileUri: r.uri, mimeType: r.mime } }, { text: REFERENCE_NOTE }]), { text: promptOf(a, n) }] }],
    generationConfig: {
      responseModalities: ['IMAGE'],
      thinkingConfig: { thinkingLevel: 'MEDIUM' },
      imageConfig: {
        aspectRatio: spec.aspect,
        ...(spec.cutout
          ? { background: 'TRANSPARENT', imageOutputOptions: { mimeType: 'image/png' } }
          : { imageOutputOptions: { mimeType: 'image/jpeg', compressionQuality: 95 } }),
      },
    },
  };
}

/** Empreinte des textes d'une requête. Les résultats d'un lot arrivent sans clé et dans le désordre : c'est elle qui les relie. */
export function requestKey(request: unknown): string {
  const texts = list(request, 'contents').flatMap((c) => list(c, 'parts')).map((p) => str(p, 'text')?.trim() ?? '').filter(Boolean);
  return createHash('sha256').update(texts.join('\n\n').replace(/\s+/g, ' ')).digest('hex');
}

export interface ImageResult { image?: { data: Buffer; ext: 'png' | 'jpg' } | { uri: string; ext: 'png' | 'jpg' }; error?: string; usage?: unknown }

const REASONS: Record<string, string> = {
  IMAGE_SAFETY: 'refusée par le filtre de sécurité', SAFETY: 'refusée par le filtre de sécurité', PROHIBITED_CONTENT: 'consigne refusée',
  IMAGE_PROHIBITED_CONTENT: 'image refusée', IMAGE_RECITATION: 'trop proche d’une image existante', RECITATION: 'trop proche d’un contenu existant', NO_IMAGE: 'aucune image produite',
};

export function readResponse(response: unknown): ImageResult {
  const usage = num(response, 'usageMetadata', 'promptTokenCount') === undefined ? {} : { usage: (response as { usageMetadata: unknown }).usageMetadata };
  const blocked = str(response, 'promptFeedback', 'blockReason'), candidate = list(response, 'candidates')[0], reason = str(candidate, 'finishReason');
  if (blocked) return { error: REASONS[blocked] ?? `consigne refusée (${blocked})`, ...usage };
  if (reason && reason !== 'STOP') return { error: REASONS[reason] ?? `arrêt ${reason}`, ...usage };
  for (const part of list(candidate, 'content', 'parts')) {
    if ((part as { thought?: unknown }).thought === true) continue;
    const mime = str(part, 'inlineData', 'mimeType') ?? str(part, 'fileData', 'mimeType'), ext = mime === 'image/png' ? 'png' : mime === 'image/jpeg' ? 'jpg' : null;
    if (!ext) continue;
    const data = str(part, 'inlineData', 'data'), uri = str(part, 'fileData', 'fileUri');
    if (data) return { image: { data: Buffer.from(data, 'base64'), ext }, ...usage };
    if (uri) return { image: { uri, ext }, ...usage };
  }
  return { error: 'réponse sans image', ...usage };
}

/** Une ligne du fichier de sortie d'un lot. */
export function readBatchLine(line: string): ({ key: string } & ImageResult) | null {
  let row: unknown;
  try { row = JSON.parse(line); } catch { return null; }
  const key = requestKey((row as { request?: unknown } | null)?.request);
  const status = str(row, 'status');
  if (status) return { key, error: status.slice(0, 200) };
  return { key, ...readResponse((row as { response?: unknown }).response) };
}

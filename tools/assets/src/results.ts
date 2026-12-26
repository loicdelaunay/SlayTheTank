/** Construction des requêtes d'image et lecture des réponses, communes au lot et à l'appel en ligne. */
import { createHash } from 'node:crypto';
import { promptOf, type Asset } from './catalog.ts';
import { at, list, num, str } from './json.ts';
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

export const textOf = (request: unknown): string => list(request, 'contents').flatMap((c) => list(c, 'parts')).map((p) => str(p, 'text')?.trim() ?? '').filter(Boolean).join('\n\n');
/**
 * Empreinte des textes d'une requête. Les résultats d'un lot arrivent sans clé et dans le désordre : c'est elle
 * qui les relie. Seuls les lettres et les chiffres comptent : un guillemet ou une espace changés en route ne coupent pas le lien.
 */
export const requestKey = (request: unknown): string =>
  createHash('sha256').update(textOf(request).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')).digest('hex');

export type Picture = { data: Buffer; ext: 'png' | 'jpg' } | { uri: string; ext: 'png' | 'jpg' };
export interface ImageResult { image?: Picture; error?: string; usage?: unknown }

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

/** Une ligne du fichier de sortie d'un lot. `free` : requête rejetée avant d'être exécutée, donc non facturée. */
export function readBatchLine(line: string): ({ key: string; text: string; free?: true } & ImageResult) | null {
  let row: unknown;
  try { row = JSON.parse(line); } catch { return null; }
  const request = at(row, 'request'), known = { key: requestKey(request), text: textOf(request) }, status = str(row, 'status');
  if (status) return { ...known, error: status.slice(0, 200), free: true };
  return { ...known, ...readResponse(at(row, 'response')) };
}

const BITRATES = { v1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], v2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
const FREQS = [44100, 48000, 32000];

/** Une boucle hors du morceau le couperait au premier passage. La durée affichée est arrondie : on tolère cet écart. */
export const loopFits = (loop: readonly [number, number], seconds: number): boolean => loop[0] < seconds && loop[1] <= seconds + 0.1;

/** Durée d'un MP3 (couche III), en additionnant ses trames. 0 si le fichier n'en contient aucune. */
export function mp3Seconds(b: Uint8Array): number {
  const byte = (i: number): number => b[i] ?? 0;
  let i = 0, seconds = 0;
  if (byte(0) === 0x49 && byte(1) === 0x44 && byte(2) === 0x33) i = 10 + ((byte(6) << 21) | (byte(7) << 14) | (byte(8) << 7) | byte(9)); // en-tête ID3v2
  while (i + 4 <= b.length) {
    const version = (byte(i + 1) >> 3) & 3, layer = (byte(i + 1) >> 1) & 3, rate = byte(i + 2) >> 4, freq = FREQS[(byte(i + 2) >> 2) & 3];
    if (byte(i) !== 0xff || byte(i + 1) >> 5 !== 7 || version === 1 || layer !== 1 || !freq) { i++; continue; }
    const v1 = version === 3, kbps = (v1 ? BITRATES.v1 : BITRATES.v2)[rate], hz = freq / (v1 ? 1 : version === 2 ? 2 : 4);
    if (!kbps) { i++; continue; }
    seconds += (v1 ? 1152 : 576) / hz;
    i += Math.floor(((v1 ? 144 : 72) * kbps * 1000) / hz) + ((byte(i + 2) >> 1) & 1);
  }
  return seconds;
}

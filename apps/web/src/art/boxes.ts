import type { CSSProperties } from 'react';
import type { TankId } from '@angle-mort/engine';

/** Boîte de maquette de chaque tank : couleur, flanc, lettrage et jauge. */
const BOX: Record<TankId, [box: string, side: string, ink: string, xp: string]> = {
  casemate: ['#d43f12', '#8c2605', '#fff', '#ffc91f'],
  billard: ['#1b7a4b', '#0e4c2e', '#fff', '#ffc91f'],
  rempart: ['#0b7285', '#064553', '#fff', '#ffc91f'],
  demonteur: ['#ffc91f', '#c98500', '#0b2c38', '#ff7a24'],
};
export function boxStyle(tank: TankId): CSSProperties {
  const [box, side, ink, xp] = BOX[tank];
  return { '--box': box, '--box-side': side, '--box-ink': ink, '--box-xp': xp } as CSSProperties;
}

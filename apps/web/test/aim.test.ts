import { describe, expect, it } from 'vitest';
import { aimChevrons, CHEVRONS } from '../src/combat/aimArrow.ts';
import { placePop } from '../src/combat/handLayout.ts';
import { anchorAt, within, type Box } from '../src/store/cursors.ts';
import { digitOf } from '../src/ui/optionKeys.tsx';

const box = (id: string, left: number, top: number, width: number, height: number): Box => ({ id, left, top, width, height });

describe('flèche de visée', () => {
  it('part de la carte, finit au pointeur, et sa pointe regarde la cible', () => {
    for (const to of [{ x: 900, y: 200 }, { x: 100, y: 250 }, { x: 510, y: 90 }]) {
      const k = aimChevrons({ x: 500, y: 700 }, to);
      expect(k).toHaveLength(CHEVRONS);
      expect(k[0]).toMatchObject({ x: 500, y: 700 });
      expect(k.at(-1)!.x).toBeCloseTo(to.x);
      expect(k.at(-1)!.y).toBeCloseTo(to.y);
      expect(Math.sign(k.at(-1)!.turn)).toBe(Math.sign(to.x - 500));
      expect(k.every((c) => Number.isFinite(c.turn))).toBe(true);
    }
  });
  it('supporte un pointeur posé sur la carte', () => {
    expect(aimChevrons({ x: 5, y: 5 }, { x: 5, y: 5 }).every((c) => Number.isFinite(c.x + c.y + c.turn))).toBe(true);
  });
});

describe('repère du curseur partagé', () => {
  const stage = box('stage', 0, 100, 1000, 500), foe = box('e:1', 700, 300, 200, 150);
  it('s’attache au tank survolé, et tombe au même endroit sur un écran plus petit', () => {
    const at = anchorAt(750, 375, [stage, foe])!;
    expect(at).toEqual({ on: 'e:1', x: 250, y: 500 });
    const small = box('e:1', 300, 80, 100, 60);
    expect([small.left + (small.width * at.x) / 1000, small.top + (small.height * at.y) / 1000]).toEqual([325, 110]);
  });
  it('se rabat sur le terrain loin des tanks', () => { expect(anchorAt(200, 350, [stage, foe])).toEqual({ on: 'stage', x: 200, y: 500 }); });
  it('sans terrain, prend le repère le plus proche ; sans repère, ne dit rien', () => {
    expect(anchorAt(140, 20, [box('n:a', 0, 0, 40, 40), box('n:b', 160, 0, 40, 40)])!.on).toBe('n:b');
    expect(anchorAt(140, 20, [])).toBeNull();
  });
  it('reste dans les bornes acceptées par le serveur', () => {
    const at = within(box('n:a', 0, 0, 1, 1), 99_999, -99_999);
    expect([at.x, at.y]).toEqual([9999, -9999]);
  });
});

describe('explications d’une carte', () => {
  const size = { x: 220, w: 800, h: 208, card: 150, big: 210 };
  it('se placent à droite, sinon à gauche, sinon au-dessus, toujours à l’écran', () => {
    expect(placePop(100, size, 1280, false)).toEqual({ x: 320, w: 250, above: false });
    const left = placePop(780, size, 1280, false);
    expect(left.x + left.w).toBeLessThan(780);
    const up = placePop(0, { ...size, x: 10, w: 370 }, 390, true);
    expect(up.above).toBe(true);
    expect(10 + up.x).toBeGreaterThanOrEqual(6);
    expect(10 + up.x + up.w).toBeLessThanOrEqual(384);
  });
  it('laissent voir l’ennemi tout proche quand on le demande', () => { expect(placePop(150, size, 1280, false, true).x).toBeLessThan(150); });
});

it('lit les chiffres sur tous les claviers', () => {
  expect(digitOf({ code: 'Digit1', key: '&' })).toBe(1); // AZERTY
  expect(digitOf({ code: 'Numpad0', key: '0' })).toBe(10);
  expect(digitOf({ code: 'KeyA', key: 'q' })).toBeNull();
});

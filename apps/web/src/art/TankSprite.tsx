import { memo, useId, useMemo, type CSSProperties } from 'react';
import type { TankLook } from '@angle-mort/engine';
import { assetImage } from './manifest.ts';
import { drawTank, groundArt, TANK_BOX } from './tank.ts';

interface Props {
  look: TankLook;
  /** Identifiant de l'image finale dans le manifeste, ex. « enemy/moustique ». */
  asset: string;
  /** Regarde à gauche (ennemis). */
  flip?: boolean;
  ground?: boolean;
  title?: string;
  className?: string;
  /** Dégâts visibles, de 0 (neuf) à 3 (au bord de la casse). Seulement sur une image. */
  wear?: number;
}

/** Tank : image générée si elle existe, sinon maquette procédurale. */
export const TankSprite = memo(function TankSprite({ look, asset, flip, ground, title, className, wear = 0 }: Props) {
  const uid = useId().replace(/[^a-z0-9]/gi, '');
  const img = assetImage(asset);
  // Les images d'ennemis regardent déjà à gauche, celles des tanks jouables à droite.
  const mirror = !!img && !!flip !== asset.startsWith('enemy/');
  const art = useMemo(() => (img ? null : drawTank(look, asset, uid, flip)), [img, look, asset, uid, flip]);
  const base = useMemo(() => (ground ? groundArt(asset, flip) : ''), [ground, asset, flip]);
  const box = `0 0 ${TANK_BOX.w} ${TANK_BOX.h}`;
  return (
    <span className={`tank ${mirror ? 'tank-flip' : ''} ${className ?? ''}`} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      {ground && <svg className="tank-ground" viewBox={box} dangerouslySetInnerHTML={{ __html: base }} />}
      <span className="tank-rig">{img
        ? <><img className="tank-body" src={img.src} width={img.w} height={img.h} alt="" draggable={false} />{wear > 0 && <span className={`wear wear-${wear}`} style={{ '--cut': `url("${img.src}")` } as CSSProperties} />}</>
        : <svg className="tank-body" viewBox={box} dangerouslySetInnerHTML={{ __html: art?.markup ?? '' }} />}</span>
    </span>
  );
});

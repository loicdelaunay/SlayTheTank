/** Tourelles posées à côté du tank, en plastique de récup : quatre silhouettes, dessinées dans le même esprit que les icônes. */
import type { ReactNode } from 'react';
import type { TurretKind } from '@angle-mort/engine';

const INK = '#0b2c38', o = { stroke: INK, strokeWidth: 2, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
const base = <><ellipse cx="30" cy="56" rx="23" ry="5" fill="#000" opacity=".35" /><path d="M14 54L20 40H40L46 54Z" fill="#8a7a55" {...o} /><path d="M20 47h20" stroke={INK} strokeWidth="1.400" /></>;
const TOP: Record<TurretKind, ReactNode> = {
  gatling: <><path d="M34 21h28v3H34zM34 26h30v3H34zM34 31h28v3H34z" fill="#c9ccc6" {...o} strokeWidth="1.500" /><path d="M56 19h4v17h-4z" fill="#5c6365" {...o} strokeWidth="1.500" /><path d="M14 18h22v22H14z" fill="#d43f12" {...o} /><circle cx="25" cy="29" r="6" fill="#ffc91f" {...o} strokeWidth="1.500" /></>,
  mortier: <><path d="M30 32L46 6L58 13L42 38Z" fill="#5c6365" {...o} /><path d="M44 5L60 14" stroke={INK} strokeWidth="5" strokeLinecap="round" /><path d="M16 26h26v15H16z" fill="#5b7a3a" {...o} /><circle cx="24" cy="33.500" r="3" fill="#dfe9c4" /></>,
  chalumeau: <><path d="M36 24h16l6 3v3l-6 3H36z" fill="#dba53a" {...o} /><path d="M58 28.500c5-6 9-1 12-3-1 6-6 8-12 3z" fill="#ff7a24" stroke="#d43f12" strokeWidth="1.500" /><path d="M14 16q12-6 24 0v25H14z" fill="#c22f1f" {...o} /><path d="M17 23h18" stroke="#fff" strokeWidth="2.500" opacity=".6" /></>,
  treuil: <><path d="M20 40V14L52 8" fill="none" stroke={INK} strokeWidth="7" strokeLinecap="round" /><path d="M20 40V14L52 8" fill="none" stroke="#ffc91f" strokeWidth="3.500" strokeLinecap="round" /><path d="M52 8v12" stroke={INK} strokeWidth="1.800" /><path d="M44 20h16v13H44z" fill="#8cc3cb" {...o} /><path d="M12 28h18v13H12z" fill="#0b7285" {...o} /></>,
};
export const TurretArt = ({ kind }: { kind: TurretKind }) => <svg viewBox="0 0 74 62" aria-hidden="true">{base}{TOP[kind]}</svg>;
/** Mine posée devant un ennemi. */
export const MineArt = () => <svg viewBox="0 0 30 20" aria-hidden="true"><ellipse cx="15" cy="15" rx="13" ry="4.500" fill="#000" opacity=".35" /><path d="M3 12c0-6 24-6 24 0v2c0 5-24 5-24 0z" fill="#5b7a3a" stroke={INK} strokeWidth="1.600" /><path d="M10 8L9 3M15 7V1.500M20 8l1-5" stroke={INK} strokeWidth="1.800" strokeLinecap="round" /><circle cx="15" cy="10" r="2.600" fill="#d43f12" stroke={INK} strokeWidth="1.200" /></svg>;

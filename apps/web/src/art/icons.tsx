/** Icônes maison, dessinées comme les repères d'une notice : contour encre, aplats francs. */
import type { ReactNode } from 'react';
import type { StatusId } from '@angle-mort/engine';

const INK = '#0b2c38';
const o = { stroke: INK, strokeWidth: 1.5, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };

const SHIELD = 'M12 .8L22 4V12C22 18 17.500 21.500 12 23.500C6.500 21.500 2 18 2 12V4Z';

const ICONS = {
  // ── valeurs de jeu ──
  heart: <><path d="M12 21.500C4.500 15.500 1.800 12 1.800 8.200C1.800 5 4.200 2.800 7 2.800C9.200 2.800 11 4 12 6C13 4 14.800 2.800 17 2.800C19.800 2.800 22.200 5 22.200 8.200C22.200 12 19.500 15.500 12 21.500Z" fill="#d43f12" {...o} /><path d="M5 8.400C5 6.800 6 5.800 7.400 5.800" fill="none" stroke="#f3f8f5" strokeWidth="1.500" strokeLinecap="round" /></>,
  armor: <><path d={SHIELD} fill="#0b7285" /><path d="M12 4L19 6.200V12C19 16.300 15.800 18.900 12 20.400Z" fill="#fff" opacity=".35" /><path d="M5.500 7.200h.01M18.500 7.200h.01M12 19.200h.01" stroke="#fff" strokeWidth="2" strokeLinecap="round" /></>,
  flank: <><path d={SHIELD} fill="#8cc3cb" stroke="#0b7285" strokeWidth="1.400" strokeDasharray="3 2" /><path d="M12 .8L22 4V12C22 18 17.500 21.500 12 23.500Z" fill="#0b7285" /></>,
  pen: <><path d="M14.500 .5h4.500v7h-4.500zM14.500 16.500h4.500v7h-4.500z" fill={INK} /><path d="M.5 8h11c5.500 0 9.500 2.200 12 4c-2.500 1.800 -6.500 4 -12 4h-11z" fill="#d43f12" /><path d="M4 8v8" stroke="#fff" strokeWidth="1.600" /></>,
  dmg: <><path d="M12 1l2.500 6 6-3-2.500 6 5.500 2-5.500 2 2.500 6-6-3-2.500 6-2.500-6-6 3 2.500-6-5.500-2 5.500-2L3.500 4l6 3z" fill="#ff7a24" stroke={INK} strokeWidth="1.300" strokeLinejoin="round" /><circle cx="12" cy="12" r="3.400" fill="#fffdf0" /></>,
  plating: <><path d="M2.500 5.500L20 3l1.500 15.500L4 21z" fill="#5b7a3a" {...o} /><path d="M4 7l15-2.200.3 3L4.300 10z" fill="#8fb05e" /><g fill="#dfe9c4" stroke="#33491c" strokeWidth=".7"><circle cx="6" cy="9" r="1.300" /><circle cx="17.600" cy="7.400" r="1.300" /><circle cx="6.900" cy="17.600" r="1.300" /><circle cx="18.500" cy="16" r="1.300" /></g></>,
  energy: <><path d="M4 10l2-2.500h12L20 10v9.500q0 3-3 3H7q-3 0-3-3z" fill="#ffc91f" {...o} /><path d="M6 1.500h12v6H6z" fill="#f3f8f5" {...o} /><path d="M9 3v3M12 3v3M15 3v3" stroke={INK} strokeWidth="1" /><path d="M7.500 12.500v6" stroke="#fff3c9" strokeWidth="2" strokeLinecap="round" /></>,
  part: <><path d="M12 1.500l9 5.200v10.600l-9 5.200-9-5.200V6.700z" fill="#d5822d" {...o} /><path d="M12 1.500l9 5.200-9 5.300-9-5.300z" fill="#f3b46c" /><circle cx="12" cy="12" r="4.200" fill="#f3f8f5" {...o} /></>,
  scrap: <><path d="M1.500 17.500L6 10l6.500 2.700-3.700 8.300z" fill="#c4835a" {...o} /><path d="M11 11l5.500-8.300L22 8.200 14.600 14z" fill="#c9ccc6" {...o} /><path d="M13 21.500l1.800-5.500 7.400 1-1.800 5.500z" fill="#9aa1a3" {...o} /></>,
  floor: <path d="M4 1.500v21M4 2.500h15l-4 4.700 4 4.800H4" fill="#ffc91f" {...o} />,
  cards: <><path d="M3 5l11-3 4.500 16-11 3z" fill="#f3f8f5" {...o} /><path d="M7 7h12.500v15H7z" fill="#fff" {...o} /><path d="M7 7h12.500v7.500H7z" fill="#d43f12" {...o} /></>,
  draw: <><path d="M3 15h18v6H3z" fill="#0b7285" {...o} /><path d="M4 9h17v6H4z" fill="#ffc91f" {...o} /><path d="M3 3h17v6H3z" fill="#c23a0f" {...o} /><path d="M6 6h5M7 12h5M6 18h5" stroke="#f3f8f5" strokeWidth="1.800" /></>,
  discard: <><path d="M2 9l4-5h16l-4 5z" fill="#7d5a34" {...o} /><path d="M2 9h16v12H2z" fill="#c89a5e" {...o} /><path d="M18 9l4-5v11l-4 6z" fill="#8a6638" {...o} /><path d="M5 13h8v4H5z" fill="#d43f12" /></>,
  exhaust: <><path d="M4 3l9 10M20 3l-9 10" stroke="#8a9193" strokeWidth="3.400" strokeLinecap="round" /><path d="M4 3l9 10M20 3l-9 10" stroke={INK} strokeWidth="1" strokeLinecap="round" /><circle cx="7" cy="18" r="4" fill="#d43f12" {...o} /><circle cx="17" cy="18" r="4" fill="#d43f12" {...o} /><circle cx="7" cy="18" r="1.400" fill="#f3f8f5" /><circle cx="17" cy="18" r="1.400" fill="#f3f8f5" /></>,
  brush: <><path d="M21.500 2.500c-5 2-9.500 6-11.500 9l2.700 2.700c3-2 7-6.500 8.800-11.700z" fill="#c22f1f" {...o} /><path d="M10 11.500L7.500 14l2.700 2.700 2.500-2.500z" fill="#c9ced0" {...o} /><path d="M7.500 14c-3 .5-3 4-6 7.500 4 .5 8.500-1 8.700-4.800z" fill="#ffc91f" {...o} /></>,
  // ── navigation, commandes ──
  gear: <><path d="M19.400 10.600L22 10.900v2.200l-2.600.3-.6 1.700 2 1.700-1.300 1.800-2.300-1.300-1.400 1.100.5 2.500-2.100.7-1-2.400h-1.900l-1 2.400-2.100-.7.500-2.500-1.400-1.100-2.300 1.300-1.300-1.800 2-1.700-.6-1.700-2.600-.3v-2.200l2.600-.3.600-1.700-2-1.700 1.300-1.800 2.300 1.300 1.400-1.100-.5-2.500 2.100-.7 1 2.400h1.900l1-2.400 2.100.7-.5 2.500 1.400 1.100 2.300-1.300 1.300 1.800-2 1.700z" fill="#c9ccc6" {...o} /><circle cx="12" cy="12" r="3" fill="#fff" {...o} /></>,
  map: <><path d="M2 5l6.500-2.500L15.500 5 22 2.500V19l-6.500 2.500L8.500 19 2 21.500z" fill="#f3f8f5" {...o} /><path d="M8.500 2.500V19M15.500 5v16.500" stroke={INK} strokeWidth="1.200" /><path d="M4.500 16c3-6 6 0 8-4s4-2 7-6" stroke="#d43f12" strokeWidth="1.800" fill="none" strokeDasharray="2.500 2" /></>,
  help: <><circle cx="12" cy="12" r="10" fill="#f3f8f5" {...o} /><path d="M8.800 9.200c.2-4 6.800-3.600 6.400.2-.3 2.300-3 2.400-3.200 5" fill="none" stroke={INK} strokeWidth="2.200" strokeLinecap="round" /><circle cx="12" cy="17.800" r="1.400" fill={INK} /></>,
  book: <><path d="M12 5C9 2.500 5 2.500 2 3.500v15c3-1 7-1 10 1.500 3-2.500 7-2.500 10-1.500v-15C19 2.500 15 2.500 12 5z" fill="#f3f8f5" {...o} /><path d="M12 5v15" stroke={INK} strokeWidth="1.300" /><path d="M5 8c1.500-.3 3-.3 4.300.3M5 12c1.500-.3 3-.3 4.300.3M14.700 8.300c1.300-.6 2.800-.6 4.300-.3" stroke="#0b7285" strokeWidth="1.300" fill="none" /></>,
  log: <><path d="M4 2h13l3 3v17H4z" fill="#f3f8f5" {...o} /><path d="M7.500 8h9M7.500 12h9M7.500 16h5" stroke={INK} strokeWidth="1.500" /></>,
  medal: <><path d="M7 1.500h10v7l-5 3.500-5-3.500z" fill="#0b7285" {...o} /><path d="M10.500 1.500h3V11h-3z" fill="#fff" /><circle cx="12" cy="16.500" r="6" fill="#ffc91f" {...o} /><path d="M12 13l1 2.200 2.300.2-1.800 1.600.6 2.300-2.100-1.200-2.100 1.200.6-2.300-1.800-1.600 2.300-.2z" fill={INK} /></>,
  users: <><circle cx="16.500" cy="7.500" r="3.400" fill="#8cc3cb" {...o} /><path d="M11 20c0-9 11-9 11 0z" fill="#8cc3cb" {...o} /><circle cx="8" cy="8.500" r="4" fill="#ffc91f" {...o} /><path d="M1.500 21.500c0-11 13-11 13 0z" fill="#ffc91f" {...o} /></>,
  user: <><circle cx="12" cy="7.500" r="5" fill="#ffc91f" {...o} /><path d="M2.500 22c0-13 19-13 19 0z" fill="#ffc91f" {...o} /></>,
  close: <path d="M5 5l14 14M19 5L5 19" stroke="currentColor" strokeWidth="3" strokeLinecap="square" />,
  check: <path d="M3.500 13l5.500 5.500L20.500 6" stroke="currentColor" strokeWidth="3.400" fill="none" strokeLinecap="square" />,
  back: <path d="M22 9.500H12V4L2 12l10 8v-5.500h10z" fill="#d43f12" {...o} />,
  next: <path d="M2 9.500h10V4l10 8-10 8v-5.500H2z" fill="#d43f12" {...o} />,
  link: <><path d="M9.500 14.500l5-5" stroke="currentColor" strokeWidth="2.400" /><path d="M11 7l3-3a4.300 4.300 0 0 1 6 6l-3 3M13 17l-3 3a4.300 4.300 0 0 1-6-6l3-3" fill="none" stroke="currentColor" strokeWidth="2.400" strokeLinecap="round" /></>,
  copy: <><path d="M8 7h13v15H8z" fill="#fff" {...o} /><path d="M3 2h13v5H8v10H3z" fill="#c9ccc6" {...o} /></>,
  clock: <><circle cx="12" cy="12" r="10" fill="#f3f8f5" {...o} /><path d="M12 5.500V12l4.500 3" fill="none" stroke="#d43f12" strokeWidth="2.200" strokeLinecap="round" /></>,
  lock: <><path d="M7 11V7a5 5 0 0 1 10 0v4" fill="none" stroke={INK} strokeWidth="2.600" /><path d="M4 10.500h16v11H4z" fill="#ffc91f" {...o} /><path d="M12 14.500v3.500" stroke={INK} strokeWidth="2.400" strokeLinecap="round" /></>,
  sound: <><path d="M2 9h5l6-6v18l-6-6H2z" fill="#c9ccc6" {...o} /><path d="M16 8.500c2 2 2 5 0 7M18.800 5.500c3.600 3.500 3.600 9.500 0 13" fill="none" stroke={INK} strokeWidth="1.900" strokeLinecap="round" /></>,
  logout: <><path d="M3 2h12v20H3z" fill="#c89a5e" {...o} /><circle cx="6.500" cy="12" r="1.300" fill={INK} /><path d="M11 10h5V6.500l6.500 5.500-6.500 5.500V14h-5z" fill="#d43f12" {...o} /></>,
  signal: <><path d="M2 4h20v12.500H11L5.500 22v-5.500H2z" fill="#f3f8f5" {...o} /><path d="M7 10.200h.01M12 10.200h.01M17 10.200h.01" stroke="#d43f12" strokeWidth="3" strokeLinecap="round" /></>,
  eye: <><path d="M1.500 12C6 4.500 18 4.500 22.500 12 18 19.500 6 19.500 1.500 12z" fill="#fff" {...o} /><circle cx="12" cy="12" r="3.700" fill="#0b7285" {...o} /></>,
  crown: <path d="M2.500 19L1.500 6l6 5L12 3l4.500 8 6-5-1 13z" fill="#ffc91f" {...o} />,
  plug: <><path d="M7 2v5M17 2v5" stroke={INK} strokeWidth="2.600" /><path d="M4 7h16v4a8 8 0 0 1-16 0z" fill="#c9ccc6" {...o} /><path d="M12 19v4" stroke={INK} strokeWidth="2.600" /></>,
  // ── salles de la carte ──
  combat: <><path d="M4 21L15 7.500l2 1.600L6 22.500z" fill="#dba53a" {...o} /><path d="M15 7.500C16 4.500 18.500 2 21.500 1.500 21.500 4.500 20 7.500 17 9.100z" fill="#d43f12" {...o} /><path d="M20 21L9 7.500 7 9.100 18 22.500z" fill="#dba53a" {...o} /><path d="M9 7.500C8 4.500 5.500 2 2.500 1.500 2.500 4.500 4 7.500 7 9.100z" fill="#d43f12" {...o} /></>,
  elite: <><path d="M12 1l3 6.300 7 .8-5.200 4.700 1.500 6.900L12 16.200l-6.300 3.500 1.500-6.900L2 8.100l7-.8z" fill="#d43f12" {...o} /><circle cx="12" cy="11" r="3" fill="#f3f8f5" {...o} /></>,
  rest: <><path d="M3 21.500h12" stroke={INK} strokeWidth="2.600" strokeLinecap="round" /><path d="M8 21L5.500 12 13 7" fill="none" stroke={INK} strokeWidth="2.200" strokeLinejoin="round" /><path d="M11 9.500L16 2l6 6.500z" fill="#3f8f72" {...o} /><path d="M14 13l-1.500 3M18 13v3.500M21.500 11.500l2 2.500" stroke="#ffc91f" strokeWidth="1.900" strokeLinecap="round" /></>,
  shop: <><path d="M2 12L12.500 1.500H22V11L11.500 21.500z" fill="#ffc91f" {...o} /><circle cx="17.500" cy="6" r="1.900" fill="#f3f8f5" {...o} /><path d="M7.500 12l4.500 4.500M10.500 9l4.500 4.500" stroke={INK} strokeWidth="1.600" /></>,
  event: <><path d="M3 3h18v18H3z" fill="#0b7285" {...o} /><path d="M8.600 9.400c.2-4.200 7-3.800 6.600.2-.3 2.400-3 2.400-3.200 4.600" fill="none" stroke="#fff" strokeWidth="2.400" strokeLinecap="round" /><circle cx="12" cy="17.600" r="1.500" fill="#fff" /></>,
  treasure: <><path d="M2 9.500L6 4h16l-4 5.500z" fill="#d07a71" {...o} /><path d="M2 9.500h16V21H2z" fill="#c23a0f" {...o} /><path d="M18 9.500L22 4v11.500L18 21z" fill="#0b3d28" {...o} /><path d="M5 12.500h10V18H5z" fill="#f3f8f5" /><path d="M10 13.200l.8 1.500 1.600.2-1.200 1.100.3 1.600-1.500-.8-1.500.8.3-1.600-1.200-1.100 1.600-.2z" fill="#ffc91f" /></>,
  boss: <><path d="M1 18.500a4 4 0 0 1 4-4h14a4 4 0 0 1 4 4l-3 3.500H4z" fill="#4b443b" {...o} /><path d="M2 14l2.500-4h14l4 4z" fill="#d43f12" {...o} /><path d="M5.500 10l1.500-6h7l3 4v2z" fill="#d43f12" {...o} /><path d="M15.500 5.500h8v2.600h-8z" fill="#d43f12" {...o} /><circle cx="7" cy="18.600" r="1.500" fill="#f3f8f5" /><circle cx="12" cy="18.600" r="1.500" fill="#f3f8f5" /><circle cx="17" cy="18.600" r="1.500" fill="#f3f8f5" /></>,
  // ── intentions ──
  buff: <><path d="M12 1.500l8.500 9H16V22H8V10.500H3.500z" fill="#5b7a3a" {...o} /></>,
  debuff: <><path d="M12 22.500l8.500-9H16V2H8v11.500H3.500z" fill="#7d4a86" {...o} /></>,
  summon: <><path d="M2 5h20v15H2z" fill="none" stroke="#7d8486" strokeWidth="3.400" strokeLinejoin="round" /><path d="M2 5h20v15H2z" fill="none" stroke={INK} strokeWidth=".8" /><path d="M7 15.500h10l-1.500-3H13V9h-3v3.500H8z" fill="#9aa1a3" {...o} /><path d="M12 5v4M12 15.500V20" stroke="#7d8486" strokeWidth="2.400" /></>,
  escape: <><path d="M1.500 9h9V4L20 12l-9.500 8v-5h-9z" fill="#c9ccc6" {...o} /><path d="M22 4v16" stroke={INK} strokeWidth="2.400" /></>,
  stunned: <><circle cx="12" cy="14" r="8" fill="#c9ccc6" {...o} /><path d="M9 12l3 3M12 12l-3 3M13.500 12l3 3M16.500 12l-3 3" stroke={INK} strokeWidth="1.300" /><path d="M3 5l2 1 1-2 1 2 2-1M14 3l2 1 1-2 1 2 2-1" stroke="#ffc91f" strokeWidth="1.700" fill="none" /></>,
  // ── facettes, postures ──
  face: <><path d="M4 3h9l7 9-7 9H4z" fill="#0b7285" {...o} /><path d="M13 3l7 9-7 9" fill="none" stroke="#ffc91f" strokeWidth="2.600" /></>,
  mobile: <><path d="M4 7a9 9 0 0 1 15-1M20 17a9 9 0 0 1-15 1" fill="none" stroke={INK} strokeWidth="2.600" /><path d="M20.500 1.500L20 8.500l-6-3zM3.500 22.500L4 15.500l6 3z" fill="#d43f12" stroke={INK} strokeWidth="1" strokeLinejoin="round" /></>,
  bounce: <><path d="M14 2l7 20" stroke="#0b7285" strokeWidth="4" strokeLinecap="round" /><path d="M2 5l13 6.500L5.500 18" fill="none" stroke="#d43f12" strokeWidth="2.400" /><path d="M2 20.500l2-6 4 4.500z" fill="#d43f12" /></>,
  through: <><path d="M9 1.500h6V9H9zM9 15h6v7.500H9z" fill="#0b7285" {...o} /><path d="M1 12h16" stroke="#d43f12" strokeWidth="2.600" /><path d="M23 12l-7-4.500v9z" fill="#d43f12" /></>,
  crossfire: <><path d="M2 3l12 9L2 21" fill="none" stroke="#d43f12" strokeWidth="2.400" /><circle cx="17" cy="12" r="5.400" fill="#ffc91f" {...o} /><path d="M17 4.500v15M9.500 12h15" stroke={INK} strokeWidth="1.300" /></>,
  aim: <><circle cx="12" cy="12" r="8.500" fill="none" stroke="#d43f12" strokeWidth="2.200" /><path d="M12 1v7M12 16v7M1 12h7M16 12h7" stroke={INK} strokeWidth="2" /><circle cx="12" cy="12" r="1.600" fill="#d43f12" /></>,
  mail: <><path d="M2 5h20v14H2z" fill="#f3f8f5" {...o} /><path d="M2 5l10 8L22 5" fill="none" {...o} /></>,
} satisfies Record<string, ReactNode>;

const STATUS: Record<StatusId, ReactNode> = {
  puissance: <><path d="M2 8h13c4 0 6 2.500 7.500 4-1.500 1.500-3.500 4-7.500 4H2z" fill="#d43f12" {...o} /><path d="M6 8v8M9.500 8v8" stroke="#f3f8f5" strokeWidth="1.600" /><path d="M4 4h5M4 20h5M12 3v4M10 5h4" stroke={INK} strokeWidth="1.700" strokeLinecap="round" /></>,
  calibrage: <><path d="M2 4h20v4H2zM4 8v11l4-3V8M12 8v8l5 3V8" fill="#c9ccc6" {...o} /><path d="M5 4v2M8 4v2.500M11 4v2M14 4v2.500M17 4v2" stroke={INK} strokeWidth="1" /></>,
  visee: <><circle cx="12" cy="12" r="9" fill="#cfe4ea" {...o} /><path d="M12 1.500v7M12 15.500v7M1.500 12h7M15.500 12h7" stroke="#d43f12" strokeWidth="1.900" /><circle cx="12" cy="12" r="2" fill="#d43f12" /></>,
  reactif: <><path d="M2 5h9v6H2zM13 5h9v6h-9zM2 13h9v6H2zM13 13h9v6h-9z" fill="#c4835a" {...o} /><path d="M12 7l1.800 3.300L17 12l-3.200 1.700L12 17l-1.800-3.300L7 12l3.200-1.700z" fill="#ffcf3d" {...o} /></>,
  fumigene: <><path d="M6 19a5 5 0 0 1-.5-9.900A6 6 0 0 1 16.500 7 5.500 5.500 0 1 1 18 19z" fill="#dfe1dd" {...o} /><path d="M8 14c1.500-1.500 3-1.500 4.500 0s3 1.500 4.500 0" fill="none" stroke="#8a9193" strokeWidth="1.600" strokeLinecap="round" /></>,
  reparation: <><path d="M20.500 6.500l-4 1.200-1.700-1.900L16.500 2a6 6 0 0 0-7 7.700L2 17.500 6 21.800l7.800-7.500a6 6 0 0 0 6.700-7.800z" fill="#5b9a5f" {...o} /></>,
  vernis: <><path d="M8 1.500h8v5H8z" fill={INK} /><path d="M6 6.500h12l1.500 5V22h-15V11.500z" fill="#cfe4ea" {...o} /><path d="M7 14h10v5H7z" fill="#f3f8f5" stroke={INK} strokeWidth="1" /><path d="M9 16.500h6" stroke="#d43f12" strokeWidth="1.800" /></>,
  soudure: <><path d="M1.500 22L11 12.500" stroke="#5c6365" strokeWidth="3" /><path d="M11 9l4 4 7-5.500L16.500 2z" fill="#ffc91f" {...o} /><path d="M2 16l1.500 2M7 21l-2-1M1 20h2" stroke="#ff7a24" strokeWidth="1.900" strokeLinecap="round" /></>,
  blocage: <><path d="M4 2h13v5H9v10h8v5H4z" fill="#9aa1a3" {...o} /><path d="M17 4.500h5M17 19.500h5" stroke={INK} strokeWidth="2" /><path d="M12 9.500h9v5h-9z" fill="#5b7a3a" {...o} /></>,
  fissure: <><path d={SHIELD} fill="#c9ccc6" {...o} /><path d="M13 1l-3 7 4 3-4 5 2 7" fill="none" stroke="#d43f12" strokeWidth="2.200" strokeLinejoin="bevel" /></>,
  enraye: <><path d="M1.500 8h12c4 0 6 2 7.500 4-1.500 2-3.500 4-7.500 4h-12z" fill="#dba53a" {...o} /><path d="M4 3l16 18" stroke="#d43f12" strokeWidth="3.200" strokeLinecap="round" /></>,
  dessoude: <><path d="M2 5l8-1 1 6-2 3 1 7-8 1z" fill="#5b7a3a" {...o} /><path d="M22 4l-7-1-1 7 2 3-2 6 8 2z" fill="#8fb05e" {...o} /></>,
  incendie: <><path d="M12 1c1 4.500 7.500 7 7.500 13.500a7.500 7.500 0 0 1-15 0C4.500 11 7 10 7.500 6.500 9.500 7.500 10 9 10.500 10 12 8 12.500 4.500 12 1z" fill="#d43f12" {...o} /><path d="M12.200 12c.8 2 3 3 3 5.300a3.200 3.200 0 0 1-6.400 0c0-2 2.400-3 3.400-5.300z" fill="#ffcf3d" /></>,
  dechenille: <><path d="M1.500 10h6v7h-6zM9 13h6v7H9z" fill="#4b443b" {...o} /><path d="M16.500 6h6v7h-6z" fill="#4b443b" {...o} transform="rotate(24 19 9)" /><circle cx="5" cy="5" r="3" fill="#c9ccc6" {...o} /></>,
  cadence: <><path d="M1 5h12v3H1zM1 10.500h15v3H1zM1 16h12v3H1z" fill="#dba53a" {...o} strokeWidth="1.200" /><path d="M13 4.500l5 2-5 2zM16 10l6 2-6 2zM13 15.500l5 2-5 2z" fill="#d43f12" stroke={INK} strokeWidth="1" strokeLinejoin="round" /></>,
  elan: <><path d="M10 3.500h6L22 12l-6 8.500h-6l5-8.500z" fill="#ffc91f" {...o} /><path d="M2 6h6M1 12h9M2 18h6" stroke="#d43f12" strokeWidth="2.600" strokeLinecap="round" /></>,
  breche: <><path d={SHIELD} fill="#5c6365" {...o} /><path d="M12 5.500l2 3.500 4-.5-2 3.500 2.500 3-4 .3L13 19l-2-3.300-4 .8 1.500-3.700L6 9.500l4 .2z" fill="#14100c" stroke="#ff7a24" strokeWidth="1.500" strokeLinejoin="round" /></>,
  mine: <><path d="M2 14c0-7 20-7 20 0v2.500c0 6-20 6-20 0z" fill="#5b7a3a" {...o} /><path d="M7 8.500L5.500 3M12 7.500V1.500M17 8.500L18.500 3" stroke={INK} strokeWidth="2" strokeLinecap="round" /><circle cx="12" cy="13" r="3" fill="#d43f12" {...o} strokeWidth="1.200" /></>,
  aveugle: <><path d="M1.500 12C6 4.500 18 4.500 22.500 12 18 19.500 6 19.500 1.500 12z" fill="#fff" {...o} /><circle cx="12" cy="12" r="3.700" fill="#8a9193" {...o} /><path d="M3 20.500L21 3.500" stroke="#d43f12" strokeWidth="3.200" strokeLinecap="round" /></>,
};

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 20, title, className }: { name: IconName; size?: number | string; title?: string; className?: string }) {
  return <svg className={`icon ${className ?? ''}`} width={size} height={size} viewBox="0 0 24 24" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>{ICONS[name]}</svg>;
}
export function StatusIcon({ id, size = 20 }: { id: StatusId; size?: number | string }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">{STATUS[id]}</svg>;
}
export const NEGATIVE: ReadonlySet<StatusId> = new Set<StatusId>(['fissure', 'enraye', 'dessoude', 'incendie', 'dechenille', 'aveugle', 'breche', 'mine']);

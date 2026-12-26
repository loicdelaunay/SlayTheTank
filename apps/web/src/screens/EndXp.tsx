/** Expérience gagnée en fin de partie : le détail, la règle qui se remplit, puis les nouvelles pièces une par une. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CARDS, levelForXp, TANKS, XP, type TankId } from '@angle-mort/engine';
import type { HistoryRun, RunProgress } from '@angle-mort/server/protocol';
import { Icon } from '../art/icons.tsx';
import { sfx } from '../audio/audio.ts';
import { useI18n, type I18n } from '../i18n/index.ts';
import { nextStep, piecesOf, reveals, xpAfterRun, xpLines, type Piece, type Reveal, type XpLine } from '../progress.ts';
import { useSession } from '../store/session.ts';
import { motionReduced } from '../store/settings.ts';
import { Card, CardGlossary } from '../ui/Card.tsx';
import { ItemInfo } from '../ui/Item.tsx';
import { Btn, Modal, Sheet } from '../ui/kit.tsx';
import { LevelLine, LevelTag, XpToGo } from '../ui/level.tsx';
import { forAll, LockedCard, PieceKind, pieceName, PiecePic, PieceTile, PieceZoom } from '../ui/Piece.tsx';
import { TierMedal, useTierText } from '../ui/Tiers.tsx';
import { Workshop } from '../ui/Workshop.tsx';

/** Rythme de l'annonce, en ms. */
const PACE = { start: 500, line: 280, perLevel: 900, minBar: 900, maxBar: 3600, settle: 450 } as const;
/** Une partie déjà racontée dans cet onglet (page rechargée) s'affiche directement au complet. */
const SEEN = 'angle-mort-told';
const told = (id: string): boolean => { try { return sessionStorage.getItem(SEEN) === id; } catch { return false; } };
const markTold = (id: string): void => { try { sessionStorage.setItem(SEEN, id); } catch { /* stockage refusé : on rejouera l'annonce */ } };

const lineText = (x: XpLine, { t }: I18n): string => x.key === 'bonus' ? t('end.x.bonus', { n: x.n, pct: x.n * XP.perDifficultyPct }) : t(`end.x.${x.key}`, { n: x.n });

/** Déroulé de l'annonce : `rows` lignes montrées, puis `xp` monte jusqu'au total. `finish` va droit au résultat. */
function useTelling(lines: number, p: RunProgress, instant: boolean): { rows: number; xp: number; done: boolean; finish: () => void } {
  const [rows, setRows] = useState(instant ? lines : 0), [xp, setXp] = useState(instant ? p.xpAfter : p.xpBefore), [done, setDone] = useState(instant);
  const finish = useRef<() => void>(() => undefined);
  useEffect(() => {
    if (instant) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    let frame = 0, over = false;
    const stop = (): void => { over = true; timers.forEach(clearTimeout); cancelAnimationFrame(frame); };
    const end = (): void => { if (over) return; stop(); setRows(lines); setXp(p.xpAfter); setDone(true); };
    finish.current = end;
    for (let i = 1; i <= lines; i++) timers.push(setTimeout(() => { setRows(i); sfx('coin'); }, PACE.start + i * PACE.line));
    timers.push(setTimeout(() => {
      const ms = Math.min(PACE.maxBar, Math.max(PACE.minBar, (levelForXp(p.xpAfter) - levelForXp(p.xpBefore)) * PACE.perLevel)), from = performance.now();
      let level = levelForXp(p.xpBefore);
      const tick = (now: number): void => {
        const k = Math.min(1, Math.max(0, (now - from) / ms)), at = Math.round(p.xpBefore + (p.xpAfter - p.xpBefore) * (1 - (1 - k) ** 2));
        setXp(at);
        if (levelForXp(at) > level) { level = levelForXp(at); sfx('buff'); }
        if (k < 1) frame = requestAnimationFrame(tick); else timers.push(setTimeout(end, PACE.settle));
      };
      frame = requestAnimationFrame(tick);
    }, PACE.start + (lines + 1) * PACE.line));
    return stop;
  }, [lines, p, instant]);
  return { rows, xp, done, finish: () => finish.current() };
}

export function XpReport({ run, progress, unlocked }: { run: HistoryRun; progress: RunProgress; unlocked?: number | undefined }) {
  // Le serveur peut renvoyer le même résultat après une coupure : l'annonce ne repart pas de zéro.
  const [p] = useState(progress);
  const i18n = useI18n(), { t, l, lang } = i18n, gained = p.xpAfter - p.xpBefore;
  const lines = useMemo(() => (gained > 0 ? xpLines(run, gained) ?? [] : []), [run, gained]), news = useMemo(() => reveals(p, unlocked), [p, unlocked]);
  const [again] = useState(() => told(run.id)), [instant] = useState(() => again || motionReduced() || gained <= 0);
  const { rows, xp, done, finish } = useTelling(lines.length, p, instant);
  const [show, setShow] = useState(false), [open, setOpen] = useState<Piece | null>(null), [bench, setBench] = useState(false);
  useEffect(() => { if (!done) return; markTold(run.id); if (!again && news.length) setShow(true); }, [done, again, news, run.id]);
  const mine = xpAfterRun(useSession((s) => s.me?.xp), p), next = nextStep(p.tank, p.xpAfter), pieces = news.flatMap((r) => (r.kind === 'piece' ? [r] : [])), up = levelForXp(xp) - levelForXp(p.xpBefore);
  return (
    <Sheet as="section" className={`end-xp ${done ? '' : 'telling'}`} onClick={done ? undefined : finish}>
      <h2>{t('end.xp')}<b className="xp-gain">{t('end.gain', { n: gained.toLocaleString(lang) })}</b></h2>
      {gained <= 0 ? <p>{t('end.noXp')}</p> : lines.length > 0 && <dl className="xp-lines">{lines.map((x, i) => <div key={x.key} className={i < rows ? '' : 'later'}><dt>{lineText(x, i18n)}</dt><dd className="wide">+{x.xp.toLocaleString(lang)}</dd></div>)}</dl>}
      <div className="end-lvl"><LevelLine xp={xp} from={p.xpBefore} />{up > 0 && <p className="lvl-up" key={up}><Icon name="crown" size={22} />{t('end.levelUp', { n: levelForXp(xp), tank: l(TANKS[p.tank].name) })}</p>}</div>
      {done && unlocked !== undefined && <p className="end-unlock"><Icon name="medal" size={26} />{t('end.unlocked', { n: unlocked, tank: l(TANKS[p.tank].name) })}</p>}
      {done && pieces.length > 0 && <div className="strip-next"><h3>{t('end.newParts', { n: pieces.length })}</h3><div className="rung-in wrap">{pieces.map((r) => <PieceTile key={r.piece.id} piece={r.piece} onOpen={setOpen} />)}</div></div>}
      {done && pieces.length === 0 && next && <div className="strip-next"><h3>{t('xp.next', { n: next.level })}</h3><div className="rung-in">{piecesOf(next).map((x) => <PieceTile key={x.id} piece={x} lock={{ tank: p.tank, level: next.level }} onOpen={setOpen} />)}</div></div>}
      {done && <div className="end-more"><p>{next ? <XpToGo xp={p.xpAfter} level={next.level} tank={p.tank} /> : t('bench.complete')}</p><Btn small icon="brush" onClick={() => setBench(true)}>{t('bench.open')}</Btn></div>}
      {!done && <button type="button" className="sr" onClick={finish}>{t('reveal.skip')}</button>}
      {show && <RevealShow items={news} tank={p.tank} onClose={() => setShow(false)} />}
      {open && <PieceZoom piece={open} xp={mine} onClose={() => setOpen(null)} />}
      {bench && <Workshop tank={p.tank} xp={mine} onClose={() => setBench(false)} />}
    </Sheet>
  );
}

/** Les nouveautés, une par une : la pièce grise passe au pinceau. Un clic avance, « Passer » ferme tout. */
export function RevealShow({ items, tank, onClose }: { items: Reveal[]; tank: TankId; onClose: () => void }) {
  const i18n = useI18n(), { t, l } = i18n, tier = useTierText();
  const [i, setI] = useState(0), it = items[i], last = i === items.length - 1;
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => { sfx(it?.kind === 'tier' ? 'relic' : 'paint'); }, [it]);
  useEffect(() => foot.current?.querySelector<HTMLElement>('.btn-red')?.focus(), []);
  if (!it) return null;
  const next = (): void => { if (last) onClose(); else setI(i + 1); };
  const name = l(TANKS[tank].name);
  return (
    <Modal title={it.kind === 'tier' ? t('reveal.tier', { n: it.tier - 1 }) : t('reveal.piece', { n: it.level, tank: name })} onClose={onClose} className="reveal">
      <div className="reveal-in" key={i} onClick={(e) => { if (!(e.target as Element).closest('button, a')) next(); }}>
        {it.kind === 'tier' ? <>
          <div className="reveal-pic reveal-tier"><TierMedal n={it.tier - 1} /></div>
          <div className="reveal-text"><h3>{t('end.unlocked', { n: it.tier, tank: name })}</h3><p>{tier(it.tier)}</p><p className="tier-xp">{t('tier.xp', { n: it.tier * XP.perDifficultyPct })}</p></div>
        </> : <>
          <div className="reveal-pic">
            {it.piece.kind === 'card' && CARDS[it.piece.id] ? <><Card card={{ id: it.piece.id, up: false }} className="paint-in" /><LockedCard id={it.piece.id} lock={{ tank, level: it.level }} named className="paint-out" /></>
              : <span className="reveal-relic"><span className="paint-in"><PiecePic piece={it.piece} painted /></span><span className="paint-out"><PiecePic piece={it.piece} painted={false} /></span></span>}
            <span className="paint-brush" aria-hidden="true"><Icon name="brush" size="100%" /></span>
          </div>
          <div className="reveal-text">{it.piece.kind === 'card' ? <><h3>{pieceName(it.piece, i18n)}</h3><PieceKind piece={it.piece} /><CardGlossary card={{ id: it.piece.id, up: false }} /></> : <ItemInfo kind="relic" id={it.piece.id} />}
            <p className="note">{forAll(it.piece) ? t('reveal.all') : t('reveal.from', { tank: name })}</p></div>
        </>}
      </div>
      <div className="row-end reveal-do" ref={foot}>{items.length > 1 && <span className="reveal-n"><LevelTag n={i + 1} />{t('reveal.of', { n: items.length })}</span>}{!last && <Btn kind="plain" onClick={onClose}>{t('reveal.skip')}</Btn>}<Btn kind="red" onClick={next}>{t(last ? 'room.continue' : 'reveal.next')}</Btn></div>
    </Modal>
  );
}

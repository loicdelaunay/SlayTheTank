/** Atelier d'un tank : sa piste de niveaux, grappe après grappe. */
import { useRef, useState } from 'react';
import { CARDS, levelProgress, LEVEL_XP, MAX_TANK_LEVEL, TANK_IDS, TANKS, TRACKS, type TankId, type TankXp } from '@angle-mort/engine';
import { BOX } from '../art/boxes.ts';
import { Icon } from '../art/icons.tsx';
import { TankSprite } from '../art/TankSprite.tsx';
import { sfx } from '../audio/audio.ts';
import { useI18n } from '../i18n/index.ts';
import { isNamed, nextStep, paintedCount, piecesOf, xpOf, type Piece } from '../progress.ts';
import { motionReduced } from '../store/settings.ts';
import { Btn, Choice, Modal } from './kit.tsx';
import { LevelLine, XpToGo } from './level.tsx';
import { PieceTile, PieceZoom } from './Piece.tsx';

/** Ce que contient la boîte dès le premier niveau : l'artefact et les deux cartes propres au tank. */
const baseKit = (tank: TankId): Piece[] => {
  const { deck, relic } = TANKS[tank];
  return [...[...new Set(deck)].filter((id) => CARDS[id] && deck.indexOf(id) === deck.lastIndexOf(id)).map((id): Piece => ({ kind: 'card', id })), { kind: 'relic', id: relic }];
};

export function Workshop({ tank: first, xp, onClose }: { tank: TankId; xp: TankXp | undefined; onClose: () => void }) {
  const { t, l, lang } = useI18n(), [tank, setTank] = useState(first), [open, setOpen] = useState<Piece | null>(null);
  const track = useRef<HTMLOListElement>(null), have = xpOf(xp, tank), { level, need, have: into } = levelProgress(have), count = paintedCount(tank, have), next = nextStep(tank, have);
  const rungs = [{ level: 1, pieces: baseKit(tank) }, ...TRACKS[tank].map((s) => ({ level: s.level, pieces: piecesOf(s) }))];
  const jump = (n: number): void => { sfx('click'); track.current?.querySelector(`[data-level="${n}"]`)?.scrollIntoView({ block: 'center', behavior: motionReduced() ? 'auto' : 'smooth' }); };
  return (
    <Modal wide title={t('bench.title')} onClose={onClose} className="bench">
      <Choice hideLabel label={t('garage.pick')} value={tank} onChange={setTank} options={TANK_IDS.map((id) => ({ value: id, label: <span className="bench-tab">{l(TANKS[id].name)}<b aria-hidden="true">{levelProgress(xpOf(xp, id)).level}</b></span>, aria: `${l(TANKS[id].name)}, ${t('xp.level', { n: levelProgress(xpOf(xp, id)).level })}` }))} />
      <section className="bench-hero" key={tank}>
        <span className="bench-box" style={{ '--box': BOX[tank] } as React.CSSProperties}><TankSprite look={TANKS[tank].look} asset={`tank/${tank}`} ground /></span>
        <div className="bench-sum"><LevelLine xp={have} />
          <ol className="rail" style={{ '--done': (level - 1 + (need ? into / need : 0)) / (MAX_TANK_LEVEL - 1) } as React.CSSProperties}>
            {rungs.map((r) => <li key={r.level}><button type="button" className={r.level <= level ? 'done' : r.level === level + 1 ? 'next' : ''} aria-label={t('bench.see', { n: r.level })} onClick={() => jump(r.level)}><span>{r.level}</span></button></li>)}
          </ol>
          <p>{next ? <XpToGo xp={have} level={next.level} tank={tank} /> : t('bench.complete')} {t('bench.count', { n: count.done, max: count.all })}</p>
        </div>
      </section>
      <p className="note">{t('bench.intro')}</p>
      <ol className="track" ref={track}>
        {rungs.map((r) => {
          const done = r.level <= level, state = done ? 'done' : r.level === level + 1 ? 'next' : 'far';
          return (
            <li key={`${tank}${r.level}`} data-level={r.level} className={`rung ${state}`}>
              <header><span className="lvl wide" aria-hidden="true">{r.level}</span><h3 className={r.level === 1 ? '' : 'sr'}>{r.level === 1 ? t('bench.base') : t('xp.level', { n: r.level })}</h3>
                {r.level > 1 && <span className="rung-at">{done ? <><Icon name="brush" size={18} />{t('bench.painted')}</> : state === 'next' ? t('bench.left', { n: ((LEVEL_XP[r.level - 1] ?? 0) - have).toLocaleString(lang) }) : <><Icon name="lock" size={16} />{t('bench.at', { n: (LEVEL_XP[r.level - 1] ?? 0).toLocaleString(lang) })}</>}</span>}</header>
              <div className="rung-in">{r.pieces.map((p) => { const lock = done ? undefined : { tank, level: r.level }; return <PieceTile key={p.id} piece={p} lock={lock} named={!lock || isNamed(lock, have)} onOpen={setOpen} />; })}</div>
            </li>
          );
        })}
      </ol>
      {open && <PieceZoom piece={open} xp={xp} onClose={() => setOpen(null)} />}
    </Modal>
  );
}

/** Bandeau du garage : niveau du tank, prochaines pièces, porte de l'atelier. */
export function LevelStrip({ tank, xp }: { tank: TankId; xp: TankXp | undefined }) {
  const { t } = useI18n(), have = xpOf(xp, tank), next = nextStep(tank, have);
  const [open, setOpen] = useState(false), [piece, setPiece] = useState<Piece | null>(null);
  return (
    <div className="strip">
      <div className="strip-lvl"><LevelLine xp={have} /><p>{next ? <XpToGo xp={have} level={next.level} tank={tank} /> : t('bench.complete')}</p></div>
      {next && <div className="strip-next"><h3>{t('xp.next', { n: next.level })}</h3><div className="rung-in">{piecesOf(next).map((p) => <PieceTile key={p.id} piece={p} lock={{ tank, level: next.level }} onOpen={setPiece} />)}</div></div>}
      <Btn icon="brush" onClick={() => setOpen(true)}>{t('bench.open')}</Btn>
      {open && <Workshop tank={tank} xp={xp} onClose={() => setOpen(false)} />}
      {piece && <PieceZoom piece={piece} xp={xp} onClose={() => setPiece(null)} />}
    </div>
  );
}

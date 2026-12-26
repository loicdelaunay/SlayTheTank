import { useMemo } from 'react';
import { CARDS, POTIONS, RELICS, STATUSES, TANKS, type GameEvent, type RunView } from '@angle-mort/engine';
import { useI18n, type I18n } from '../i18n/index.ts';
import { useGame } from '../store/game.ts';
import { Modal } from '../ui/kit.tsx';
import { enemyName, moveName } from './names.ts';

type Name = (unit: string) => string;
type Move = (unit: string, move: string) => string;
/** Phrase du journal, ou null si l'événement n'apporte rien au lecteur. */
export function logLine(ev: GameEvent, { t, l }: I18n, name: Name, move: Move): string | null {
  switch (ev.e) {
    case 'cardPlayed': return t(ev.target ? 'log.cardOn' : 'log.card', { who: name(`p:${ev.player}`), card: l(CARDS[ev.card.id]?.name), to: ev.target ? name(ev.target) : '' });
    case 'potionUsed': return t('log.card', { who: name(`p:${ev.player}`), card: l(POTIONS[ev.id]?.name) });
    case 'enemyMove': { const what = move(ev.unit, ev.move); return t(what ? 'log.move' : 'log.act', { who: name(ev.unit), move: what }); }
    case 'shot': return ev.segments.map((s) => t(s.result === 'pierce' ? 'log.pierce' : 'log.ricochet', { who: name(s.from), to: name(s.to), pen: s.pen, armor: s.armor, n: s.chance, dmg: s.dmg, side: t(s.facing === 'flank' ? 'combat.flank' : 'combat.front') }) + (s.absorbed ? ` ${t('log.absorbed', { n: s.absorbed })}` : '') + (s.kill ? ` ${t('log.kill', { who: name(s.to) })}` : '')).join('\n');
    case 'damage': return t('log.damage', { who: name(ev.unit), n: ev.n });
    case 'heal': return t('log.heal', { who: name(ev.unit), n: ev.n });
    case 'plating': return ev.n > 0 ? t('log.plating', { who: name(ev.unit), n: ev.n }) : null;
    case 'armor': return ev.reason === 'expire' ? null : t('log.armor', { who: name(ev.unit), n: ev.n > 0 ? `+${ev.n}` : ev.n });
    case 'status': return ev.n > 0 ? t('log.status', { who: name(ev.unit), what: l(STATUSES[ev.id].name), n: ev.n }) : null;
    case 'blockedByVernis': return t('log.varnish', { who: name(ev.unit), what: l(STATUSES[ev.id].name) });
    case 'relicTrigger': return RELICS[ev.id] ? t('log.relic', { who: name(`p:${ev.player}`), what: l(RELICS[ev.id]?.name) }) : null;
    case 'overdrive': return t('log.overdrive');
    case 'summon': return t('log.summon', { who: name(ev.unit) });
    case 'escape': return t('log.escape', { who: name(ev.unit) });
    default: return null;
  }
}

export function CombatLog({ view, onClose }: { view: RunView; onClose: () => void }) {
  const i18n = useI18n(), { t, l } = i18n;
  const log = useGame((s) => s.log), defs = useGame((s) => s.unitDefs);
  const turns = useMemo(() => {
    const name: Name = (id) => {
      if (id.startsWith('p:')) { const p = view.players.find((x) => `p:${x.id}` === id); return p ? (view.players.length > 1 ? p.name : l(TANKS[p.tank].name)) : ''; }
      return enemyName(defs, id, l) || t('log.enemy');
    };
    const move: Move = (id, m) => moveName(defs[id], m, l);
    const out: { turn: number; lines: { key: number; text: string }[] }[] = [];
    for (const { key, turn, ev } of log) {
      const text = logLine(ev, i18n, name, move);
      if (!text) continue;
      const last = out.at(-1);
      if (last?.turn === turn) last.lines.push({ key, text }); else out.push({ turn, lines: [{ key, text }] });
    }
    return out.reverse();
  }, [log, defs, i18n, view]);
  return (
    <Modal title={t('combat.log')} onClose={onClose} className="log">
      {turns.length === 0 && <p>{t('log.empty')}</p>}
      {turns.map((g, i) => <section key={i}><h3>{t('combat.turnN', { n: g.turn })}</h3><ol>{g.lines.map((x) => <li key={x.key}>{x.text}</li>)}</ol></section>)}
    </Modal>
  );
}

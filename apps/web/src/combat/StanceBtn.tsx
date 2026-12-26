import { useEffect, useRef, useState } from 'react';
import { Icon } from '../art/icons.tsx';
import { sfx } from '../audio/audio.ts';
import { useI18n } from '../i18n/index.ts';
import { act } from '../store/game.ts';
import { Btn } from '../ui/kit.tsx';

/**
 * Posture du Rempart. Le changement est unique et sans retour : au doigt, où rien ne se survole, le premier
 * toucher montre l'effet et c'est « Changer » qui engage.
 */
export function StanceBtn({ stance, disabled, used }: { stance: 'face' | 'mobile'; disabled: boolean; used: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const face = stance === 'face', effect = t(face ? 'stance.toMobile' : 'stance.toFace');
  const change = (): void => { setOpen(false); sfx('click'); act({ t: 'stance', is: face ? 'mobile' : 'face' }); };
  useEffect(() => setOpen(false), [stance, disabled]);
  useEffect(() => {
    if (!open) return;
    const off = (e: Event): void => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('pointerdown', off);
    return () => removeEventListener('pointerdown', off);
  }, [open]);
  return (
    <div className="stance" ref={box}>
      <button type="button" className="stance-btn" aria-disabled={disabled} aria-label={`${t('stance.now', { name: t(`stance.${stance}`) })}. ${used ? t('stance.used') : effect}`} title={used ? t('stance.used') : effect}
        onClick={(e) => { if ((e.nativeEvent as PointerEvent).pointerType === 'touch' || disabled) setOpen(!open); else change(); }}>
        <Icon name={stance} size="1.5em" /><span><b>{t(`stance.${stance}`)}</b><small>{t(face ? 'stance.faceShort' : 'stance.mobileShort')}</small></span>{!used && <Icon name="next" size="1em" />}
      </button>
      {open && <div className="stance-pop sheet"><p>{effect}</p><small>{t(used ? 'stance.used' : 'stance.free')}</small>{!disabled && <Btn small kind="red" onClick={change}>{t('stance.change')}</Btn>}</div>}
    </div>
  );
}

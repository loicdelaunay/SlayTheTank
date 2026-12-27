/** Composants de base : boutons, feuilles de notice, champs, fenêtres. */
import { useId, useLayoutEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { sfx } from '../audio/audio.ts';
import { Icon, type IconName } from '../art/icons.tsx';
import { useI18n } from '../i18n/index.ts';

interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> { kind?: 'arrow' | 'red' | 'paper' | 'plain'; icon?: IconName; busy?: boolean; small?: boolean }
export function Btn({ kind = 'paper', icon, busy, small, children, className, onClick, disabled, ...rest }: BtnProps) {
  return (
    <button type="button" {...rest} disabled={disabled || busy} aria-busy={busy || undefined} className={`btn btn-${kind} ${small ? 'btn-small' : ''} ${className ?? ''}`} onClick={(e) => { sfx('click'); onClick?.(e); }}>
      <span className="btn-in">{icon && <Icon name={icon} size="1.3em" />}{children}</span>
    </button>
  );
}
/** Bouton carré à icône, avec libellé accessible. */
export function IconBtn({ icon, label, badge, hotkey, onClick, className, ...rest }: { icon: IconName; label: string; badge?: ReactNode; /** Raccourci clavier, dit dans l'infobulle. */ hotkey?: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className={`icon-btn ${className ?? ''}`} aria-label={label} aria-keyshortcuts={hotkey} title={hotkey ? `${label} (${hotkey})` : label} onClick={(e) => { sfx('click'); onClick?.(e); }}>
      <Icon name={icon} size={26} />{badge !== undefined && <span className="icon-badge">{badge}</span>}
    </button>
  );
}

export function Sheet({ children, className, as: Tag = 'div', ...rest }: { children: ReactNode; className?: string; as?: 'div' | 'section' | 'article' | 'form' | 'li' } & Record<string, unknown>) {
  return <Tag className={`sheet ${className ?? ''}`} {...rest}>{children}</Tag>;
}

export function Field({ label, hint, error, ...rest }: { label: string; hint?: string; error?: string | null } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <div className={`field ${error ? 'field-bad' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <input id={id} {...rest} aria-invalid={!!error} aria-describedby={hint || error ? `${id}-h` : undefined} />
      {(error || hint) && <p id={`${id}-h`} className="field-hint">{error || hint}</p>}
    </div>
  );
}

export function Choice<T extends string | number>({ label, value, options, onChange, hideLabel }: { label: string; value: T; options: { value: T; label: ReactNode; aria?: string; disabled?: boolean }[]; onChange: (v: T) => void; hideLabel?: boolean }) {
  const name = useId();
  return (
    <fieldset className="choice">
      <legend className={hideLabel ? 'sr' : ''}>{label}</legend>
      <div className="choice-row">
        {options.map((o) => (
          <label key={String(o.value)} className={`choice-opt ${o.value === value ? 'on' : ''} ${o.disabled ? 'off' : ''}`}>
            <input type="radio" name={name} checked={o.value === value} disabled={o.disabled} aria-label={o.aria} onChange={() => { sfx('click'); onChange(o.value); }} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Fenêtre modale native : focus piégé et Échap gérés par le navigateur. */
export function Modal({ title, onClose, children, wide, className }: { title: string; onClose?: () => void; children: ReactNode; wide?: boolean; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useI18n();
  const id = useId();
  // Avant le retrait du DOM, sinon le navigateur ne sait plus à qui rendre le focus.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog ref={ref} className={`modal sheet ${wide ? 'modal-wide' : ''} ${className ?? ''}`} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose?.(); }} onClose={() => { if (ref.current?.open === false) onClose?.(); }} onClick={(e) => { if (e.target === ref.current) onClose?.(); }}>
      <div className="modal-in">
        <header className="modal-head">
          <h2 id={id}>{title}</h2>
          {onClose && <button type="button" className="modal-x" aria-label={t('ui.close')} onClick={() => { sfx('click'); onClose(); }}><Icon name="close" size={20} /></button>}
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </dialog>
  );
}

/** Jauge de PV graduée comme une règle. */
export function HpBar({ hp, max, plating = 0, label, after }: { hp: number; max: number; plating?: number; label?: string; /** PV prévus après le tir en préparation. */ after?: number | undefined }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (hp / max) * 100)) : 0;
  return (
    <span className="hpbar" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={hp} aria-label={label}>
      <span className="hpbar-lag" style={{ width: `${pct}%` }} /><span className="hpbar-fill" style={{ width: `${pct}%` }} />
      {after !== undefined && after < hp && max > 0 && <span className="hpbar-after" style={{ left: `${(after / max) * 100}%`, width: `${pct - (after / max) * 100}%` }} />}
      {plating > 0 && <span className="hpbar-plate" style={{ width: `${Math.min(100, (plating / max) * 100)}%` }} />}
      <span className="hpbar-ticks" />
    </span>
  );
}
export const Spinner = ({ label }: { label: string }) => <p className="spinner" role="status"><span aria-hidden="true" />{label}</p>;
/** Titre numéroté : réservé aux vraies suites d'étapes. */
export const Step = ({ n, children }: { n: number; children: ReactNode }) => <h3 className="step"><span aria-hidden="true">{n}</span>{children}</h3>;
export const Empty = ({ icon, children }: { icon: IconName; children: ReactNode }) => <div className="empty"><Icon name={icon} size={44} /><div>{children}</div></div>;

import { Fragment, memo, type ReactNode } from 'react';
import { Icon, type IconName } from '../art/icons.tsx';

type Token = { t: 'text'; v: string } | { t: 'kw'; v: string } | { t: 'num'; tag: string; v: string };
const TAG_ICON: Record<string, IconName> = { pen: 'pen', dmg: 'dmg', plating: 'plating', armor: 'armor', energy: 'energy', part: 'part' };

/** Découpe `**mot-clé**` et `{pen:7}`. */
export function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  for (const m of text.matchAll(/\*\*([^*]+)\*\*|\{(\w+):([^}]+)\}/g)) {
    if (m.index > last) out.push({ t: 'text', v: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: 'kw', v: m[1] });
    else out.push({ t: 'num', tag: m[2] ?? '', v: m[3] ?? '' });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: 'text', v: text.slice(last) });
  return out;
}

/** Deux versions d'un texte ont-elles les mêmes valeurs, dans le même ordre ? Sinon on ne peut pas les comparer une à une. */
export function sameShape(a: string, b: string): boolean {
  const tags = (s: string): string => tokenize(s).map((k) => (k.t === 'num' ? k.tag : '')).filter(Boolean).join();
  return tags(a) === tags(b);
}

/**
 * Texte de règles avec mots-clés en gras et valeurs mises en avant. `base` est le même texte aux valeurs
 * de départ : une valeur plus haute ou plus basse est colorée et fléchée.
 */
export const RichText = memo(function RichText({ text, base, icons = true }: { text: string; base?: string; icons?: boolean }) {
  const nums = base ? tokenize(base).filter((x) => x.t === 'num').map((x) => x.v) : [];
  let i = 0;
  const node = (k: Token, key: number): ReactNode => {
    if (k.t === 'text') return <Fragment key={key}>{k.v}</Fragment>;
    if (k.t === 'kw') return <b key={key} className="kw">{k.v}</b>;
    const was = Number(nums[i++]?.replace(',', '.')), now = Number(k.v.replace(',', '.'));
    const cls = Number.isFinite(was) && now !== was ? (now > was ? 'num-up' : 'num-down') : '';
    const icon = TAG_ICON[k.tag];
    return <b key={key} className={`num num-${k.tag} ${cls}`}>{icons && icon && <Icon name={icon} size="1.05em" />}{k.v}</b>;
  };
  return <>{text.split('\n').map((lineText, li) => <Fragment key={li}>{li > 0 && <br />}{tokenize(lineText).map(node)}</Fragment>)}</>;
});

import { Fragment } from 'react';
import { LEGAL, type LegalDoc } from '../i18n/legal.ts';
import { useI18n } from '../i18n/index.ts';
import { Sheet } from '../ui/kit.tsx';
import { Page } from '../ui/Page.tsx';

/** Les passages entre [[ ]] restent surlignés tant qu'ils ne sont pas complétés. */
const withBlanks = (text: string) => text.split(/(\[\[.+?\]\])/g).map((part, i) => part.startsWith('[[') ? <mark key={i}>{part.slice(2, -2)}</mark> : <Fragment key={i}>{part}</Fragment>);

export function LegalPage({ doc }: { doc: LegalDoc }) {
  const { t, l } = useI18n();
  return (
    <Page title={t(`legal.${doc}`)}>
      <Sheet as="article" className="legal">{LEGAL[doc].map((s) => <section key={s.h.fr}><h2>{l(s.h)}</h2>{s.p.map((p, i) => <p key={i}>{withBlanks(l(p))}</p>)}</section>)}</Sheet>
    </Page>
  );
}

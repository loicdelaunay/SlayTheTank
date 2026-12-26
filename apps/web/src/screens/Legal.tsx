import { Fragment } from 'react';
import type { Lang } from '@angle-mort/engine';
import { LEGAL, legalParts, type LegalDoc } from '../i18n/legal.ts';
import { useI18n } from '../i18n/index.ts';
import { Sheet } from '../ui/kit.tsx';
import { Page } from '../ui/Page.tsx';

/** Un champ que l'éditeur n'a pas encore rempli reste surligné. */
const withBlanks = (text: string, lang: Lang) => legalParts(text, lang).map((part, i) => (part.blank ? <mark key={i}>{part.text}</mark> : <Fragment key={i}>{part.text}</Fragment>));

export function LegalPage({ doc }: { doc: LegalDoc }) {
  const { t, l, lang } = useI18n();
  return (
    <Page title={t(`legal.${doc}`)}>
      <Sheet as="article" className="legal">{LEGAL[doc].map((s) => <section key={s.h.fr}><h2>{l(s.h)}</h2>{s.p.map((p, i) => <p key={i}>{withBlanks(l(p), lang)}</p>)}</section>)}</Sheet>
    </Page>
  );
}

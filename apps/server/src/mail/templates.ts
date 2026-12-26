import type { Lang } from '../protocol.ts';

export type Mail =
  | { kind: 'verify'; link: string }
  | { kind: 'reset'; link: string }
  | { kind: 'password-changed' };

interface Copy {
  subject: string;
  intro: string;
  button?: string;
  outro: string;
}

// Le pseudo n'apparaît jamais : n'importe qui peut inscrire l'adresse d'un autre et y glisser un message.
const COPY: Record<Lang, Record<Mail['kind'], Copy>> = {
  fr: {
    verify: {
      subject: 'Confirmez votre adresse, Angle Mort',
      intro: 'La boîte est ouverte, il reste à coller l’étiquette : confirmez votre adresse e-mail pour commencer à jouer.',
      button: 'Confirmer mon adresse',
      outro: 'Le lien est valable 48 heures. Si vous n’avez pas créé de compte sur Angle Mort, ignorez ce message : sans confirmation, le compte est supprimé.',
    },
    reset: {
      subject: 'Choisir un nouveau mot de passe, Angle Mort',
      intro: 'Une demande de nouveau mot de passe a été faite pour votre compte Angle Mort.',
      button: 'Choisir un mot de passe',
      outro: 'Le lien est valable une heure et ne sert qu’une fois. Si la demande ne vient pas de vous, ignorez ce message : votre mot de passe ne change pas.',
    },
    'password-changed': {
      subject: 'Votre mot de passe a changé, Angle Mort',
      intro: 'Le mot de passe de votre compte Angle Mort vient d’être modifié et vos autres appareils ont été déconnectés.',
      outro: 'Si ce n’est pas vous, demandez tout de suite un nouveau mot de passe depuis l’écran de connexion.',
    },
  },
  en: {
    verify: {
      subject: 'Confirm your address, Angle Mort',
      intro: 'The kit is open, only the label is missing: confirm your email address to start playing.',
      button: 'Confirm my address',
      outro: 'This link works for 48 hours. If you did not create an Angle Mort account, ignore this message: unconfirmed accounts are deleted.',
    },
    reset: {
      subject: 'Choose a new password, Angle Mort',
      intro: 'Someone asked for a new password for your Angle Mort account.',
      button: 'Choose a password',
      outro: 'This link works for one hour and only once. If it was not you, ignore this message: your password stays the same.',
    },
    'password-changed': {
      subject: 'Your password was changed, Angle Mort',
      intro: 'The password of your Angle Mort account was just changed and your other devices were signed out.',
      outro: 'If this was not you, ask for a new password right away from the sign-in screen.',
    },
  },
};

const escape = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

export function renderMail(mail: Mail, lang: Lang): { subject: string; text: string; html: string } {
  const c = COPY[lang][mail.kind];
  const link = 'link' in mail ? mail.link : undefined;
  const text = [c.intro, ...(link ? [`${c.button}${lang === 'fr' ? ' :' : ':'} ${link}`] : []), c.outro, 'Angle Mort'].join('\n\n');
  const button = link
    ? `<p style="margin:28px 0"><a href="${escape(link)}" style="background:#123c31;color:#f4efe2;padding:12px 20px;border-radius:4px;text-decoration:none;font-weight:bold">${escape(c.button ?? '')}</a></p>
<p style="font-size:13px;color:#5b5b52;word-break:break-all">${escape(link)}</p>`
    : '';
  const html = `<!doctype html><html lang="${lang}"><body style="margin:0;background:#f4efe2;color:#22261f;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5">
<div style="max-width:520px;margin:0 auto;padding:32px 20px"><p style="font-weight:bold;letter-spacing:.04em">Angle Mort</p>
<p>${escape(c.intro)}</p>${button}<p style="font-size:14px;color:#5b5b52">${escape(c.outro)}</p></div></body></html>`;
  return { subject: c.subject, text, html };
}

import { createTransport } from 'nodemailer';
import type { Background } from '../background.ts';
import type { Config } from '../config.ts';
import type { Logger } from '../log.ts';
import type { Lang } from '../protocol.ts';
import { renderMail, type Mail } from './templates.ts';

export interface Mailer {
  /** Envoie en tâche de fond : la réponse HTTP ne dépend ni du résultat ni de la durée. */
  send(to: string, lang: Lang, mail: Mail): void;
  close(): void;
}

const RETRY_MS = [0, 5_000, 60_000];

export function createMailer(cfg: Config, log: Logger, background: Background): Mailer {
  if (!cfg.smtp) {
    return {
      send(to, lang, mail) {
        // Le lien contient un jeton : il n'est écrit dans le journal qu'en développement.
        if (cfg.production) log.warn({ mail: mail.kind }, 'e-mail non envoyé : SMTP_HOST absent');
        else log.info(`[e-mail de développement] à ${to}\n${renderMail(mail, lang).subject}\n${renderMail(mail, lang).text}`);
      },
      close() {},
    };
  }
  const { host, port, secure, requireTls, user, pass } = cfg.smtp;
  const transport = createTransport({
    host,
    port,
    secure,
    requireTLS: requireTls && !secure,
    pool: true,
    maxConnections: 2,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
    ...(user ? { auth: { user, pass: pass ?? '' } } : {}),
  });
  let closed = false;
  return {
    send(to, lang, mail) {
      background.run(`mail:${mail.kind}`, async () => {
        const { subject, text, html } = renderMail(mail, lang);
        for (const [attempt, wait] of RETRY_MS.entries()) {
          if (wait) await new Promise((ok) => setTimeout(ok, wait).unref());
          if (closed && attempt > 0) return;
          try {
            await transport.sendMail({ from: cfg.mailFrom, to, subject, text, html, headers: { 'Auto-Submitted': 'auto-generated' } });
            return;
          } catch (err) {
            // Le message d'erreur SMTP cite souvent l'adresse : on ne garde que les codes.
            const { code, responseCode } = err as { code?: string; responseCode?: number };
            const final = attempt === RETRY_MS.length - 1 || (responseCode !== undefined && responseCode >= 500);
            log[final ? 'error' : 'warn']({ mail: mail.kind, code, responseCode, attempt: attempt + 1 }, 'envoi d’e-mail en échec');
            if (final) return;
          }
        }
      });
    },
    close() {
      closed = true;
      transport.close();
    },
  };
}

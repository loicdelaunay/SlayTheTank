#!/usr/bin/env bash
# Envoie un e-mail d'essai avec les réglages SMTP du jeu. Usage : sudo deploy/test-mail.sh votre@adresse
. "$(dirname "$0")/lib.sh"
need_root; need_env
[[ "${1:-}" == *@*.* ]] || die "indiquez une adresse : sudo deploy/test-mail.sh votre@adresse"

compose exec -T -e TEST_TO="$1" app node --input-type=module - <<'JS'
import { createTransport } from 'nodemailer';
const e = process.env, port = Number(e.SMTP_PORT || 587), secure = e.SMTP_SECURE ? e.SMTP_SECURE === 'true' : port === 465;
const mail = createTransport({
  host: e.SMTP_HOST, port, secure, requireTLS: !secure && !!e.SMTP_USER,
  ...(e.SMTP_USER && { auth: { user: e.SMTP_USER, pass: e.SMTP_PASS } }),
  connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
});
try {
  await mail.sendMail({ from: e.MAIL_FROM, to: e.TEST_TO, subject: 'Angle Mort : e-mail d’essai', text: `Si vous lisez ceci, l’envoi d’e-mails fonctionne.\n${e.PUBLIC_URL}\n` });
  console.log('Accepté par le serveur SMTP. Vérifiez la réception, y compris dans les indésirables.');
} catch (err) {
  console.error(`Échec : ${err.message}`);
  process.exit(1);
}
JS

import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

/**
 * Mail delivery (replaces Laravel's Mail/Notification mail channel).
 * MAIL_DRIVER=log  → prints the message to the console (default in dev, the DB has real users)
 * MAIL_DRIVER=smtp → sends through the legacy SMTP account (MAIL_* in .env)
 */
let transporter = null;

function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: env.mail.host,
      port: env.mail.port,
      secure: env.mail.encryption === 'ssl', // 465 = implicit TLS; 587 = STARTTLS
      auth: { user: env.mail.username, pass: env.mail.password },
    });
  }
  return transporter;
}

export async function sendMail({ to, subject, html, text }) {
  if (env.mail.driver !== 'smtp') {
    console.log(`\n[mail:log] To: ${to}\n[mail:log] Subject: ${subject}\n${text}\n`);
    return { logged: true };
  }
  return getTransporter().sendMail({
    from: { name: env.mail.fromName, address: env.mail.fromAddress },
    to,
    subject,
    html,
    text,
  });
}

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * Laravel's default notification mail (MailMessage) — same wording and layout as the
 * legacy site's verify / reset emails: greeting, lines, one action button, outro,
 * "Regards," + app name, and the "trouble clicking" sub-copy.
 */
export function notificationMail({ subject, greeting = 'Hello!', introLines = [], action, outroLines = [] }) {
  const app = env.appName;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;width:100%;background:#edf2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#718096">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="background:#edf2f7"><tr><td align="center">
<table width="100%" cellpadding="0" cellspacing="0" role="presentation">
<tr><td style="padding:25px 0;text-align:center"><a href="${esc(env.appUrl)}" style="color:#3d4852;font-size:19px;font-weight:bold;text-decoration:none">${esc(app)}</a></td></tr>
<tr><td width="100%" style="background:#edf2f7">
<table align="center" width="570" cellpadding="0" cellspacing="0" role="presentation" style="background:#fff;border:1px solid #e8e5ef;border-radius:2px;margin:0 auto;padding:0;width:570px">
<tr><td style="padding:32px">
<h1 style="color:#3d4852;font-size:18px;font-weight:bold;margin-top:0">${esc(greeting)}</h1>
${introLines.map((l) => `<p style="font-size:16px;line-height:1.5em;margin-top:0">${esc(l)}</p>`).join('')}
${action ? `<table align="center" width="100%" cellpadding="0" cellspacing="0" role="presentation" style="margin:30px auto"><tr><td align="center">
<a href="${esc(action.url)}" target="_blank" rel="noopener" style="border-radius:4px;color:#fff;display:inline-block;text-decoration:none;background:#2d3748;border:8px solid #2d3748;border-left-width:18px;border-right-width:18px">${esc(action.text)}</a>
</td></tr></table>` : ''}
${outroLines.map((l) => `<p style="font-size:16px;line-height:1.5em;margin-top:0">${esc(l)}</p>`).join('')}
<p style="font-size:16px;line-height:1.5em;margin-top:0">Regards,<br>${esc(app)}</p>
${action ? `<table width="100%" cellpadding="0" cellspacing="0" role="presentation" style="border-top:1px solid #e8e5ef;margin-top:25px;padding-top:25px"><tr><td>
<p style="font-size:14px;line-height:1.5em;margin-top:0">If you're having trouble clicking the "${esc(action.text)}" button, copy and paste the URL below into your web browser: <span style="word-break:break-all"><a href="${esc(action.url)}" style="color:#3869d4">${esc(action.url)}</a></span></p>
</td></tr></table>` : ''}
</td></tr></table></td></tr>
<tr><td><table align="center" width="570" cellpadding="0" cellspacing="0" role="presentation" style="margin:0 auto;text-align:center;width:570px"><tr><td style="padding:32px;color:#b0adc5;font-size:12px">© ${new Date().getFullYear()} ${esc(app)}. All rights reserved.</td></tr></table></td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    greeting,
    '',
    ...introLines,
    ...(action ? ['', `${action.text}: ${action.url}`, ''] : []),
    ...outroLines,
    '',
    `Regards,`,
    app,
  ].join('\n');

  return { subject, html, text };
}

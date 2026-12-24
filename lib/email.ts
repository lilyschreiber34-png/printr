// Emails the shop sends. With an email service configured they are really
// sent; otherwise they go to a local outbox at /dev/inbox so sign-up, password
// reset and every order update can be tried without one.
import { env, emailSendingEnabled, emailTransport } from '@/env';

export interface OutgoingEmail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

interface OutboxMessage extends OutgoingEmail {
  id: number;
  createdAt: string;
}

const MAX_OUTBOX = 300;

function outbox(): OutboxMessage[] {
  const g = globalThis as unknown as { __printrOutbox?: OutboxMessage[] };
  return (g.__printrOutbox ??= []);
}

export function recentEmails(): OutboxMessage[] {
  return [...outbox()].reverse();
}

/** One email from the outbox, by its number, or null. */
export function emailById(id: number): OutboxMessage | null {
  return outbox().find((message) => message.id === id) ?? null;
}

export async function sendEmail(email: OutgoingEmail): Promise<'sent' | 'logged'> {
  const transport = emailTransport();
  if (!transport || !emailSendingEnabled()) {
    const box = outbox();
    box.push({ ...email, id: box.length + 1, createdAt: new Date().toISOString() });
    if (box.length > MAX_OUTBOX) box.splice(0, box.length - MAX_OUTBOX);
    return 'logged';
  }
  if (transport === 'smtp') {
    const nodemailer = (await import('nodemailer')).default;
    const { host, port, user, pass } = env.email.smtp;
    const client = nodemailer.createTransport({ host: host!, port, secure: port === 465, auth: user ? { user, pass: pass ?? '' } : undefined });
    await client.sendMail({ from: env.email.from, to: email.to, subject: email.subject, html: email.html, text: email.text });
    return 'sent';
  }
  const { Resend } = await import('resend');
  const resend = new Resend(env.email.apiKey!);
  const { error } = await resend.emails.send({ from: env.email.from, to: email.to, subject: email.subject, html: email.html, text: email.text });
  if (error) throw new Error(`Email could not be sent: ${error.message}`);
  return 'sent';
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, '');
}

function layout(title: string, intro: string, button: { label: string; link: string } | null, outro: string): { html: string; text: string } {
  const buttonHtml = button
    ? `<p style="margin:0 0 12px"><a href="${escapeHtml(button.link)}" style="display:inline-block;background:#cf4712;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 24px;border-radius:10px">${escapeHtml(button.label)}</a></p>
       <p style="margin:0 0 20px;font-size:12px;color:#74777f;word-break:break-all">If the button does not work, open this link:<br>${escapeHtml(button.link)}</p>`
    : '';
  const buttonLink = button ? `${button.label}: ${button.link}\n\n` : '';
  const html = `
<div style="margin:0;padding:24px 12px;background:#efeae2;font-family:'Segoe UI',system-ui,-apple-system,sans-serif;color:#1b1d22">
  <div style="max-width:480px;margin:0 auto;background:#fffdf9;border-radius:16px;overflow:hidden;border:1px solid #e3ddd2">
    <div style="background:#1b1d22;padding:20px 28px;font-size:20px;font-weight:800;letter-spacing:-0.01em">
      <span style="color:#f3f0ea">${escapeHtml(env.appName)}</span><span style="color:#e8541e">.</span>
    </div>
    <div style="padding:28px">
      <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;color:#1b1d22">${escapeHtml(title)}</h1>
      <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#44474f">${intro}</p>
      ${buttonHtml}
      <p style="margin:0;font-size:13px;line-height:1.6;color:#74777f">${outro}</p>
    </div>
    <div style="padding:0 28px 24px;font-size:12px;line-height:1.6;color:#a4a6ab;border-top:1px solid #eee9e0;padding-top:16px">
      ${escapeHtml(env.legalName)} · <a href="${escapeHtml(env.appUrl)}/settings" style="color:#74777f">Email preferences</a>
    </div>
  </div>
</div>`;
  const text = `${title}\n\n${stripTags(intro)}\n\n${buttonLink}${stripTags(outro)}`;
  return { html, text };
}

const money = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
const orderUrl = (number: number) => `${env.appUrl}/orders/${number}`;

export function verifyEmailEmail(name: string, link: string): OutgoingEmail {
  const t = layout(
    'Confirm your email',
    `Hi ${escapeHtml(name)}. Welcome to ${escapeHtml(env.appName)}. Tap the button to confirm this address so we can send order updates.`,
    { label: 'Confirm my email', link },
    'This link expires in 24 hours. If you did not create an account, you can safely ignore this email.',
  );
  return { to: '', subject: `Confirm your email · ${env.appName}`, ...t };
}

export function resetPasswordEmail(name: string, link: string): OutgoingEmail {
  const t = layout(
    'Reset your password',
    `Hi ${escapeHtml(name)}. Someone asked to reset your ${escapeHtml(env.appName)} password.`,
    { label: 'Choose a new password', link },
    'This link expires in 60 minutes and works once. If that was not you, ignore this email and your password stays the same.',
  );
  return { to: '', subject: `Reset your password · ${env.appName}`, ...t };
}

export function orderConfirmedEmail(name: string, number: number, title: string, totalCents: number): OutgoingEmail {
  const t = layout(
    `Order #${number} is in`,
    `Thanks, ${escapeHtml(name)}. We have your order for <strong>${escapeHtml(title)}</strong> (${money(totalCents)}). You will hear from us at every step, and you can reply to the thread on the order page at any time.`,
    { label: 'View your order', link: orderUrl(number) },
    'You can cancel for a full refund any time before printing starts.',
  );
  return { to: '', subject: `Order #${number} confirmed · ${env.appName}`, ...t };
}

export function requestReceivedEmail(name: string, number: number, title: string): OutgoingEmail {
  const t = layout(
    `We have your request (#${number})`,
    `Thanks, ${escapeHtml(name)}. We have your request for <strong>${escapeHtml(title)}</strong> and will look at the photos and measurements today. You will get a draft model and a final price to approve before anything is printed.`,
    { label: 'Open your request', link: orderUrl(number) },
    'Nothing is charged until you approve the design and the price.',
  );
  return { to: '', subject: `Request #${number} received · ${env.appName}`, ...t };
}

export function designReadyEmail(name: string, number: number, priceCents: number, note: string | null): OutgoingEmail {
  const t = layout(
    `Your design is ready to approve (#${number})`,
    `Hi ${escapeHtml(name)}. Your model has been reviewed and fixed by a maker and is ready for you to look at. The final price is <strong>${money(priceCents)}</strong>.${note ? ` Their note: <em>${escapeHtml(note)}</em>` : ''}`,
    { label: 'Review the design', link: orderUrl(number) },
    'Turn the model, check the size, and approve to pay. Or ask for a change in the thread: changes before printing are free.',
  );
  return { to: '', subject: `Approve your design · order #${number} · ${env.appName}`, ...t };
}

export function shippedEmail(name: string, number: number, carrier: string, trackingNumber: string, trackingUrl: string | null): OutgoingEmail {
  const t = layout(
    `Order #${number} is on its way`,
    `Good news, ${escapeHtml(name)}: your print passed quality check and is shipped with ${escapeHtml(carrier)}. Tracking number: <strong>${escapeHtml(trackingNumber)}</strong>.`,
    trackingUrl ? { label: 'Track your parcel', link: trackingUrl } : { label: 'View your order', link: orderUrl(number) },
    'You will find the timelapse of your print on the order page.',
  );
  return { to: '', subject: `Shipped: order #${number} · ${env.appName}`, ...t };
}

export function statusEmail(name: string, number: number, title: string, message: string): OutgoingEmail {
  const t = layout(`Order #${number}: ${escapeHtml(title)}`, `Hi ${escapeHtml(name)}. ${escapeHtml(message)}`, { label: 'View your order', link: orderUrl(number) }, 'Reply any time in the thread on the order page.');
  return { to: '', subject: `Order #${number}: ${title} · ${env.appName}`, ...t };
}

export function newMessageEmail(name: string, number: number, from: 'maker' | 'buyer', preview: string): OutgoingEmail {
  const who = from === 'maker' ? 'the maker' : 'the buyer';
  const t = layout(
    `New message on order #${number}`,
    `${escapeHtml(name)}, ${who} wrote: <em>${escapeHtml(preview.slice(0, 200))}</em>`,
    { label: 'Reply', link: `${orderUrl(number)}#thread` },
    'Photos and files are in the thread.',
  );
  return { to: '', subject: `New message on order #${number} · ${env.appName}`, ...t };
}

export function makerOrderEmail(number: number, buyerName: string, title: string, totalCents: number, custom: boolean): OutgoingEmail {
  const t = layout(
    custom ? `New custom request #${number}` : `New order #${number}`,
    `${escapeHtml(buyerName)} ${custom ? 'asked for' : 'ordered'} <strong>${escapeHtml(title)}</strong>${custom ? '' : ` (${money(totalCents)})`}.`,
    { label: custom ? 'Start designing' : 'Open the order', link: `${env.appUrl}/admin/orders/${number}` },
    custom ? 'Nothing is charged until the buyer approves the design and price.' : 'Print nothing until the job is approved and the bed is clear.',
  );
  return { to: '', subject: `${custom ? 'New request' : 'New order'} #${number} · ${env.appName}`, ...t };
}

export function makerMessageEmail(number: number, buyerName: string, preview: string): OutgoingEmail {
  const t = layout(
    `Message from ${buyerName} on #${number}`,
    `<em>${escapeHtml(preview.slice(0, 200))}</em>`,
    { label: 'Reply', link: `${env.appUrl}/admin/orders/${number}` },
    '',
  );
  return { to: '', subject: `Message on order #${number} · ${env.appName}`, ...t };
}

export function makerAlertEmail(title: string, message: string): OutgoingEmail {
  const t = layout(escapeHtml(title), escapeHtml(message), { label: 'Open the print dashboard', link: `${env.appUrl}/admin/prints` }, '');
  return { to: '', subject: `Print alert: ${title} · ${env.appName}`, ...t };
}

export function passwordChangedEmail(name: string): OutgoingEmail {
  const t = layout('Your password was changed', `Hi ${escapeHtml(name)}. This is to confirm that your ${escapeHtml(env.appName)} password was just changed. All other devices were signed out.`, null, 'If that was not you, reset your password straight away and write to ' + env.supportEmail + '.');
  return { to: '', subject: `Password changed · ${env.appName}`, ...t };
}

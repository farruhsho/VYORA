import { BRAND, LAUNCH_LOCALES } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { Registry } from '../registry/registry';

/**
 * Every mail and what its renderer needs. Ids only: a row of `email_outbox` must never hold a link or a token, because
 * whoever reads the table could then take over an account. The renderer makes the link when the mail is sent.
 */
export interface MailTemplateParams {
  'auth.verify-email': { emailTokenId: string };
  'auth.account-exists': Record<string, never>;
  'auth.reset-password': { emailTokenId: string };
  'auth.password-changed': Record<string, never>;
  'auth.change-email': { emailTokenId: string };
  'auth.email-changed': Record<string, never>;
  'auth.new-device': Record<string, never>;
  'auth.session-ended': Record<string, never>;
  'auth.mfa-changed': { enabled: boolean };
  'users.export-ready': { requestId: string };
  'users.deletion-scheduled': { requestId: string };
  'users.deletion-cancelled': { requestId: string };
  'notifications.message': { deliveryId: string };
}
export type MailTemplateKey = keyof MailTemplateParams;

export interface RenderedMail {
  subject: string;
  text: string;
  html: string;
}
export interface MailToRender {
  id: string;
  userId: string | null;
  toEmail: string;
  locale: string;
  params: Record<string, unknown>;
}
/** Returns null when the mail makes no sense any more, for example because its link was used or expired. */
export type MailRenderer = (mail: MailToRender) => Promise<RenderedMail | null> | RenderedMail | null;

/** Renderers by template. The module that owns a template registers it in `onModuleInit`. */
@Injectable()
export class MailTemplates extends Registry<MailRenderer> {
  constructor() {
    super('MailTemplates');
  }
}

export interface MailContent {
  subject: string;
  paragraphs: readonly string[];
  button?: { label: string; url: string };
  /** Small print below the button. */
  notes?: readonly string[];
}

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/** One plain design for all system mails. Tables and inline styles, because mail programs need them. */
export function renderMail(locale: string, content: MailContent): RenderedMail {
  const direction = LAUNCH_LOCALES.find(({ code }) => code === locale)?.direction.toLowerCase() ?? 'ltr';
  const { subject, paragraphs, button, notes = [] } = content;
  const text = [
    ...paragraphs,
    ...(button ? [`${button.label}: ${button.url}`] : []),
    ...notes,
    BRAND.name,
  ].join('\n\n');
  const paragraph = (value: string, style: string) =>
    `<p style="margin:0 0 16px;${style}">${escape(value)}</p>`;
  const html = `<!doctype html>
<html lang="${escape(locale)}" dir="${direction}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px">
<tr><td style="padding:32px;font-size:16px;line-height:24px;text-align:start">
<p style="margin:0 0 24px;font-size:18px;font-weight:bold;letter-spacing:2px">${escape(BRAND.name)}</p>
${paragraphs.map((value) => paragraph(value, '')).join('\n')}
${
  button
    ? `<p style="margin:24px 0"><a href="${escape(button.url)}" style="display:inline-block;padding:12px 24px;background:#18181b;color:#ffffff;text-decoration:none;border-radius:8px">${escape(button.label)}</a></p>`
    : ''
}
${notes.map((value) => paragraph(value, 'font-size:13px;line-height:20px;color:#52525b')).join('\n')}
</td></tr></table></td></tr></table></body></html>`;
  return { subject: subject.slice(0, 255), text, html };
}

/** Picks the text of a language: exact locale, then language, then English. */
export function pickLocale<T>(texts: Readonly<Record<string, T>> & { en: T }, locale: string): T {
  return texts[locale] ?? texts[locale.split('-')[0]!] ?? texts.en;
}

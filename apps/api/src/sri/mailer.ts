import { Injectable } from '@nestjs/common';

/** Envío de correos transaccionales. La implementación real usa la API de Brevo. */

export interface MailMessage {
  to: string;
  toName?: string;
  fromName: string;
  subject: string;
  html: string;
  attachments?: { name: string; content: Buffer }[];
}

export abstract class Mailer {
  abstract configured(): boolean;
  abstract send(m: MailMessage): Promise<void>;
}

@Injectable()
export class BrevoMailer extends Mailer {
  configured(): boolean {
    return !!process.env.BREVO_API_KEY?.trim() && !!process.env.MAIL_FROM?.trim();
  }

  async send(m: MailMessage): Promise<void> {
    if (!this.configured()) throw new Error('El envío de correos no está configurado.');
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': process.env.BREVO_API_KEY!.trim(),
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: m.fromName.slice(0, 70), email: process.env.MAIL_FROM!.trim() },
        to: [{ email: m.to, ...(m.toName ? { name: m.toName.slice(0, 70) } : {}) }],
        subject: m.subject,
        htmlContent: m.html,
        ...(m.attachments?.length
          ? {
              attachment: m.attachments.map((a) => ({
                name: a.name,
                content: a.content.toString('base64'),
              })),
            }
          : {}),
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 200);
      throw new Error(`Brevo respondió ${res.status}: ${body}`);
    }
  }
}

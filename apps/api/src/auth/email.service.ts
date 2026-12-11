import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';

export interface PasswordResetEmailPayload {
  to: string;
  recipientName: string;
  resetUrl: string;
  expiresInMinutes: number;
}

export interface EmailConfirmationPayload {
  to: string;
  recipientName: string;
  confirmUrl: string;
  expiresInHours: number;
}

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  tag: 'password_reset' | 'email_confirmation';
}

export interface EmailSendResult {
  provider: string;
  messageId: string;
  simulated: boolean;
}

export interface EmailProvider {
  readonly name: string;
  send(message: EmailMessage): Promise<EmailSendResult>;
}

export const EMAIL_PROVIDER_TOKEN = 'SAC_EMAIL_PROVIDER';

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractRecipientDomain(email: string): string {
  const parts = email.split('@');
  return parts.length === 2 && parts[1] ? parts[1].toLowerCase() : 'unknown';
}

export class ConsoleEmailProvider implements EmailProvider {
  readonly name = 'console-dev';
  private readonly logger = new Logger(ConsoleEmailProvider.name);

  async send(message: EmailMessage): Promise<EmailSendResult> {
    const messageId = `dev-${randomUUID()}`;
    // NUNCA registrar tokens, URLs con secretos ni contenido completo del mensaje
    this.logger.log(
      JSON.stringify({
        event: 'transactional_email_simulated',
        provider: this.name,
        messageId,
        tag: message.tag,
        recipientDomain: extractRecipientDomain(message.to),
      }),
    );
    return {
      provider: this.name,
      messageId,
      simulated: true,
    };
  }
}

export interface ResendProviderOptions {
  apiKey: string;
  from: string;
  endpoint?: string;
  fetchImpl?: typeof fetch;
}

export class ResendEmailProvider implements EmailProvider {
  readonly name = 'resend';
  private readonly apiKey: string;
  private readonly from: string;
  private readonly endpoint: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: ResendProviderOptions) {
    this.apiKey = options.apiKey;
    this.from = options.from;
    this.endpoint = options.endpoint ?? 'https://api.resend.com/emails';
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async send(message: EmailMessage): Promise<EmailSendResult> {
    const response = await this.fetchImpl(this.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
      }),
    });

    if (!response.ok) {
      const err = new Error(`Email provider responded with HTTP ${response.status}`) as Error & {
        statusCode?: number;
      };
      err.statusCode = response.status;
      throw err;
    }

    const body = (await response.json().catch(() => ({}))) as { id?: string };
    return {
      provider: this.name,
      messageId: body.id ?? `resend-${randomUUID()}`,
      simulated: false,
    };
  }
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly provider: EmailProvider;
  private readonly maxAttempts = 3;
  private readonly baseRetryDelayMs: number;

  constructor(
    @Optional() private readonly configService?: ConfigService,
    @Optional() @Inject(EMAIL_PROVIDER_TOKEN) customProvider?: EmailProvider,
  ) {
    this.baseRetryDelayMs = process.env.NODE_ENV === 'test' ? 1 : 250;
    this.provider = customProvider ?? this.resolveProvider();
  }

  getActiveProviderName(): string {
    return this.provider.name;
  }

  async sendPasswordResetEmail(payload: PasswordResetEmailPayload): Promise<EmailSendResult> {
    const safeName = escapeHtml(payload.recipientName.trim() || 'Usuario');
    const safeUrl = escapeHtml(payload.resetUrl);
    const minutes = payload.expiresInMinutes;

    const html = [
      '<!doctype html><html lang="es"><body style="font-family:Inter,Arial,sans-serif;background:#F8FAFC;color:#0F172A;padding:24px;">',
      '<div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;padding:24px;">',
      '<h1 style="font-size:18px;margin:0 0 12px;color:#0F172A;">SAC — Restablecer contraseña</h1>',
      `<p style="margin:0 0 12px;">Hola ${safeName},</p>`,
      '<p style="margin:0 0 16px;">Recibimos una solicitud para restablecer la contraseña de tu cuenta en SAC.</p>',
      `<p style="margin:0 0 16px;"><a href="${safeUrl}" style="display:inline-block;background:#2563EB;color:#FFFFFF;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:600;">Restablecer contraseña</a></p>`,
      `<p style="font-size:13px;color:#475569;margin:0 0 8px;">Este enlace es de un solo uso y caduca en ${minutes} minutos.</p>`,
      '<p style="font-size:13px;color:#64748B;margin:0;">Si no realizaste esta solicitud, puedes ignorar este correo de forma segura.</p>',
      '</div></body></html>',
    ].join('');

    const text = [
      'SAC — Restablecer contraseña',
      '',
      `Hola ${payload.recipientName.trim() || 'Usuario'},`,
      '',
      'Recibimos una solicitud para restablecer la contraseña de tu cuenta en SAC.',
      `Abre el siguiente enlace de un solo uso (válido por ${minutes} minutos):`,
      payload.resetUrl,
      '',
      'Si no realizaste esta solicitud, puedes ignorar este correo de forma segura.',
    ].join('\n');

    return this.sendWithRetry({
      to: payload.to,
      subject: 'SAC — Restablece tu contraseña',
      html,
      text,
      tag: 'password_reset',
    });
  }

  async sendEmailConfirmationEmail(payload: EmailConfirmationPayload): Promise<EmailSendResult> {
    const safeName = escapeHtml(payload.recipientName.trim() || 'Usuario');
    const safeUrl = escapeHtml(payload.confirmUrl);
    const hours = payload.expiresInHours;

    const html = [
      '<!doctype html><html lang="es"><body style="font-family:Inter,Arial,sans-serif;background:#F8FAFC;color:#0F172A;padding:24px;">',
      '<div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:10px;padding:24px;">',
      '<h1 style="font-size:18px;margin:0 0 12px;color:#0F172A;">SAC — Confirma tu correo electrónico</h1>',
      `<p style="margin:0 0 12px;">Hola ${safeName},</p>`,
      '<p style="margin:0 0 16px;">Confirma tu dirección de correo para activar tu acceso en SAC.</p>',
      `<p style="margin:0 0 16px;"><a href="${safeUrl}" style="display:inline-block;background:#2563EB;color:#FFFFFF;text-decoration:none;padding:10px 18px;border-radius:6px;font-weight:600;">Confirmar correo</a></p>`,
      `<p style="font-size:13px;color:#475569;margin:0;">Este enlace es de un solo uso y caduca en ${hours} horas.</p>`,
      '</div></body></html>',
    ].join('');

    const text = [
      'SAC — Confirma tu correo electrónico',
      '',
      `Hola ${payload.recipientName.trim() || 'Usuario'},`,
      '',
      `Confirma tu correo con el siguiente enlace de un solo uso (válido por ${hours} horas):`,
      payload.confirmUrl,
    ].join('\n');

    return this.sendWithRetry({
      to: payload.to,
      subject: 'SAC — Confirma tu correo electrónico',
      html,
      text,
      tag: 'email_confirmation',
    });
  }

  private async sendWithRetry(message: EmailMessage): Promise<EmailSendResult> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      try {
        const result = await this.provider.send(message);
        this.logger.log(
          JSON.stringify({
            event: 'transactional_email_sent',
            provider: result.provider,
            simulated: result.simulated,
            tag: message.tag,
            recipientDomain: extractRecipientDomain(message.to),
            attempt,
          }),
        );
        return result;
      } catch (err: unknown) {
        lastError = err;
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: number }).statusCode)
            : undefined;
        const isTransient = !statusCode || statusCode >= 500 || statusCode === 429;

        this.logger.warn(
          JSON.stringify({
            event: 'transactional_email_attempt_failed',
            provider: this.provider.name,
            tag: message.tag,
            recipientDomain: extractRecipientDomain(message.to),
            attempt,
            statusCode: statusCode ?? 'network',
            willRetry: isTransient && attempt < this.maxAttempts,
          }),
        );

        if (!isTransient || attempt >= this.maxAttempts) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, this.baseRetryDelayMs * attempt));
      }
    }

    throw lastError instanceof Error ? lastError : new Error('No fue posible enviar el correo transaccional');
  }

  private resolveProvider(): EmailProvider {
    const configured = (
      this.configService?.get<string>('EMAIL_PROVIDER') ??
      process.env.EMAIL_PROVIDER ??
      'console'
    )
      .trim()
      .toLowerCase();
    const apiKey = (
      this.configService?.get<string>('RESEND_API_KEY') ??
      process.env.RESEND_API_KEY ??
      ''
    ).trim();
    const from = (
      this.configService?.get<string>('EMAIL_FROM') ??
      process.env.EMAIL_FROM ??
      'SAC <no-reply@sac.local>'
    ).trim();

    if (configured === 'resend') {
      if (!apiKey) {
        this.logger.warn(
          'EMAIL_PROVIDER=resend configurado sin RESEND_API_KEY; usando console-dev para evitar fallos silenciosos sin credenciales',
        );
        return new ConsoleEmailProvider();
      }
      return new ResendEmailProvider({ apiKey, from });
    }

    return new ConsoleEmailProvider();
  }
}

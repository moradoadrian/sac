import { Injectable, Logger } from '@nestjs/common';

export interface PasswordResetEmailPayload {
  to: string;
  recipientName: string;
  resetUrl: string;
  expiresInMinutes: number;
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  /**
   * Punto de integración preparado para conectar un proveedor de correo
   * (Resend, AWS SES, SendGrid o SMTP) en producción.
   * Nunca registra tokens ni enlaces sensibles en los logs.
   */
  async sendPasswordResetEmail(payload: PasswordResetEmailPayload): Promise<void> {
    this.logger.log(
      JSON.stringify({
        event: 'password_reset_email_queued',
        recipientDomain: payload.to.split('@')[1] ?? 'unknown',
        expiresInMinutes: payload.expiresInMinutes,
        provider: 'noop-dev-adapter',
      }),
    );
  }
}

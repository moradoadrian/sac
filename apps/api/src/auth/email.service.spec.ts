import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ConsoleEmailProvider,
  EmailProvider,
  EmailService,
  ResendEmailProvider,
} from './email.service';

describe('EmailService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('usa console-dev por defecto sin enviar correos reales ni registrar tokens en logs', async () => {
    const logSpy = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const service = new EmailService();

    const secretToken = 'SUPER_SECRET_RESET_TOKEN_1234567890';
    const result = await service.sendPasswordResetEmail({
      to: 'residente@example.com',
      recipientName: 'Ana <script>alert(1)</script>',
      resetUrl: `https://sac.example.com/reset-password?token=${secretToken}`,
      expiresInMinutes: 30,
    });

    expect(service.getActiveProviderName()).toBe('console-dev');
    expect(result.simulated).toBe(true);
    expect(result.provider).toBe('console-dev');

    const serializedLogs = logSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(serializedLogs).not.toContain(secretToken);
    expect(serializedLogs).not.toContain('reset-password?token=');
    expect(serializedLogs).toContain('example.com');
  });

  it('genera plantillas HTML (escapadas) y texto plano para reset y confirmación de correo', async () => {
    const captured: Array<{ subject: string; html: string; text: string; tag: string }> = [];
    const mockProvider: EmailProvider = {
      name: 'mock-provider',
      send: jest.fn(async (msg) => {
        captured.push({ subject: msg.subject, html: msg.html, text: msg.text, tag: msg.tag });
        return { provider: 'mock-provider', messageId: 'msg-1', simulated: false };
      }),
    };

    const service = new EmailService(undefined, mockProvider);
    await service.sendPasswordResetEmail({
      to: 'user@example.com',
      recipientName: 'Luis <Admin>',
      resetUrl: 'https://sac.example.com/reset-password?token=abc',
      expiresInMinutes: 30,
    });
    await service.sendEmailConfirmationEmail({
      to: 'user@example.com',
      recipientName: 'Luis <Admin>',
      confirmUrl: 'https://sac.example.com/confirm?token=xyz',
      expiresInHours: 24,
    });

    expect(captured).toHaveLength(2);
    expect(captured[0].tag).toBe('password_reset');
    expect(captured[0].html).toContain('Luis &lt;Admin&gt;');
    expect(captured[0].html).not.toContain('<Admin>');
    expect(captured[0].text).toContain('30 minutos');

    expect(captured[1].tag).toBe('email_confirmation');
    expect(captured[1].html).toContain('Confirmar correo');
    expect(captured[1].text).toContain('24 horas');
  });

  it('reintenta ante errores transitorios 5xx en ResendEmailProvider y falla inmediatamente ante 4xx', async () => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    let callCount = 0;
    const flakyFetch = jest.fn(async () => {
      callCount += 1;
      if (callCount < 3) {
        return { ok: false, status: 503, json: async () => ({}) } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ id: 're_ok_123' }) } as Response;
    }) as unknown as typeof fetch;

    const provider = new ResendEmailProvider({
      apiKey: 're_test_key_123456',
      from: 'SAC <no-reply@sac.example.com>',
      fetchImpl: flakyFetch,
    });
    const service = new EmailService(undefined, provider);

    const res = await service.sendPasswordResetEmail({
      to: 'user@example.com',
      recipientName: 'Carlos',
      resetUrl: 'https://sac.example.com/reset-password?token=tok1',
      expiresInMinutes: 30,
    });

    expect(callCount).toBe(3);
    expect(res).toEqual({ provider: 'resend', messageId: 're_ok_123', simulated: false });

    // Error 400 -> no debe reintentar
    const badRequestFetch = jest.fn(async () => ({
      ok: false,
      status: 400,
      json: async () => ({}),
    })) as unknown as typeof fetch;
    const service400 = new EmailService(
      undefined,
      new ResendEmailProvider({
        apiKey: 're_test_key_123456',
        from: 'SAC <no-reply@sac.example.com>',
        fetchImpl: badRequestFetch,
      }),
    );

    await expect(
      service400.sendPasswordResetEmail({
        to: 'user@example.com',
        recipientName: 'Carlos',
        resetUrl: 'https://sac.example.com/reset-password?token=tok2',
        expiresInMinutes: 30,
      }),
    ).rejects.toThrow(/HTTP 400/);
    expect(badRequestFetch).toHaveBeenCalledTimes(1);
  });

  it('selecciona ResendEmailProvider solo cuando EMAIL_PROVIDER=resend y RESEND_API_KEY están configurados', () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    const configMissingKey = {
      get: (k: string) => (k === 'EMAIL_PROVIDER' ? 'resend' : undefined),
    } as unknown as ConfigService;
    expect(new EmailService(configMissingKey).getActiveProviderName()).toBe(
      new ConsoleEmailProvider().name,
    );

    const configComplete = {
      get: (k: string) =>
        ({
          EMAIL_PROVIDER: 'resend',
          RESEND_API_KEY: 're_live_1234567890',
          EMAIL_FROM: 'SAC <no-reply@sac.example.com>',
        })[k],
    } as unknown as ConfigService;
    expect(new EmailService(configComplete).getActiveProviderName()).toBe('resend');
  });
});

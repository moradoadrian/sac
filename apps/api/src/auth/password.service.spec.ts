import { PasswordService } from './password.service';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('hashes passwords using Argon2id and verifies them correctly', async () => {
    const hash = await service.hash('SacSecure#2026');
    expect(hash.startsWith('$argon2id$')).toBe(true);

    await expect(service.verify(hash, 'SacSecure#2026')).resolves.toBe(true);
    await expect(service.verify(hash, 'WrongPassword#1')).resolves.toBe(false);
  });

  it('produces deterministic SHA-256 hashes for opaque tokens', () => {
    const token = service.generateOpaqueToken(32);
    expect(token).toHaveLength(64);
    expect(service.hashToken(token)).toBe(service.hashToken(token));
    expect(service.hashToken(token)).not.toBe(token);
  });
});

import { Injectable } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export interface GeneratedQrToken {
  rawToken: string;
  tokenHash: string;
}

@Injectable()
export class QrTokenService {
  /**
   * Genera un token opaco de 256 bits criptográficamente seguro (sin PII ni IDs internos).
   * Solo `tokenHash` (SHA-256) se persiste en PostgreSQL; `rawToken` se entrega una sola vez.
   */
  generate(): GeneratedQrToken {
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = this.hash(rawToken);
    return { rawToken, tokenHash };
  }

  hash(rawToken: string): string {
    return createHash('sha256').update(rawToken.trim()).digest('hex');
  }

  safeEqualsHash(hashA: string, hashB: string): boolean {
    const bufA = Buffer.from(hashA, 'utf8');
    const bufB = Buffer.from(hashB, 'utf8');
    if (bufA.length === 0 || bufA.length !== bufB.length) {
      return false;
    }
    return timingSafeEqual(bufA, bufB);
  }
}

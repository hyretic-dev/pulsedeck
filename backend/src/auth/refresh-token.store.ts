/**
 * Port für die serverseitige Ablage von Refresh-Tokens.
 * Es werden ausschließlich Hashes gespeichert, nie Klartext-Tokens.
 */
export interface RefreshTokenStore {
  save(userId: string, tokenHash: string, expiresAt: Date, mfa?: boolean): Promise<void>;
  /** Verbraucht das Token atomar: Bei parallelen Aufrufen gewinnt genau einer. */
  consume(tokenHash: string): Promise<{ userId: string; mfa: boolean } | null>;
  deleteByHash(tokenHash: string): Promise<void>;
  deleteAllForUser(userId: string): Promise<void>;
}

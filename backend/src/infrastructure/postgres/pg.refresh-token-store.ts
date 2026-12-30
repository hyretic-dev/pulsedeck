import type { Pool } from 'pg';

import type { RefreshTokenStore } from '../../auth/refresh-token.store';

export class PgRefreshTokenStore implements RefreshTokenStore {
  constructor(private readonly pool: Pool) {}

  async save(userId: string, tokenHash: string, expiresAt: Date, mfa = false): Promise<void> {
    await this.pool.query(
      'INSERT INTO refresh_tokens (token_hash, user_id, expires_at, mfa) VALUES ($1, $2, $3, $4)',
      [tokenHash, userId, expiresAt, mfa]
    );
  }

  async consume(tokenHash: string): Promise<{ userId: string; mfa: boolean } | null> {
    const result = await this.pool.query<{ user_id: string; mfa: boolean }>(
      'DELETE FROM refresh_tokens WHERE token_hash = $1 AND expires_at > now() RETURNING user_id, mfa',
      [tokenHash]
    );
    const zeile = result.rows[0];
    return zeile ? { userId: zeile.user_id, mfa: zeile.mfa } : null;
  }

  async deleteByHash(tokenHash: string): Promise<void> {
    await this.pool.query('DELETE FROM refresh_tokens WHERE token_hash = $1', [tokenHash]);
  }

  async deleteAllForUser(userId: string): Promise<void> {
    await this.pool.query('DELETE FROM refresh_tokens WHERE user_id = $1', [userId]);
  }
}

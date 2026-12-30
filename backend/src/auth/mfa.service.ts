import { createHash, randomBytes } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';

import { inTransaction } from '../common/db';
import { SECRET_BOX, type SecretBox } from '../common/secret-box';
import { PG_POOL } from '../infrastructure/postgres/pg.pool';

import { AuthError } from './auth.error';
import { AuthService, type AuthSession } from './auth.service';
import { base32, otpauthUri, passenderSchritt } from './totp';

export interface MfaStatus {
  enabled: boolean;
  /** Diese Sitzung hat den zweiten Faktor bestanden. */
  verified: boolean;
  recoveryCodesLeft: number;
}

interface Zeile {
  secret: string | null;
  pending_secret: string | null;
  last_step: string;
}

const ANZAHL_CODES = 10;
const kontext = (userId: string) => `mfa:${userId}`;
const normalisiere = (code: string) => code.toUpperCase().replace(/[\s-]/g, '');
const hash = (code: string) => createHash('sha256').update(normalisiere(code)).digest('hex');
const falscherCode = () => new AuthError('mfa_invalid', 'Der Code ist falsch, abgelaufen oder schon benutzt', 403);
export const mfaNoetig = () => new AuthError('mfa_required', 'Bestätige die Anmeldung zuerst mit dem Code aus deiner Authenticator-App', 403);

/**
 * Zweiter Faktor der Plattformadministration. Ohne ihn lässt der PlatformAdminGuard keine Sitzung in den Admin-Bereich, gleich ob sie
 * per Passwort, Anmelde-Link oder Passwort-Reset entstand. Abschalten geht nur auf dem Server (create-admin.main.js --reset-2fa).
 */
@Injectable()
export class MfaService {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    @Inject(SECRET_BOX) private readonly box: SecretBox,
    private readonly auth: AuthService
  ) {}

  async status(userId: string, verified: boolean): Promise<MfaStatus> {
    const { rows } = await this.pool.query<{ enabled: boolean; codes: number }>(
      `SELECT EXISTS (SELECT 1 FROM auth_mfa WHERE user_id = $1 AND secret IS NOT NULL) AS enabled,
              (SELECT count(*)::int FROM auth_recovery_codes WHERE user_id = $1) AS codes`,
      [userId]
    );
    return { enabled: rows[0].enabled, verified, recoveryCodesLeft: rows[0].codes };
  }

  /** Neues Geheimnis, wirksam erst mit `aktiviere`. Ein Gerätewechsel braucht eine Sitzung mit zweitem Faktor. */
  async richteEin(userId: string, mfa: boolean, passwort: string): Promise<{ secret: string; uri: string }> {
    const { email } = await this.auth.pruefePasswort(userId, passwort);
    const secret = base32(randomBytes(20));
    const { rowCount } = await this.pool.query(
      `INSERT INTO auth_mfa (user_id, pending_secret) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET pending_secret = EXCLUDED.pending_secret WHERE auth_mfa.secret IS NULL OR $3`,
      [userId, this.box.seal(secret, kontext(userId)), mfa]
    );
    if (!rowCount) throw mfaNoetig();
    return { secret, uri: otpauthUri(secret, email) };
  }

  /** Bestätigt das neue Geheimnis, ersetzt die Wiederherstellungscodes und beendet alle anderen Sitzungen. */
  async aktiviere(userId: string, mfa: boolean, code: string): Promise<AuthSession & { recoveryCodes: string[] }> {
    const recoveryCodes = await inTransaction(this.pool, async (db) => {
      const zeile = await this.sperre(db, userId);
      if (zeile?.secret && !mfa) throw mfaNoetig();
      const schritt = zeile?.pending_secret ? passenderSchritt(this.box.open(zeile.pending_secret, kontext(userId)), normalisiere(code), 0) : null;
      if (schritt === null) throw falscherCode();
      await db.query('UPDATE auth_mfa SET secret = pending_secret, pending_secret = NULL, last_step = $2, activated_at = now() WHERE user_id = $1', [userId, schritt]);
      await db.query('DELETE FROM refresh_tokens WHERE user_id = $1', [userId]);
      await db.query('UPDATE auth_users SET token_version = token_version + 1, updated_at = now() WHERE id = $1', [userId]);
      return this.ersetzeCodes(db, userId);
    });
    return { ...(await this.auth.stelleSitzungAus(userId, true)), recoveryCodes };
  }

  /** Zweiter Schritt der Anmeldung: Code aus der App oder ein Wiederherstellungscode, beide nur einmal gültig. */
  async bestaetige(userId: string, code: string): Promise<AuthSession> {
    await inTransaction(this.pool, async (db) => {
      const zeile = await this.sperre(db, userId);
      if (!zeile?.secret) throw falscherCode();
      if (await this.verbraucheCode(db, userId, zeile, code)) return;
      const { rowCount } = await db.query('DELETE FROM auth_recovery_codes WHERE user_id = $1 AND code_hash = $2', [userId, hash(code)]);
      if (!rowCount) throw falscherCode();
    });
    return this.auth.stelleSitzungAus(userId, true);
  }

  async neueCodes(userId: string, mfa: boolean, code: string): Promise<{ recoveryCodes: string[] }> {
    if (!mfa) throw mfaNoetig();
    const recoveryCodes = await inTransaction(this.pool, async (db) => {
      const zeile = await this.sperre(db, userId);
      if (!zeile?.secret || !(await this.verbraucheCode(db, userId, zeile, code))) throw falscherCode();
      return this.ersetzeCodes(db, userId);
    });
    return { recoveryCodes };
  }

  /** Zeilensperre: Parallele Anfragen mit demselben Code laufen nacheinander, nur die erste gelingt. */
  private async sperre(db: PoolClient, userId: string): Promise<Zeile | undefined> {
    return (await db.query<Zeile>('SELECT secret, pending_secret, last_step FROM auth_mfa WHERE user_id = $1 FOR UPDATE', [userId])).rows[0];
  }

  private async verbraucheCode(db: PoolClient, userId: string, zeile: Zeile, code: string): Promise<boolean> {
    const schritt = passenderSchritt(this.box.open(zeile.secret as string, kontext(userId)), normalisiere(code), Number(zeile.last_step));
    if (schritt === null) return false;
    await db.query('UPDATE auth_mfa SET last_step = $2 WHERE user_id = $1', [userId, schritt]);
    return true;
  }

  private async ersetzeCodes(db: PoolClient, userId: string): Promise<string[]> {
    // 80 Bit je Code: Ein schneller Hash genügt, Raten ist aussichtslos.
    const codes = Array.from({ length: ANZAHL_CODES }, () => (base32(randomBytes(10)).match(/.{4}/g) as string[]).join('-'));
    await db.query('DELETE FROM auth_recovery_codes WHERE user_id = $1', [userId]);
    await db.query('INSERT INTO auth_recovery_codes (user_id, code_hash) SELECT $1, unnest($2::text[])', [userId, codes.map(hash)]);
    return codes;
  }
}

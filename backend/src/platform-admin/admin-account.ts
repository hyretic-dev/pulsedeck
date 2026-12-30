import { randomBytes } from 'node:crypto';

import type { Pool } from 'pg';

import { ADMIN_PASSWORT_MIN } from '../auth/auth.service';
import { BcryptPasswordHasher } from '../auth/password-hasher';
import { inTransaction } from '../common/db';

export interface AdminKontoEingabe {
  email: string;
  /** Ohne Angabe wird ein zufälliges erzeugt. */
  passwort?: string;
  /** Vorhandenes Konto übernehmen: Passwort neu setzen und zum Administrator machen (Zugang verloren). */
  zuruecksetzen?: boolean;
}

/** Entfernt den zweiten Faktor (Gerät und Codes verloren) und beendet alle Sitzungen; eingerichtet wird er bei der nächsten Anmeldung neu. */
export async function setzeZweitenFaktorZurueck(pool: Pool, eingabe: string): Promise<void> {
  await inTransaction(pool, async (db) => {
    const { rows } = await db.query<{ id: string }>('UPDATE auth_users SET token_version = token_version + 1, updated_at = now() WHERE email = $1 AND is_platform_admin RETURNING id', [eingabe.trim().toLowerCase()]);
    if (!rows[0]) throw new Error('Kein Admin-Konto mit dieser E-Mail-Adresse');
    for (const tabelle of ['auth_mfa', 'auth_recovery_codes', 'refresh_tokens']) await db.query(`DELETE FROM ${tabelle} WHERE user_id = $1`, [rows[0].id]);
    await db.query('DELETE FROM rate_limits WHERE key = ANY($1::text[])', [[`mfa:${rows[0].id}`, `mfa-day:${rows[0].id}`]]);
  });
}

/** Legt das Konto der Plattformadministration an. Bestehende Konten werden nur mit `zuruecksetzen` angefasst. */
export async function legeAdminKontoAn(pool: Pool, eingabe: AdminKontoEingabe): Promise<{ email: string; passwort: string; neu: boolean }> {
  const email = eingabe.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Ungültige E-Mail-Adresse');
  const passwort = eingabe.passwort ?? randomBytes(18).toString('base64url');
  if (passwort.length < ADMIN_PASSWORT_MIN || Buffer.byteLength(passwort) > 72) throw new Error(`Das Passwort muss mindestens ${ADMIN_PASSWORT_MIN} Zeichen und höchstens 72 Bytes lang sein`);
  const hash = new BcryptPasswordHasher().hash(passwort);

  return inTransaction(pool, async (db) => {
    const vorhanden = await db.query<{ id: string }>('SELECT id FROM auth_users WHERE email = $1 FOR UPDATE', [email]);
    const id = vorhanden.rows[0]?.id;
    if (!id) {
      await db.query('INSERT INTO auth_users (email, password_hash, email_verified, is_platform_admin) VALUES ($1, $2, true, true)', [email, hash]);
      return { email, passwort, neu: true };
    }
    if (!eingabe.zuruecksetzen) throw new Error(`Das Konto ${email} existiert bereits. Mit --reset wird sein Passwort neu gesetzt und es wird Plattformadministrator.`);
    await db.query('UPDATE auth_users SET password_hash = $2, password_set = true, email_verified = true, is_blocked = false, is_platform_admin = true, token_version = token_version + 1, updated_at = now() WHERE id = $1', [id, hash]);
    await db.query('DELETE FROM refresh_tokens WHERE user_id = $1', [id]);
    await db.query('DELETE FROM verification_tokens WHERE user_id = $1', [id]);
    return { email, passwort, neu: false };
  });
}

import { randomBytes } from 'node:crypto';

import type { Pool, PoolClient } from 'pg';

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

function pruefeEingabe(eingabe: string, passwort: string): string {
  const email = eingabe.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Ungültige E-Mail-Adresse');
  if (passwort.length < ADMIN_PASSWORT_MIN || Buffer.byteLength(passwort) > 72) throw new Error(`Das Passwort muss mindestens ${ADMIN_PASSWORT_MIN} Zeichen und höchstens 72 Bytes lang sein`);
  return email;
}

async function fuegeAdminEin(db: PoolClient, email: string, hash: string): Promise<string> {
  const { rows } = await db.query<{ id: string }>('INSERT INTO auth_users (email, password_hash, email_verified, is_platform_admin) VALUES ($1, $2, true, true) RETURNING id', [email, hash]);
  return rows[0].id;
}

/**
 * Erstes Admin-Konto aus der Umgebung (PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD), läuft bei jedem Start. Gibt es schon irgendein
 * Admin-Konto, passiert nichts: Sonst setzte ein Deployment geänderte Zugangsdaten zurück oder legte nach einer Adressänderung ein
 * zweites Konto mit dem Startpasswort an. Ein normales Konto mit dieser Adresse wird nie übernommen.
 * Liefert die ID des neuen Kontos oder null.
 */
export async function legeErstesAdminKontoAn(pool: Pool, eingabe: { email: string; passwort: string }): Promise<string | null> {
  return inTransaction(pool, async (db) => {
    // mehrere Instanzen können gleichzeitig starten
    await db.query("SELECT pg_advisory_xact_lock(hashtext('platform_admin_initial'))");
    if ((await db.query('SELECT 1 FROM auth_users WHERE is_platform_admin LIMIT 1')).rowCount) return null;
    const email = pruefeEingabe(eingabe.email, eingabe.passwort);
    if ((await db.query('SELECT 1 FROM auth_users WHERE email = $1', [email])).rowCount) {
      throw new Error('Unter PLATFORM_ADMIN_EMAIL gibt es schon ein normales Konto. Andere Adresse setzen oder es mit create-admin.main.js --email … --reset zum Admin-Konto machen');
    }
    return fuegeAdminEin(db, email, new BcryptPasswordHasher().hash(eingabe.passwort));
  });
}

/** Legt das Konto der Plattformadministration an. Bestehende Konten werden nur mit `zuruecksetzen` angefasst. */
export async function legeAdminKontoAn(pool: Pool, eingabe: AdminKontoEingabe): Promise<{ email: string; passwort: string; neu: boolean }> {
  const passwort = eingabe.passwort ?? randomBytes(18).toString('base64url');
  const email = pruefeEingabe(eingabe.email, passwort);
  const hash = new BcryptPasswordHasher().hash(passwort);

  return inTransaction(pool, async (db) => {
    const vorhanden = await db.query<{ id: string }>('SELECT id FROM auth_users WHERE email = $1 FOR UPDATE', [email]);
    const id = vorhanden.rows[0]?.id;
    if (!id) {
      await fuegeAdminEin(db, email, hash);
      return { email, passwort, neu: true };
    }
    if (!eingabe.zuruecksetzen) throw new Error(`Das Konto ${email} existiert bereits. Mit --reset wird sein Passwort neu gesetzt und es wird Plattformadministrator.`);
    await db.query('UPDATE auth_users SET password_hash = $2, password_set = true, email_verified = true, is_blocked = false, is_platform_admin = true, token_version = token_version + 1, updated_at = now() WHERE id = $1', [id, hash]);
    await db.query('DELETE FROM refresh_tokens WHERE user_id = $1', [id]);
    await db.query('DELETE FROM verification_tokens WHERE user_id = $1', [id]);
    return { email, passwort, neu: false };
  });
}

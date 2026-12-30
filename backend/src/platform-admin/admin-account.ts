import { createHash, randomBytes } from 'node:crypto';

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

/** Legt das Admin-Konto an oder macht ein vorhandenes dazu: Passwort neu, alle Sitzungen, offenen Links und Anmeldesperren weg. Der zweite Faktor bleibt. */
async function setzeAdmin(db: PoolClient, email: string, hash: string): Promise<{ id: string; neu: boolean }> {
  const vorhanden = await db.query<{ id: string }>('SELECT id FROM auth_users WHERE email = $1 FOR UPDATE', [email]);
  let id = vorhanden.rows[0]?.id;
  const neu = !id;
  if (neu) {
    id = (await db.query<{ id: string }>('INSERT INTO auth_users (email, password_hash, email_verified, is_platform_admin) VALUES ($1, $2, true, true) RETURNING id', [email, hash])).rows[0].id;
  } else {
    await db.query('UPDATE auth_users SET password_hash = $2, password_set = true, email_verified = true, is_blocked = false, is_platform_admin = true, token_version = token_version + 1, updated_at = now() WHERE id = $1', [id, hash]);
    await db.query('DELETE FROM refresh_tokens WHERE user_id = $1', [id]);
    await db.query('DELETE FROM verification_tokens WHERE user_id = $1', [id]);
  }
  await db.query('DELETE FROM rate_limits WHERE starts_with(key, $1)', [`login:${email}:`]);
  return { id, neu };
}

export type UmgebungsErgebnis = { uebernommen: false } | { uebernommen: true; userId: string; neu: boolean; weitereAdmins: number };

/**
 * Admin-Konto aus der Umgebung (PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD), läuft bei jedem Start. Neue oder geänderte Werte gelten
 * genau einmal, auch für ein vorhandenes Konto mit dieser Adresse (wie `--reset`); wer die Umgebung setzen kann, hat ohnehin vollen
 * Zugriff. Unveränderte Werte bewirken nichts: Ein Deployment setzt in der Oberfläche geänderte Zugangsdaten nicht zurück.
 */
export async function uebernehmeAdminAusUmgebung(pool: Pool, eingabe: { email: string; passwort: string }): Promise<UmgebungsErgebnis> {
  const email = pruefeEingabe(eingabe.email, eingabe.passwort);
  // Vorab-Hash, weil bcrypt nur 72 Bytes berücksichtigt
  const werte = createHash('sha256').update(`${email}\n${eingabe.passwort}`).digest('hex');
  const hasher = new BcryptPasswordHasher();
  return inTransaction(pool, async (db) => {
    // mehrere Instanzen können gleichzeitig starten
    await db.query("SELECT pg_advisory_xact_lock(hashtext('platform_admin_env'))");
    const { rows } = await db.query<{ fingerprint: string }>('SELECT fingerprint FROM platform_admin_env');
    if (rows[0] && hasher.verify(werte, rows[0].fingerprint)) return { uebernommen: false };
    const { id, neu } = await setzeAdmin(db, email, hasher.hash(eingabe.passwort));
    await db.query('INSERT INTO platform_admin_env (fingerprint) VALUES ($1) ON CONFLICT (id) DO UPDATE SET fingerprint = EXCLUDED.fingerprint, applied_at = now()', [hasher.hash(werte)]);
    const weitere = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM auth_users WHERE is_platform_admin AND id <> $1', [id]);
    return { uebernommen: true, userId: id, neu, weitereAdmins: weitere.rows[0].n };
  });
}

/** Legt das Konto der Plattformadministration an. Bestehende Konten werden nur mit `zuruecksetzen` angefasst. */
export async function legeAdminKontoAn(pool: Pool, eingabe: AdminKontoEingabe): Promise<{ email: string; passwort: string; neu: boolean }> {
  const passwort = eingabe.passwort ?? randomBytes(18).toString('base64url');
  const email = pruefeEingabe(eingabe.email, passwort);
  const hash = new BcryptPasswordHasher().hash(passwort);

  return inTransaction(pool, async (db) => {
    if (!eingabe.zuruecksetzen && (await db.query('SELECT 1 FROM auth_users WHERE email = $1', [email])).rowCount) {
      throw new Error(`Das Konto ${email} existiert bereits. Mit --reset wird sein Passwort neu gesetzt und es wird Plattformadministrator.`);
    }
    const { neu } = await setzeAdmin(db, email, hash);
    return { email, passwort, neu };
  });
}

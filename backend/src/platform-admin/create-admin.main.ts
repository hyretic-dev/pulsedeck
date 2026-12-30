import { Pool } from 'pg';

import { SecurityLog } from '../common/security-log';
import { logUmgebung } from '../config/configuration';

import { legeAdminKontoAn, legeErstesAdminKontoAn, setzeZweitenFaktorZurueck } from './admin-account';

/**
 * Legt das Konto für den Admin-Bereich (`/admin`) an. Aufruf im Backend-Container, Verbindung über DATABASE_URL:
 *   node dist/platform-admin/create-admin.main.js --email admin@example.org [--reset]
 *   … --email admin@example.org --reset-2fa   (Authenticator-App und Wiederherstellungscodes verloren; Passwort bleibt)
 *   … --initial   (vom Entrypoint bei jedem Start: erstes Konto aus PLATFORM_ADMIN_EMAIL und PLATFORM_ADMIN_PASSWORD, solange es keines gibt)
 * Das Passwort kommt aus PLATFORM_ADMIN_PASSWORD (nicht als Argument: Argumente stehen in der Prozessliste); ohne die Variable wird
 * eines erzeugt und einmalig ausgegeben. Danach in der Oberfläche unter „Mein Konto“ ändern.
 */
async function legeErstesAn(): Promise<void> {
  const { DATABASE_URL, PLATFORM_ADMIN_EMAIL: email, PLATFORM_ADMIN_PASSWORD: passwort } = process.env;
  if (!email || !passwort) return; // nur eines gesetzt: z. B. Passwort nach der Einrichtung entfernt
  const pool = new Pool({ connectionString: DATABASE_URL, max: 1 });
  try {
    const userId = await legeErstesAdminKontoAn(pool, { email, passwort });
    if (!userId) return;
    new SecurityLog({
      service: 'pulsedeck-backend',
      env: logUmgebung(process.env.NODE_ENV),
      write: (zeile) => process.stdout.write(`${zeile}\n`),
      now: () => new Date(),
      drossel: { max: 1, fensterMs: 60_000, maxQuellen: 1 },
    }).schreibe({ event: 'admin.user_created', outcome: 'success', userId });
    console.log('Admin-Konto aus PLATFORM_ADMIN_EMAIL angelegt. Jetzt unter /admin anmelden und den zweiten Faktor einrichten.');
  } finally {
    await pool.end();
  }
}

async function main(): Promise<void> {
  if (process.argv.includes('--initial')) return legeErstesAn();
  const i = process.argv.indexOf('--email');
  const email = i >= 0 ? process.argv[i + 1] : undefined;
  if (!email || !process.env.DATABASE_URL) {
    console.error('Aufruf: DATABASE_URL=… [PLATFORM_ADMIN_PASSWORD=…] node dist/platform-admin/create-admin.main.js --email <E-Mail> [--reset | --reset-2fa]');
    process.exit(2);
  }
  const vorgabe = process.env.PLATFORM_ADMIN_PASSWORD || undefined;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  try {
    if (process.argv.includes('--reset-2fa')) {
      await setzeZweitenFaktorZurueck(pool, email);
      console.log(`Zweiter Faktor für ${email} entfernt; er wird bei der nächsten Anmeldung neu eingerichtet.`);
      return;
    }
    const konto = await legeAdminKontoAn(pool, { email, passwort: vorgabe, zuruecksetzen: process.argv.includes('--reset') });
    console.log(`Admin-Konto ${konto.email} ${konto.neu ? 'angelegt' : 'zurückgesetzt'}.`);
    console.log(vorgabe ? 'Passwort: Wert aus PLATFORM_ADMIN_PASSWORD' : `Passwort (wird nur jetzt angezeigt): ${konto.passwort}`);
  } finally {
    await pool.end();
  }
}

main().catch((fehler: unknown) => {
  console.error(fehler instanceof Error ? fehler.message : String(fehler));
  process.exit(1);
});

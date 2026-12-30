import { Pool } from 'pg';

import { SecurityLog } from '../common/security-log';
import { logUmgebung } from '../config/configuration';

import { legeAdminKontoAn, setzeZweitenFaktorZurueck, uebernehmeAdminAusUmgebung } from './admin-account';

/**
 * Legt das Konto für den Admin-Bereich (`/admin`) an. Aufruf im Backend-Container, Verbindung über DATABASE_URL:
 *   node dist/platform-admin/create-admin.main.js --email admin@example.org [--reset]
 *   … --email admin@example.org --reset-2fa   (Authenticator-App und Wiederherstellungscodes verloren; Passwort bleibt)
 *   … --from-env   (vom Entrypoint bei jedem Start: Konto aus PLATFORM_ADMIN_EMAIL und PLATFORM_ADMIN_PASSWORD, einmal je Wertepaar)
 * Das Passwort kommt aus PLATFORM_ADMIN_PASSWORD (nicht als Argument: Argumente stehen in der Prozessliste); ohne die Variable wird
 * eines erzeugt und einmalig ausgegeben. Danach in der Oberfläche unter „Mein Konto“ ändern.
 */
async function ausUmgebung(): Promise<void> {
  const { DATABASE_URL, PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD } = process.env;
  // Beim Einfügen in eine Oberfläche rutschen leicht Leerzeichen oder Zeilenumbrüche mit
  const email = PLATFORM_ADMIN_EMAIL?.trim();
  const passwort = PLATFORM_ADMIN_PASSWORD?.trim();
  if (!email || !passwort) {
    if (email || passwort) console.log(`Admin-Konto: ${email ? 'PLATFORM_ADMIN_PASSWORD' : 'PLATFORM_ADMIN_EMAIL'} ist nicht gesetzt, nichts übernommen.`);
    return;
  }
  const pool = new Pool({ connectionString: DATABASE_URL, max: 1 });
  try {
    const ergebnis = await uebernehmeAdminAusUmgebung(pool, { email, passwort });
    if (!ergebnis.uebernommen) {
      console.log('Admin-Konto: Werte aus der Umgebung unverändert, nichts zu tun. Zugangsdaten aus der Oberfläche gelten weiter.');
      return;
    }
    new SecurityLog({
      service: 'pulsedeck-backend',
      env: logUmgebung(process.env.NODE_ENV),
      write: (zeile) => process.stdout.write(`${zeile}\n`),
      now: () => new Date(),
      drossel: { max: 1, fensterMs: 60_000, maxQuellen: 1 },
    }).schreibe({ event: ergebnis.neu ? 'admin.user_created' : 'admin.credentials_changed', outcome: 'success', userId: ergebnis.userId });
    console.log(`Admin-Konto aus PLATFORM_ADMIN_EMAIL ${ergebnis.neu ? 'angelegt' : 'übernommen (Konto gab es schon, Passwort neu gesetzt)'}. Jetzt unter /admin anmelden.`);
    if (ergebnis.weitereAdmins > 0) console.log(`Hinweis: Es gibt ${ergebnis.weitereAdmins} weitere Konten mit Admin-Rechten.`);
  } finally {
    await pool.end();
  }
}

async function main(): Promise<void> {
  if (process.argv.includes('--from-env')) return ausUmgebung();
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

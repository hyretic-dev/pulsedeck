import { Pool } from 'pg';

import { legeAdminKontoAn, setzeZweitenFaktorZurueck } from './admin-account';

/**
 * Legt das Konto für den Admin-Bereich (`/admin`) an. Aufruf im Backend-Container, Verbindung über DATABASE_URL:
 *   node dist/platform-admin/create-admin.main.js --email admin@example.org [--reset]
 *   … --email admin@example.org --reset-2fa   (Authenticator-App und Wiederherstellungscodes verloren; Passwort bleibt)
 * Das Passwort kommt aus PLATFORM_ADMIN_PASSWORD (nicht als Argument: Argumente stehen in der Prozessliste); ohne die Variable wird
 * eines erzeugt und einmalig ausgegeben. Danach in der Oberfläche unter „Mein Konto“ ändern.
 */
async function main(): Promise<void> {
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
    if (!vorgabe) console.log(`Passwort (wird nur jetzt angezeigt): ${konto.passwort}`);
  } finally {
    await pool.end();
  }
}

main().catch((fehler: unknown) => {
  console.error(fehler instanceof Error ? fehler.message : String(fehler));
  process.exit(1);
});

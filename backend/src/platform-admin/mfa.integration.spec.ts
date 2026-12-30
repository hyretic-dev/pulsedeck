import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import request from 'supertest';

import { BcryptPasswordHasher } from '../auth/password-hasher';
import { totp, zeitschritt } from '../auth/totp';
import { erstelleFixture, ids, type Fixture } from '../../test/fixture';
import { setzeZweitenFaktorZurueck } from './admin-account';

const ADMIN = ids.dora;
const PASSWORT = 'admin-passwort-1';

/** Zweiter Faktor der Plattformadministration (E47). Die Tests bauen aufeinander auf: einrichten, anmelden, wechseln, zurücksetzen. */
describe('Admin-Bereich: zweiter Faktor', () => {
  let f: Fixture;
  let geheimnis = '';
  let codes: string[] = [];
  const sql = (text: string, werte: unknown[] = []) => f.admin.query(text, werte);
  const post = (pfad: string, body: object, token?: string) => {
    const anfrage = request(f.app.getHttpServer()).post(`/api/v1${pfad}`).send(body);
    return token ? anfrage.set('Authorization', `Bearer ${token}`) : anfrage;
  };
  const hole = (pfad: string, token: string) => request(f.app.getHttpServer()).get(`/api/v1${pfad}`).set('Authorization', `Bearer ${token}`);
  const anmelden = async () => (await post('/auth/login', { email: 'dora@example.org', password: PASSWORT })).body as { accessToken: string; refreshToken: string };
  /** Aktueller Code; der letzte benutzte Zeitschritt wird vergessen, damit Tests nicht 30 Sekunden warten. */
  const code = async (g = geheimnis) => {
    await sql('UPDATE auth_mfa SET last_step = 0');
    return totp(g, zeitschritt());
  };
  const mitFaktor = async () => (await post('/auth/mfa/verify', { code: await code() }, (await anmelden()).accessToken)).body as { accessToken: string; refreshToken: string };

  beforeAll(async () => {
    f = await erstelleFixture('pd_admin_mfa', { rateLimits: { login: { max: 5, windowMs: 900_000 }, mail: { max: 50, windowMs: 900_000 } } });
    await sql('UPDATE auth_users SET is_platform_admin = true, password_hash = $2 WHERE id = $1', [ADMIN, new BcryptPasswordHasher().hash(PASSWORT)]);
  });
  afterAll(async () => {
    await f.schliessen();
  });
  beforeEach(async () => {
    await sql('DELETE FROM rate_limits');
  });

  it('lässt ohne zweiten Faktor nicht in den Admin-Bereich und richtet ihn nur mit Passwort ein', async () => {
    const { accessToken } = await anmelden();
    expect((await hole('/platform/tenants', accessToken)).body.code).toBe('mfa_required');
    expect((await hole('/auth/mfa', accessToken)).body).toEqual({ enabled: false, verified: false, recoveryCodesLeft: 0 });
    expect((await post('/auth/mfa/setup', { currentPassword: 'falsch' }, accessToken)).status).toBe(403);
    const einrichtung = await post('/auth/mfa/setup', { currentPassword: PASSWORT }, accessToken);
    expect(einrichtung.body.uri).toContain(`secret=${einrichtung.body.secret}`);
    geheimnis = einrichtung.body.secret;
    expect((await sql('SELECT pending_secret FROM auth_mfa')).rows[0].pending_secret).not.toContain(geheimnis);

    expect((await post('/auth/mfa/activate', { code: '000000' }, accessToken)).body.code).toBe('mfa_invalid');
    const aktiv = await post('/auth/mfa/activate', { code: totp(geheimnis, zeitschritt()) }, accessToken);
    expect(aktiv.status).toBe(200);
    codes = aktiv.body.recoveryCodes;
    expect(new Set(codes).size).toBe(10);
    expect(codes[0]).toMatch(/^([A-Z2-7]{4}-){3}[A-Z2-7]{4}$/);
    expect(JSON.stringify((await sql('SELECT * FROM auth_recovery_codes')).rows)).not.toContain(codes[0].replaceAll('-', ''));
    expect((await hole('/platform/tenants', accessToken)).status).toBe(401); // andere Sitzungen sind beendet
    expect((await hole('/platform/tenants', aktiv.body.accessToken)).status).toBe(200);
  });

  it('verlangt den Code nach jeder Art der Anmeldung; ein Code gilt nur einmal, auch parallel', async () => {
    const { accessToken } = await anmelden();
    await post('/auth/magic-link', { email: 'dora@example.org' });
    const perLink = (await post('/auth/magic-link/consume', { token: (f.pgApp.mailer.sendMagicLinkEmail.mock.calls.at(-1)![1] as string).split('token=')[1] })).body;
    for (const t of [accessToken, perLink.accessToken]) expect((await hole('/platform/tenants', t)).body.code).toBe('mfa_required');

    const c = await code();
    const parallel = await Promise.all([1, 2, 3].map(() => post('/auth/mfa/verify', { code: c }, accessToken)));
    expect(parallel.map((a) => a.status).sort()).toEqual([200, 403, 403]);
    const sitzung = parallel.find((a) => a.status === 200)!.body;
    expect((await hole('/platform/tenants', sitzung.accessToken)).status).toBe(200);
  });

  it('behält den Faktor beim Erneuern und beim Passwortwechsel, verschenkt ihn aber nicht', async () => {
    const ohne = await anmelden();
    const ohneNeu = (await post('/auth/refresh', { refreshToken: ohne.refreshToken })).body;
    expect((await hole('/platform/tenants', ohneNeu.accessToken)).body.code).toBe('mfa_required');
    const mit = await mitFaktor();
    const mitNeu = (await post('/auth/refresh', { refreshToken: mit.refreshToken })).body;
    expect((await hole('/platform/tenants', mitNeu.accessToken)).status).toBe(200);

    const wechselOhne = (await post('/auth/change-password', { oldPassword: PASSWORT, newPassword: PASSWORT }, ohneNeu.accessToken)).body;
    expect((await hole('/platform/tenants', wechselOhne.accessToken)).body.code).toBe('mfa_required');
    const mit2 = await mitFaktor();
    const wechselMit = (await post('/auth/change-password', { oldPassword: PASSWORT, newPassword: PASSWORT }, mit2.accessToken)).body;
    expect((await hole('/platform/tenants', wechselMit.accessToken)).status).toBe(200);
  });

  it('nimmt jeden Wiederherstellungscode genau einmal, auch klein und ohne Striche', async () => {
    const { accessToken } = await anmelden();
    const eingabe = codes[0].toLowerCase().replaceAll('-', ' ');
    expect((await post('/auth/mfa/verify', { code: eingabe }, accessToken)).status).toBe(200);
    expect((await post('/auth/mfa/verify', { code: eingabe }, accessToken)).body.code).toBe('mfa_invalid');
    expect((await hole('/auth/mfa', accessToken)).body.recoveryCodesLeft).toBe(9);
  });

  it('erlaubt Gerätewechsel und neue Codes nur mit bestandenem Faktor; bis zur Bestätigung gilt das alte Gerät', async () => {
    const { accessToken } = await anmelden();
    expect((await post('/auth/mfa/setup', { currentPassword: PASSWORT }, accessToken)).body.code).toBe('mfa_required');
    expect((await post('/auth/mfa/recovery-codes', { code: await code() }, accessToken)).body.code).toBe('mfa_required');

    const mit = await mitFaktor();
    const neu = (await post('/auth/mfa/recovery-codes', { code: await code() }, mit.accessToken)).body.recoveryCodes as string[];
    expect((await post('/auth/mfa/verify', { code: codes[1] }, accessToken)).body.code).toBe('mfa_invalid');
    codes = neu;

    const neuesGeheimnis = (await post('/auth/mfa/setup', { currentPassword: PASSWORT }, mit.accessToken)).body.secret;
    // Ein vorbereiteter Wechsel lässt sich nicht aus einer Sitzung ohne Faktor abschließen
    expect((await post('/auth/mfa/activate', { code: await code(neuesGeheimnis) }, accessToken)).body.code).toBe('mfa_required');
    await sql('DELETE FROM rate_limits');
    expect((await post('/auth/mfa/verify', { code: await code() }, accessToken)).status).toBe(200);
    expect((await post('/auth/mfa/activate', { code: await code(neuesGeheimnis) }, mit.accessToken)).status).toBe(200);
    geheimnis = neuesGeheimnis;
    await mitFaktor().then(async (s) => expect((await hole('/platform/tenants', s.accessToken)).status).toBe(200));
  });

  it('begrenzt das Raten je Konto, auch über mehrere Sitzungen und den ganzen Tag', async () => {
    const a = (await anmelden()).accessToken;
    const b = (await anmelden()).accessToken;
    const status: number[] = [];
    for (let i = 0; i < 7; i += 1) status.push((await post('/auth/mfa/verify', { code: '000000' }, i % 2 ? a : b)).status);
    expect(status).toEqual([403, 403, 403, 403, 403, 429, 429]);
    await sql("DELETE FROM rate_limits WHERE key LIKE 'mfa:%'");
    await sql("UPDATE rate_limits SET count = 20 WHERE key LIKE 'mfa-day:%'");
    expect((await post('/auth/mfa/verify', { code: await code() }, a)).status).toBe(429);
  });

  it('gilt auch für einen laufenden Support-Zugriff', async () => {
    const mit = await mitFaktor();
    expect((await post(`/platform/tenants/${ids.alpha}/support`, { reason: 'Ticket 1', minutes: 30 }, mit.accessToken)).status).toBe(201);
    expect((await hole(`/orgs/${ids.alpha}/members`, mit.accessToken)).status).toBe(200);
    expect((await hole(`/orgs/${ids.alpha}/members`, (await anmelden()).accessToken)).body.code).toBe('mfa_required');
  });

  it('ist für andere Konten nicht erreichbar', async () => {
    expect((await f.api('get', '/api/v1/auth/mfa', ids.olga)).status).toBe(403);
    expect((await f.api('post', '/api/v1/auth/mfa/setup', ids.olga, { currentPassword: 'x' })).status).toBe(403);
    expect((await f.api('get', '/api/v1/auth/mfa', null)).status).toBe(401);
  });

  it('lässt sich nur auf dem Server zurücksetzen und beendet dabei alle Sitzungen', async () => {
    const mit = await mitFaktor();
    const pool = new Pool({ connectionString: f.pgApp.config.databaseUrl, max: 1 });
    try {
      await expect(setzeZweitenFaktorZurueck(pool, 'olga@example.org')).rejects.toThrow('Kein Admin-Konto');
      await setzeZweitenFaktorZurueck(pool, 'Dora@example.org');
    } finally {
      await pool.end();
    }
    expect((await hole('/platform/tenants', mit.accessToken)).status).toBe(401);
    expect((await hole('/auth/mfa', (await anmelden()).accessToken)).body).toEqual({ enabled: false, verified: false, recoveryCodesLeft: 0 });
  });
});

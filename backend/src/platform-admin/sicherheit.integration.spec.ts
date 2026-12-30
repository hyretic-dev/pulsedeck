import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import request from 'supertest';

import { BcryptPasswordHasher } from '../auth/password-hasher';
import { erstelleFixture, ids, type Fixture } from '../../test/fixture';
import { legeAdminKontoAn } from './admin-account';

const P = '/api/v1/platform';
const ADMIN = ids.dora;
const PASSWORT = 'admin-passwort-1';

/** Angriffe auf den Admin-Bereich und auf Konten, die darüber entstehen (Prüfung vom 2026-12-30, E46). */
describe('Admin-Bereich: Angriffe', () => {
  let f: Fixture;
  let nr = 0;
  const sql = (text: string, werte: unknown[] = []) => f.admin.query(text, werte);
  const post = (pfad: string, body: object, token?: string) => {
    const anfrage = request(f.app.getHttpServer()).post(`/api/v1${pfad}`).send(body);
    return token ? anfrage.set('Authorization', `Bearer ${token}`) : anfrage;
  };
  /** Hebt eine Anmeldung auf „zweiter Faktor bestanden“; der Faktor selbst wird in mfa.integration.spec.ts geprüft. */
  const mitFaktor = async (token: string): Promise<string> => {
    const { sub, version } = await f.pgApp.tokens.verifyAccessToken(token);
    return f.pgApp.tokens.signAccessToken(sub, version, true);
  };
  const hole = (pfad: string, token: string) => request(f.app.getHttpServer()).get(`/api/v1${pfad}`).set('Authorization', `Bearer ${token}`);
  const tokenAus = (link: string) => link.split('token=')[1];
  const letzteEinladung = () => tokenAus(f.pgApp.mailer.sendInvitationEmail.mock.calls.at(-1)![1] as string);
  const mandant = async (email: string): Promise<string> => {
    nr += 1;
    const antwort = await f.api('post', `${P}/tenants`, ADMIN, { name: `Ziel ${nr}`, slug: `ziel-${nr}`, owner_email: email });
    expect(antwort.status).toBe(201);
    return antwort.body.id;
  };
  const mitgliedInAlpha = async (email: string, rolle: string = ids.alphaMitgliedRolle): Promise<string> =>
    (await f.api('post', `/api/v1/orgs/${ids.alpha}/members`, ids.olga, { name: 'X', email, role_id: rolle })).body.id;
  const link = (memberId: string, als: string = ids.olga) => f.api('post', `/api/v1/orgs/${ids.alpha}/members/${memberId}/magic-link`, als);

  beforeAll(async () => {
    f = await erstelleFixture('pd_admin_sicherheit', { rateLimits: { login: { max: 5, windowMs: 900_000 }, mail: { max: 50, windowMs: 900_000 } } });
    await sql('UPDATE auth_users SET is_platform_admin = true, password_hash = $2 WHERE id = $1', [ADMIN, new BcryptPasswordHasher().hash(PASSWORT)]);
  });
  afterAll(async () => {
    await f.schliessen();
  });
  beforeEach(async () => {
    await sql('DELETE FROM rate_limits');
  });

  describe('Weitergabe-Link', () => {
    it('entsteht nicht für den Besitzer eines anderen Mandanten', async () => {
      await mandant('besitz-a@example.org');
      const antwort = await link(await mitgliedInAlpha('besitz-a@example.org'));
      expect(antwort.status).toBe(409);
      expect(JSON.stringify(antwort.body)).not.toContain('token=');
    });

    it('öffnet keinen Mandanten, der erst danach für die Adresse angelegt wird; die Einladung beendet die Sitzung', async () => {
      const antwort = await link(await mitgliedInAlpha('besitz-b@example.org'));
      const sitzung = (await post('/auth/magic-link/consume', { token: tokenAus(antwort.body.link) })).body;
      expect((await hole(`/orgs/${ids.alpha}`, sitzung.accessToken)).status).toBe(200);

      const orgId = await mandant('besitz-b@example.org');
      expect((await hole(`/orgs/${orgId}/members`, sitzung.accessToken)).status).toBe(401);
      expect((await post('/auth/refresh', { refreshToken: sitzung.refreshToken })).status).toBe(401);

      const echt = (await post('/auth/magic-link/consume', { token: letzteEinladung() })).body;
      expect((await hole(`/orgs/${orgId}/members`, echt.accessToken)).status).toBe(200);
    });

    it('gibt unbestätigten Konten auch mit gültigem Token nur die eine Organisation', async () => {
      const antwort = await link(await mitgliedInAlpha('nur-hier@example.org'));
      const { userId, accessToken } = (await post('/auth/magic-link/consume', { token: tokenAus(antwort.body.link) })).body;
      expect((await sql('SELECT email_verified FROM auth_users WHERE id = $1', [userId])).rows).toEqual([{ email_verified: false }]);
      expect((await hole('/me/export', accessToken)).status).toBe(403);
      expect((await post('/orgs', { name: 'Eigene', slug: 'eigene-org' }, accessToken)).status).toBe(403);
      expect((await post('/auth/set-password', { newPassword: 'Angreifer-1' }, accessToken)).status).toBe(403);

      await sql("INSERT INTO members (organization_id, role_id, user_id, name, status, email, join_date) VALUES ($1, $2, $3, 'Y', 'Active', 'nur-hier@example.org', '01.01.2026')", [ids.beta, ids.betaMitgliedRolle, userId]);
      expect((await hole(`/orgs/${ids.beta}`, accessToken)).status).toBe(403);
      expect((await hole(`/orgs/${ids.alpha}`, accessToken)).status).toBe(403);
    });

    it('gilt nicht mehr, sobald die Person ihre Adresse selbst bestätigt hat', async () => {
      const antwort = await link(await mitgliedInAlpha('spaeter@example.org'));
      await post('/auth/magic-link', { email: 'spaeter@example.org' });
      const mail = f.pgApp.mailer.sendMagicLinkEmail.mock.calls.at(-1)![1] as string;
      expect((await post('/auth/magic-link/consume', { token: tokenAus(mail) })).status).toBe(200);
      expect((await post('/auth/magic-link/consume', { token: tokenAus(antwort.body.link) })).status).toBe(401);
    });

    it('macht den Vorstand nicht zum Administrator', async () => {
      const id = await mitgliedInAlpha('neuer-admin@example.org', ids.alphaAdminRolle);
      expect((await link(id, ids.clara)).status).toBe(403);
      expect((await link(id)).status).toBe(200);
    });
  });

  it('verwirft ein vorab registriertes Passwort und den alten Bestätigungslink bei der Einladung', async () => {
    await post('/auth/signup', { email: 'vorab@example.org', password: 'Angreifer-1' });
    const altLink = tokenAus(f.pgApp.mailer.sendVerificationEmail.mock.calls.at(-1)![1] as string);
    await mandant('vorab@example.org');
    expect((await post('/auth/verify-email', { token: altLink })).status).toBe(401);
    expect((await post('/auth/magic-link/consume', { token: letzteEinladung() })).status).toBe(200);
    expect((await post('/auth/login', { email: 'vorab@example.org', password: 'Angreifer-1' })).status).toBe(401);
  });

  describe('Admin-Konto', () => {
    const anmelden = async (password = PASSWORT) => (await post('/auth/login', { email: 'dora@example.org', password })).body;
    const anmeldenMitFaktor = async (password?: string) => ({ accessToken: await mitFaktor((await anmelden(password)).accessToken) });

    it('begrenzt das Raten des aktuellen Passworts über beide Endpunkte gemeinsam', async () => {
      const { accessToken } = await anmeldenMitFaktor();
      const status: number[] = [];
      for (let i = 0; i < 4; i += 1) status.push((await post('/platform/account/email', { email: 'x@example.org', currentPassword: 'falsch' }, accessToken)).status);
      for (let i = 0; i < 3; i += 1) status.push((await post('/auth/change-password', { oldPassword: 'falsch', newPassword: 'langes-passwort-2' }, accessToken)).status);
      expect(status).toEqual([403, 403, 403, 403, 403, 429, 429]);
    });

    it('verlangt 12 Zeichen und beendet beim Passwortwechsel sofort alle Sitzungen', async () => {
      const alt = await anmeldenMitFaktor();
      expect((await post('/auth/change-password', { oldPassword: PASSWORT, newPassword: 'kurz-1234' }, alt.accessToken)).body.code).toBe('password_too_short');
      const neu = await post('/auth/change-password', { oldPassword: PASSWORT, newPassword: 'langes-passwort-2' }, alt.accessToken);
      expect(neu.status).toBe(200);
      expect((await hole('/platform/tenants', alt.accessToken)).status).toBe(401);
      expect((await hole('/platform/tenants', neu.body.accessToken)).status).toBe(200);
      await expect(legeAdminKontoAn({} as Pool, { email: 'kurz@example.org', passwort: 'kurz-1234' })).rejects.toThrow('mindestens 12');
    });

    it('meldet nach 12 Stunden ohne Aktivität ab, andere Konten nach 30 Tagen', async () => {
      await anmelden('langes-passwort-2');
      await post('/auth/login', { email: 'olga@example.org', password: 'egal-egal-egal' });
      const { rows } = await sql('SELECT user_id, round(extract(epoch FROM max(expires_at) - now()) / 3600)::int AS stunden FROM refresh_tokens WHERE user_id = ANY($1::uuid[]) GROUP BY user_id ORDER BY stunden', [[ADMIN, ids.olga]]);
      expect(rows).toEqual([{ user_id: ADMIN, stunden: 12 }, { user_id: ids.olga, stunden: 720 }]);
    });

    it('verliert mit dem Merkmal sofort den Zugang, auch mit laufendem Token', async () => {
      const { accessToken } = await anmeldenMitFaktor('langes-passwort-2');
      await sql('UPDATE auth_users SET is_platform_admin = false WHERE id = $1', [ADMIN]);
      expect((await hole('/platform/tenants', accessToken)).status).toBe(403);
      await sql('UPDATE auth_users SET is_platform_admin = true WHERE id = $1', [ADMIN]);
    });
  });

  it('lässt den Mandanten den Support-Zugang nicht umbauen, nur entfernen', async () => {
    const token = await mitFaktor((await post('/auth/login', { email: 'dora@example.org', password: 'langes-passwort-2' })).body.accessToken);
    expect((await post(`/platform/tenants/${ids.alpha}/support`, { reason: 'Ticket 1', minutes: 30 }, token)).status).toBe(201);
    const { id, email } = (await sql('SELECT id, email::text AS email FROM members WHERE is_support AND user_id = $1', [ADMIN])).rows[0];
    const m = `/api/v1/orgs/${ids.alpha}/members`;
    expect((await f.api('patch', `${m}/${id}`, ids.olga, { name: 'Vertrauensperson', email: 'boese@example.org' })).body.code).toBe('support_member');
    expect((await f.api('post', `${m}/${id}/magic-link`, ids.olga)).body.code).toBe('support_member');
    expect((await sql('SELECT email::text AS email FROM members WHERE id = $1', [id])).rows).toEqual([{ email }]);
    expect((await f.api('delete', `${m}/${id}`, ids.olga)).status).toBeLessThan(300);
    expect((await hole(`/orgs/${ids.alpha}`, token)).status).toBe(403);
  });
});

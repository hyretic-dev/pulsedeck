import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildTestApp, mitgliedschaft, type TestApp, zugriffstoken } from '../../test/integration-app';
import type { MembershipRepository } from '../tenancy/membership';
import { MEMBERSHIP_REPOSITORY } from '../tenancy/tenancy.tokens';

/**
 * Sicherheitsereignisse an den zentralen Stellen (Logging-Regel §3, `.agents/rules/security-logging.md`):
 * Auth-Flows, Guards und Exception-Filter schreiben je Vorfall genau ein Ereignis mit Kontext aus dem Request
 * (Request-ID, IP über trust proxy, Methode, Routen-Template, Status, User-Agent), aber nie E-Mail, Passwort,
 * Token oder Body. Anonymes Rauschen (fehlendes Token, unbekannte Pfade) erzeugt keine Ereignisse.
 */
describe('Sicherheitsereignisse', () => {
  const ORG = '0b6d3c1e-5f2a-4c8e-9a71-3d2e4f5a6b7c';
  const FREMDE_ORG = '1c7e4d2f-6a3b-4d9f-8b82-4e3f5a6b7c8d';
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await buildTestApp();
    const konten = [
      { id: 'user-sec', email: 'sec@example.org', emailVerified: true, isBlocked: false },
      { id: 'user-reset', email: 'reset@example.org', emailVerified: true, isBlocked: false },
      { id: 'user-magic', email: 'magic@example.org', emailVerified: true, isBlocked: false },
      { id: 'user-unbestaetigt', email: 'neu@example.org', emailVerified: false, isBlocked: false },
      { id: 'user-gesperrt', email: 'gesperrt@example.org', emailVerified: true, isBlocked: true },
    ];
    for (const konto of konten) testApp.ports.users.anlegen({ ...konto, passwordHash: 'hash(passwort123)' });
    await testApp.app.init();
  });

  afterAll(async () => {
    await testApp.app.close();
  });

  beforeEach(() => {
    testApp.securityLog.length = 0;
    vi.restoreAllMocks();
  });

  function ereignisse(): Record<string, unknown>[] {
    return testApp.securityLog.map((zeile) => JSON.parse(zeile));
  }

  function http() {
    return request(testApp.app.getHttpServer());
  }

  function letzterLinkToken(versand: (to: string, link: string) => Promise<void>): string {
    const link = vi.mocked(versand).mock.lastCall?.[1] ?? '';
    return link.split('token=')[1] ?? '';
  }

  describe('Anmeldung und Sitzungen', () => {
    it('auth.login_success mit Konto-ID und vollem Request-Kontext (IP über trust proxy)', async () => {
      const antwort = await http()
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', '203.0.113.7')
        .set('User-Agent', 'Testbrowser/1.0')
        .send({ email: 'sec@example.org', password: 'passwort123' });

      expect(antwort.status).toBe(200);
      expect(ereignisse()).toEqual([
        expect.objectContaining({
          level: 'info',
          service: 'pulsedeck-backend',
          event: 'auth.login_success',
          outcome: 'success',
          userId: 'user-sec',
          requestId: antwort.headers['x-request-id'],
          ip: '203.0.113.7',
          method: 'POST',
          route: '/api/v1/auth/login',
          statusCode: 200,
          userAgent: 'Testbrowser/1.0',
        }),
      ]);
    });

    it('auth.login_failed bei falschem Passwort mit festem reason; weder E-Mail noch Passwort im Log', async () => {
      const antwort = await http().post('/api/v1/auth/login').send({ email: 'sec@example.org', password: 'falsch-geheimnis' });

      expect(antwort.status).toBe(401);
      expect(ereignisse()).toEqual([
        expect.objectContaining({
          level: 'warn',
          event: 'auth.login_failed',
          outcome: 'denied',
          reason: 'invalid_credentials',
          statusCode: 401,
          route: '/api/v1/auth/login',
        }),
      ]);
      expect(testApp.securityLog.join('\n')).not.toContain('sec@example.org');
      expect(testApp.securityLog.join('\n')).not.toContain('falsch-geheimnis');
    });

    it('auth.login_failed mit reason email_not_verified bzw. account_blocked, nicht zusätzlich authz.denied', async () => {
      await http().post('/api/v1/auth/login').send({ email: 'neu@example.org', password: 'passwort123' });
      await http().post('/api/v1/auth/login').send({ email: 'gesperrt@example.org', password: 'passwort123' });

      expect(ereignisse().map((e) => [e.event, e.reason, e.statusCode])).toEqual([
        ['auth.login_failed', 'email_not_verified', 403],
        ['auth.login_failed', 'account_blocked', 403],
      ]);
    });

    it('security.rate_limited, sobald das Login-Limit greift', async () => {
      for (let versuch = 0; versuch < 6; versuch++) {
        await http()
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', '198.51.100.23')
          .send({ email: 'limit@example.org', password: 'egal-12345' });
      }

      expect(ereignisse().filter((e) => e.event === 'security.rate_limited')).toEqual([
        expect.objectContaining({ outcome: 'denied', statusCode: 429, route: '/api/v1/auth/login', ip: '198.51.100.23' }),
      ]);
    });

    it('auth.logout mit Konto-ID', async () => {
      const login = await http().post('/api/v1/auth/login').send({ email: 'sec@example.org', password: 'passwort123' });
      testApp.securityLog.length = 0;

      const antwort = await http()
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${login.body.accessToken}`)
        .send({ refreshToken: login.body.refreshToken });

      expect(antwort.status).toBe(204);
      expect(ereignisse()).toEqual([
        expect.objectContaining({ event: 'auth.logout', outcome: 'success', userId: 'user-sec', statusCode: 204 }),
      ]);
      expect(testApp.securityLog.join('\n')).not.toContain(login.body.refreshToken);
    });

    it('auth.token_invalid bei ungültigem Refresh-Token (reason session_invalid), Token nicht im Log', async () => {
      await http().post('/api/v1/auth/refresh').send({ refreshToken: 'gibt-es-nicht-geheimnis' });

      expect(ereignisse()).toEqual([
        expect.objectContaining({
          event: 'auth.token_invalid',
          outcome: 'denied',
          reason: 'session_invalid',
          statusCode: 401,
          route: '/api/v1/auth/refresh',
        }),
      ]);
      expect(testApp.securityLog.join('\n')).not.toContain('gibt-es-nicht-geheimnis');
    });

    it('auth.password_reset_requested ohne E-Mail, auth.password_reset_completed mit Konto-ID', async () => {
      await http().post('/api/v1/auth/password-reset').send({ email: 'reset@example.org' });

      expect(ereignisse()).toEqual([
        expect.objectContaining({ event: 'auth.password_reset_requested', outcome: 'success', statusCode: 202 }),
      ]);
      expect(testApp.securityLog.join('\n')).not.toContain('reset@example.org');

      testApp.securityLog.length = 0;
      const token = letzterLinkToken(testApp.ports.mailer.sendPasswordResetEmail);
      expect(token).not.toBe('');
      await http().post('/api/v1/auth/password-reset/consume').send({ token, newPassword: 'neuesPasswort123' });

      expect(ereignisse()).toEqual([
        expect.objectContaining({
          event: 'auth.password_reset_completed',
          outcome: 'success',
          userId: 'user-reset',
          statusCode: 200,
        }),
      ]);
      expect(testApp.securityLog.join('\n')).not.toContain(token);
      expect(testApp.securityLog.join('\n')).not.toContain('neuesPasswort123');
    });

    it('auth.login_success beim Einlösen eines Magic-Links und einer E-Mail-Bestätigung', async () => {
      await http().post('/api/v1/auth/magic-link').send({ email: 'magic@example.org' });
      const magicToken = letzterLinkToken(testApp.ports.mailer.sendMagicLinkEmail);
      await http().post('/api/v1/auth/signup').send({ email: 'bestaetigung@example.org', password: 'passwort123' });
      const verifyToken = letzterLinkToken(testApp.ports.mailer.sendVerificationEmail);
      expect([magicToken, verifyToken]).not.toContain('');
      testApp.securityLog.length = 0;

      await http().post('/api/v1/auth/magic-link/consume').send({ token: magicToken });
      await http().post('/api/v1/auth/verify-email').send({ token: verifyToken });

      expect(ereignisse()).toEqual([
        expect.objectContaining({ event: 'auth.login_success', userId: 'user-magic', route: '/api/v1/auth/magic-link/consume' }),
        expect.objectContaining({ event: 'auth.login_success', userId: expect.any(String), route: '/api/v1/auth/verify-email' }),
      ]);
    });

    it('auth.token_invalid bei ungültigem Einlöse-Link (reason link_invalid)', async () => {
      await http().post('/api/v1/auth/magic-link/consume').send({ token: 'abgelaufen-geheimnis-123' });

      expect(ereignisse()).toEqual([
        expect.objectContaining({
          event: 'auth.token_invalid',
          reason: 'link_invalid',
          statusCode: 401,
          route: '/api/v1/auth/magic-link/consume',
        }),
      ]);
      expect(testApp.securityLog.join('\n')).not.toContain('abgelaufen-geheimnis-123');
    });
  });

  describe('Guards', () => {
    it('auth.token_invalid bei ungültigem Zugriffstoken (reason invalid_token), Token nicht im Log', async () => {
      await http().get('/api/v1/me/memberships').set('Authorization', 'Bearer kaputtes-token-geheimnis');

      expect(ereignisse()).toEqual([
        expect.objectContaining({
          event: 'auth.token_invalid',
          outcome: 'denied',
          reason: 'invalid_token',
          statusCode: 401,
          route: '/api/v1/me/memberships',
        }),
      ]);
      expect(testApp.securityLog.join('\n')).not.toContain('kaputtes-token-geheimnis');
    });

    it('auth.token_invalid mit reason account_blocked für ein gesperrtes Konto mit gültigem Token', async () => {
      await http().get('/api/v1/me/memberships').set('Authorization', `Bearer ${await zugriffstoken('user-gesperrt')}`);

      expect(ereignisse()).toEqual([
        expect.objectContaining({ event: 'auth.token_invalid', reason: 'account_blocked', userId: 'user-gesperrt', statusCode: 401 }),
      ]);
    });

    it('nur echte Vorfälle: kein Ereignis für Anfragen ohne Token und für unbekannte Pfade (Scanner-Rauschen)', async () => {
      await http().get('/api/v1/me/memberships');
      await http().get('/api/v1/wp-admin/setup.php');
      await http().get('/api/v1/me/memberships').set('Authorization', 'Bearer kaputt-123');

      expect(ereignisse().map((e) => e.event)).toEqual(['auth.token_invalid']);
    });

    it('authz.tenant_mismatch beim Zugriff auf eine fremde Organisation', async () => {
      await http().get(`/api/v1/orgs/${FREMDE_ORG}/members/me`).set('Authorization', `Bearer ${await zugriffstoken('user-sec')}`);

      expect(ereignisse()).toEqual([
        expect.objectContaining({
          level: 'warn',
          event: 'authz.tenant_mismatch',
          outcome: 'denied',
          reason: 'not_a_member',
          userId: 'user-sec',
          tenantId: FREMDE_ORG,
          statusCode: 403,
          route: '/api/v1/orgs/:orgId/members/me',
        }),
      ]);
    });

    it('authz.denied mit reason missing_role bzw. missing_permission innerhalb der eigenen Organisation', async () => {
      const mitgliedschaften = testApp.app.get<symbol, MembershipRepository>(MEMBERSHIP_REPOSITORY, { strict: false });
      vi.spyOn(mitgliedschaften, 'find').mockResolvedValue(mitgliedschaft('user-sec', ORG));
      const token = await zugriffstoken('user-sec');

      await http().get(`/api/v1/orgs/${ORG}/audit-logs`).set('Authorization', `Bearer ${token}`);
      await http().get(`/api/v1/orgs/${ORG}/feedback`).set('Authorization', `Bearer ${token}`);

      expect(ereignisse().map((e) => [e.event, e.reason, e.tenantId, e.statusCode])).toEqual([
        ['authz.denied', 'missing_role', ORG, 403],
        ['authz.denied', 'missing_permission', ORG, 403],
      ]);
    });
  });

  describe('Unbehandelte Fehler', () => {
    it('system.unhandled_error mit Fehlerklasse; die Antwort bleibt generisch', async () => {
      // Der Pool der Test-App kann keine Abfragen: Der Plattform-Guard scheitert mit einem TypeError.
      const antwort = await http().get('/api/v1/platform/organizations').set('Authorization', `Bearer ${await zugriffstoken('user-sec')}`);

      expect(antwort.status).toBe(500);
      expect(antwort.body).toEqual({ code: 'internal_error', message: 'Interner Serverfehler' });
      expect(ereignisse()).toEqual([
        expect.objectContaining({
          level: 'error',
          event: 'system.unhandled_error',
          outcome: 'failure',
          errorClass: 'TypeError',
          statusCode: 500,
          route: '/api/v1/platform/organizations',
          userId: 'user-sec',
          requestId: antwort.headers['x-request-id'],
        }),
      ]);
    });
  });
});

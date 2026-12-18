import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { buildTestApp, type TestApp } from '../../test/integration-app';
import { TokenService } from '../auth/token.service';
import type { Membership, MembershipRepository } from '../tenancy/membership';
import { MEMBERSHIP_REPOSITORY } from '../tenancy/tenancy.tokens';

/** Zugriffstoken wie vom Login ausgestellt (Testkonfiguration der Integrations-App). */
function zugriffstoken(userId: string): Promise<string> {
  return new TokenService({
    secret: new TextEncoder().encode('test-secret-test-secret-test-secret-1234'),
    issuer: 'pulsedeck-test',
    audience: 'pulsedeck-app',
    accessTtlSeconds: 900,
  }).signAccessToken(userId);
}

/** Geprüfte Mitgliedschaft eines einfachen Mitglieds in `orgId`. */
function mitgliedschaft(userId: string, orgId: string): Membership {
  const zeitpunkt = new Date('2026-01-01T00:00:00Z');
  return {
    member: {
      id: 'b1d2c3e4-0000-4000-8000-000000000001',
      organization_id: orgId,
      user_id: userId,
      name: 'Log Mitglied',
      role: null,
      department: null,
      status: 'Active',
      email: 'log@example.org',
      join_date: '2026-01-01',
      avatar_url: null,
      app_role: 'member',
      permissions: [],
      role_id: 'b1d2c3e4-0000-4000-8000-000000000002',
      street: null,
      zip_code: null,
      city: null,
      phone: null,
      birthday: null,
      custom_info: null,
      contact_channels: {},
      calendar_token: null,
      created_at: zeitpunkt,
      updated_at: zeitpunkt,
    },
    orgRole: {
      id: 'b1d2c3e4-0000-4000-8000-000000000002',
      organization_id: orgId,
      name: 'Mitglied',
      description: null,
      permissions: [],
      is_system_admin: false,
      is_default: true,
      created_at: zeitpunkt,
      updated_at: zeitpunkt,
    },
    isOwner: false,
  };
}

/**
 * Strukturiertes Zugriffslog mit Request-ID (Gesamtauftrag §13): eine JSON-Zeile je Anfrage,
 * Korrelation über X-Request-Id, keine Query-Strings, keine Header, keine Bodies, keine Secrets.
 */
describe('Zugriffslog und Request-ID', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await buildTestApp();
    testApp.ports.users.anlegen({
      id: 'user-log',
      email: 'log@example.org',
      passwordHash: 'hash(passwort123)',
      emailVerified: true,
      isBlocked: false,
    });
    await testApp.app.init();
  });

  afterAll(async () => {
    await testApp.app.close();
  });

  function letzteZeile(): Record<string, unknown> {
    return JSON.parse(testApp.accessLog[testApp.accessLog.length - 1]);
  }

  it('vergibt eine Request-ID, liefert sie im Header zurück und loggt sie als JSON-Zeile', async () => {
    const antwort = await request(testApp.app.getHttpServer()).get('/health/liveness');

    const id = antwort.headers['x-request-id'];
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(letzteZeile()).toMatchObject({
      level: 'info',
      service: 'pulsedeck-backend',
      env: 'development',
      event: 'http.request',
      requestId: id,
      method: 'GET',
      route: '/health/liveness',
      statusCode: 200,
    });
    expect(typeof letzteZeile().durationMs).toBe('number');
    expect(new Date(String(letzteZeile().ts)).toISOString()).toBe(letzteZeile().ts);
  });

  it('verwendet nur die Feldnamen der Logging-Regel (keine Altnamen daneben)', async () => {
    await request(testApp.app.getHttpServer()).get('/health/liveness');

    for (const altname of ['time', 'msg', 'path', 'status']) {
      expect(letzteZeile()).not.toHaveProperty(altname);
    }
  });

  it('übernimmt eine gültige X-Request-Id des Proxys und ersetzt eine ungültige', async () => {
    const gueltig = await request(testApp.app.getHttpServer()).get('/health/liveness').set('X-Request-Id', 'abc123DEF-456_xyz');
    expect(gueltig.headers['x-request-id']).toBe('abc123DEF-456_xyz');

    const ungueltig = await request(testApp.app.getHttpServer())
      .get('/health/liveness')
      .set('X-Request-Id', 'injiziert: {"level":"error"} !!');
    expect(ungueltig.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.stringify(letzteZeile())).not.toContain('injiziert');
  });

  it('loggt weder Query-String noch Header, Body oder Passwörter', async () => {
    const bearer = 'Bearer geheimes-token-xyz';
    await request(testApp.app.getHttpServer())
      .post('/api/v1/auth/login?token=query-geheimnis&redirect=https://boese.example')
      .set('Authorization', bearer)
      .set('Cookie', 'sitzung=cookie-geheimnis')
      .send({ email: 'log@example.org', password: 'passwort-geheimnis' });

    const zeile = testApp.accessLog[testApp.accessLog.length - 1];
    expect(zeile).not.toContain('query-geheimnis');
    expect(zeile).not.toContain('boese.example');
    expect(zeile).not.toContain('geheimes-token-xyz');
    expect(zeile).not.toContain('cookie-geheimnis');
    expect(zeile).not.toContain('passwort-geheimnis');
    expect(zeile).not.toContain('log@example.org');
    expect(letzteZeile()).toMatchObject({ method: 'POST', route: '/api/v1/auth/login' });
  });

  it('loggt keine Tokens aus dem Pfad (E20): Download-Links tragen ein einlösbares JWT', async () => {
    const downloadToken = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLWxvZyJ9.signatur-geheimnis';
    await request(testApp.app.getHttpServer()).get(`/api/v1/files/download/${downloadToken}`);

    const zeile = testApp.accessLog[testApp.accessLog.length - 1];
    expect(zeile).toContain('/api/v1/files/download/');
    expect(zeile).not.toContain('signatur-geheimnis');
    expect(zeile).not.toContain('eyJzdWIiOiJ1c2VyLWxvZyJ9');
    expect(letzteZeile()).toMatchObject({ route: '/api/v1/files/download/:token' });
  });

  it('loggt bei unbekannter Route kein Routen-Feld statt des rohen Pfads', async () => {
    await request(testApp.app.getHttpServer()).get('/api/v1/gibt-es-nicht/vielleicht-ein-token-xyz');

    expect(letzteZeile()).toMatchObject({ event: 'http.request', statusCode: 404 });
    expect(letzteZeile()).not.toHaveProperty('route');
    expect(testApp.accessLog[testApp.accessLog.length - 1]).not.toContain('vielleicht-ein-token-xyz');
  });

  it('nimmt die Konto-ID aus dem verifizierten Token auf (nie aus Client-Feldern)', async () => {
    const token = await zugriffstoken('user-log');

    await request(testApp.app.getHttpServer())
      .get('/api/v1/me/memberships?userId=jemand-anderes')
      .set('Authorization', `Bearer ${token}`)
      .set('X-User-Id', 'jemand-anderes');

    expect(letzteZeile()).toMatchObject({ userId: 'user-log', statusCode: 200 });
  });

  it('nimmt die Organisation erst nach geprüfter Mitgliedschaft als tenantId auf', async () => {
    const orgId = '0b6d3c1e-5f2a-4c8e-9a71-3d2e4f5a6b7c';
    const fremdeOrgId = '1c7e4d2f-6a3b-4d9f-8b82-4e3f5a6b7c8d';
    const token = await zugriffstoken('user-log');
    const mitgliedschaften = testApp.app.get<symbol, MembershipRepository>(MEMBERSHIP_REPOSITORY, { strict: false });
    vi.spyOn(mitgliedschaften, 'find').mockResolvedValueOnce(mitgliedschaft('user-log', orgId));

    await request(testApp.app.getHttpServer()).get(`/api/v1/orgs/${orgId}/members/me`).set('Authorization', `Bearer ${token}`);
    expect(letzteZeile()).toMatchObject({ route: '/api/v1/orgs/:orgId/members/me', statusCode: 200, tenantId: orgId });

    await request(testApp.app.getHttpServer()).get(`/api/v1/orgs/${fremdeOrgId}/members/me`).set('Authorization', `Bearer ${token}`);
    expect(letzteZeile()).toMatchObject({ statusCode: 403 });
    expect(letzteZeile()).not.toHaveProperty('tenantId');
  });

  it('übernimmt die Umgebung (env) aus der Konfiguration', async () => {
    const staging = await buildTestApp({ logEnv: 'staging' });
    await staging.app.init();

    await request(staging.app.getHttpServer()).get('/health/liveness');

    expect(JSON.parse(staging.accessLog[staging.accessLog.length - 1])).toMatchObject({ env: 'staging' });
    await staging.app.close();
  });
});
